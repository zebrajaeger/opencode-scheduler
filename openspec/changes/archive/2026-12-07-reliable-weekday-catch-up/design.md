# Design

## Context

See `proposal.md` for motivation and the two delta specs for the behavior contract. This is a reliability correction and agent-guidance improvement to existing automations, not a second scheduling subsystem.

Observed implementation:

- `src/automation-schedule.ts` already validates five-field cron schedules and persisted IANA zones, including `0 9 * * 1-5`, and supports `skip` / `catch-up-once`.
- `Automations.activate()` in `src/automations.ts` loads durable definitions, rebuilds unresolved admission barriers, and processes enabled definitions without runs or pending target setup. It currently sets `pendingOccurrence` only when `nextOccurrence <= now`, otherwise deletes it, and then advances `nextOccurrence` into the future.
- Consequently, activation at Friday 10:00 can persist a catch-up for an earlier weekday and advance `nextOccurrence` to Monday. If a busy target prevents admission, restarting on Saturday deletes that pending catch-up because Monday is still in the future. This finding is grounded in source inspection; a reproducing regression test is part of implementation, not claimed as already executed.
- `wake()` already tries due work immediately; `dispatch()` checks target state, revision, ownership and the shared scheduler reservation before persisting an admission intent and submitting the prompt. It retries deferred eligibility checks at the existing minimum-spacing cadence and via existing wake events, not a hard real-time guarantee.
- `AutomationManagement.complete()` consumes correlated terminal runs, clears pending state, and schedules a strictly future recurrence; failure/cancellation pause the definition and interruption consumes the occurrence. Outstanding intents are restored as unresolved rather than automatically resubmitted.
- `AutomationRecord` schema version 1 already stores `pendingOccurrence`, `nextOccurrence`, `consumedThrough` and run identities. Creation starts with a future occurrence; enabling catch-up does not invent pre-creation history.
- Tests already cover interval catch-up, weekday default skipping, busy deferral, unresolved recovery and tool argument mappings, but the repeated-reload-before-admission path needs focused coverage.

## Goals / Non-Goals

**Goals:**

- Repair activation's pending-obligation bookkeeping using existing durable fields and dispatch barriers.
- Preserve current calendar/DST semantics, nominal anchors, target selection and terminal-event correlation.
- Make the tool contract and bilingual documentation sufficient to configure the user's routine using the current API.

**Non-Goals:**

- No parser that accepts German free text as a new schedule input; interpreting intent remains the calling agent's responsibility.
- No retry state machine, historical replay queue, new storage format, polling interval change, or mechanism that launches/keeps alive OpenCode.
- No automatic unpausing, permission bypass or broad cleanup of unrelated scheduler code.

## Decisions

### 1. Retain one durable pending occurrence during activation

For each enabled definition that has neither an outstanding run nor pending target setup, capture one activation timestamp. Under `catch-up-once`, select the earliest eligible unconsumed occurrence from the existing `pendingOccurrence` and an overdue `nextOccurrence`. Preserve that one value even when the next nominal slot is future; additional overdue slots never create more entries. Disregard candidates already covered by `consumedThrough`. Advance `nextOccurrence` strictly beyond activation time and the existing high-water mark using `nextOccurrence()`.

Under `skip`, retain current activation behavior: clear pending inactive work and choose only a future slot. Keep paused/removed definitions inactive, and leave outstanding-run and target-setup recovery branches untouched. Existing explicit pause/removal/schedule edits can clear pending state; explicit resume continues to use the configured policy rather than implicitly enabling a definition.

Persist the pending value and future recurrence in the same existing store mutation before calling `wake()`. Do not clear pending state merely on inspection, waiting, or host acceptance. Admission intent restoration and correlated terminal handling remain authoritative.

**Alternative:** add a catch-up queue or boolean flag. Rejected because the existing timestamp already identifies one obligation and gives listing a due value; a second representation would add migration and synchronization risk without needed behavior.

### 2. Reuse startup dispatch, not a startup-only execution path

Activation already calls `wake()`. The correction makes retained work eligible for that normal path, including Saturday catch-up for weekday schedules. Busy/unknown target state, reservations, cooldown, permissions and unresolved prior intents remain valid reasons not to start immediately. “As soon as possible” means during activation when eligible, otherwise at the next existing eligibility check after blockers clear; it does not promise an exact wall-clock latency or completed task at startup.

**Alternative:** submit directly from activation or tighten polling. Rejected because direct submission would duplicate safety checks and tighter polling is unnecessary for the user's contract.

### 3. Strengthen existing tool descriptions and examples

Update create/update guidance and the `missedPolicy` field description in `src/automation-tools.ts`. Explain weekday cron mapping, explicit time-zone/target clarification, once-only coalescing when the owning runtime reactivates, and missed starts versus execution retries. Preserve `skip` by default and all existing argument schemas. Reuse current “here” / described chat / reusable-new-chat guidance.

Use matching German and English examples in `README.de.md`, `README.md`, and `docs/development.md`. The sample zone `Europe/Berlin` is explicitly supplied in the example, not inferred from German language or the operating system. Do not require the actual user's target or zone for this generic feature plan; concrete rule creation later must clarify them if absent.

**Alternative:** add a natural-language schedule argument or new tool. Rejected because the structured API already represents the request and deterministic agent-boundary tests fit existing project conventions.

### 4. Verify observable behavior with deterministic restart fixtures

Extend `test/automations.test.ts` using fake time and a fresh runtime/store over the same memory storage for each simulated reload, rather than calling `activate()` twice on a running instance. Close the first runtime before constructing the next. Keep the target busy through first activation so no admission intent exists; verify pending identity and next weekday, then restore eligibility and assert one prompt. Deliver matching message evidence and a terminal event before asserting consumption and no replay after another reload.

Add tool-boundary tests in `test/automation-tools.test.ts` using explicit structured arguments for the German request, the documented zone and current target. Assert persisted cron/time zone/policy and description guidance; do not claim a hard-coded fixture verifies arbitrary model interpretation.

Retain the real-host suites as regression gates. Add a focused manual smoke procedure for restart after missed weekday starts and deferred catch-up, with host version, evidence and limitations recorded when actually run. No new browser UI is required for this tool/runtime change.

**Alternative:** depend only on a live model or sleep for actual weekdays. Rejected because either is nondeterministic and cannot reliably isolate the bookkeeping bug.

## Risks / Trade-offs

- [Unknown prior host acceptance cannot be retried safely] → Preserve restored admission barriers even if they remain unresolved indefinitely; promise one coalesced obligation, not distributed exactly-once task success.
- [A pending timestamp might already be consumed] → Select only candidates beyond `consumedThrough`, and test no replay after persisted completion and backward clock movement.
- [Restart tests might accidentally reuse live reservations or timers] → Construct new runtime/store instances on the same persisted storage and close the old runtime first.
- [Long tool descriptions can dilute guidance] → Keep a compact weekday example and explicit limits; assert both schema-level policy guidance and create/update description coverage.
- [Historical audit test assumes archived deltas equal current main specs forever] → `test/automation-docs.test.ts` currently compares the first archived automation change's requirement bodies byte-for-byte with main specs. Add a targeted contract check for the current change and revise that historical assertion when specs are later synchronized so legitimate evolution does not fail tests; never rewrite archived artifacts to match the new contract. Existing requirement/scenario audit evidence remains historical.
- [Unrelated package release claims could be mistaken for verification of this change] → Do not update version/support/publication claims or mark new smoke evidence passed unless actually verified.

## Migration Plan

No persistence or API migration is needed. Implement the activation correction, description updates and tests, then run typecheck, build, unit suites and existing isolated-host integration checks. Deploy through the normal plugin release process only in a separately authorized release task. Existing schema-v1 definitions work unchanged.

Rollback to the preceding plugin build keeps stored definitions intact but restores the known pending-catch-up-loss behavior. Do not delete persisted automation records or clear uncertain admissions as a rollback workaround.
