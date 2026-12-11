# Design

## Context

See `proposal.md` for motivation and `specs/chat-messaging/spec.md` for the behavior contract. Current code already supplies useful building blocks:

- `AutomationHost` validates existing sessions against project and directory, lists candidates, and submits `session.prompt` with `delivery: "queue"`. Workspace identity namespaces storage, but the official session API exposes only directory for target location. The confirmed target boundary is therefore project plus directory, not an additional workspace-ID check.
- `Scheduler.reserveExternal` / `releaseExternal` coordinate automation admissions with timers and apply a session cooldown. This is a reservation mechanism, not yet a fair arbiter for multiple external producers.
- `AutomationStore` uses official plugin storage, versioned owner-specific keys, bounded scans, and serialized writes. Its records describe schedules, so messages must not be encoded as fake automations.
- `automations.ts` and the adapter consume inbox and execution events. Recovery is deliberately conservative: historical message presence does not prove terminal execution.
- Setup currently activates automations before registering tools. Multiple durable producers require a startup barrier so none can dispatch while another is still restoring reservations.
- Unit tests cover external reservations, adapter behavior, storage, and lifecycle. Real-host tests distinguish plugin API evidence from actual observable delivery; messaging needs the same discipline.

## Goals / Non-Goals

**Goals:**

- Add a separate messaging domain with minimal tools and immutable envelopes.
- Share admission safety, cooldown, and fair selection across all three producers without weakening existing guarantees.
- Preserve pending work across restart while refusing to invent exactly-once task completion.
- Keep conversation status distinct from transport state and execution outcomes.

**Non-Goals:**

- Synchronous RPC, automatic summarization, automatic completion detection, or autonomous reply generation.
- Arbitrary session-history access, model/agent overrides, new chats, or elevated permissions.
- Retargeting or retrying an admitted/uncertain message, retracting host inbox input, distributed locking, or multi-server dispatch.
- Comprehensive conversation lifecycle management or user-visible orchestration graphs.

## Decisions

### 1. A separate messaging runtime using shared host primitives

Add `chat-messages.ts`, `chat-message-store.ts`, and `chat-message-tools.ts`. Extract narrowly scoped session inspection, candidate discovery, ID generation, and queued submission helpers only where reuse removes duplication; preserve automation entry points and tests. Do not make the messaging runtime depend on schedule records or an OpenChamber API.

Alternative: represent sends as one-shot automations. Rejected because recurrence, target creation, pause/resume, and missed-slot rules misrepresent messages and complicate correlation.

### 2. Small explicit tool surface

Proposed tools, following the existing `{ ok, result }` / `{ ok: false, error: { code, message } }` convention:

- `chat_targets({ search?, cursor?, limit? })`: scoped discovery; no session creation.
- `chat_send({ sessionID, text, kind?, idempotencyKey })`: `kind` is `notice` (default) or `request`; source comes exclusively from tool invocation.
- `chat_reply({ messageID, text, kind?, outcome?, idempotencyKey })`: `kind` is `update` (default), `question`, or `result`; outcome is required only for results and is `succeeded`, `failed`, or `blocked`. The referenced message must be delivered to the invoking chat. Destination is derived from its sender.
- `chat_messages({ direction?, state?, cursor?, limit? })`: list messages in which the caller is sender or recipient, default direction `all`; include bounded storage diagnostics without leaking unrelated content.
- `chat_message({ messageID })`: detailed participant-only inspection and related reply summaries visible to that participant.
- `chat_cancel({ messageID })`: sender-only cancellation before admission intent, never an interrupt or deletion.

Require an idempotency key for both send and reply. Deduplicate by owner, invoking sender, and key; identical payload returns the existing record, conflicting payload fails. Deduplication must be serialized across all new sends for that sender, not only per already assigned record ID. Retain keys with records for this version.

Alternative: a generic send accepting arbitrary sender, parent, root, and target fields. Rejected because it permits spoofed correlation and accidental misrouting. Alternative: synchronous send-and-wait. Rejected because mutual questions can deadlock and block active turns.

### 3. Durable immutable records with separate state dimensions

Store records under `chat-messages/v1/<encoded-owner>/`, using the same canonical ownership rules as automations but a separate namespace. Fields include schema version, message ID, source/target session IDs, root/parent IDs, depth, kind, optional result outcome, text, idempotency key, timestamps, revision, transport state, deferral/error reason, execution outcome, and optional admission snapshot with host message identity.

For root messages, `rootID = id`, no parent, depth zero. Replies derive root, parent, depth, and destination from the referenced record. Only a `result` whose root is a request and whose sender is that request's recipient can report that request's result. Other result replies can close their direct referenced question, but must not overwrite an unrelated root request's outcome. Inspection returns chronological result claims rather than silently treating the latest turn as truth.

Transport transitions:

```text
pending --> admitting --> queued --> delivered
   |            |           |           |
   v            v           v           v
cancelled     failed     unresolved   execution outcome
   |
   +-- terminal; no host submission
```

The drawing is a summary: definitive rejection can fail admission; any uncertain post-intent state becomes unresolved. Execution outcome is an orthogonal field (`succeeded`, `failed`, `interrupted`, or host cancellation). Explicit result claims are another dimension and retain the reply's transport state. `delivered` remains visible after execution terminates.

Persist each transition before publishing it in the effective in-memory view. Accepted pending work has no automatic expiry; retain terminal records and idempotency keys in v1. Do not silently drop records to reclaim capacity. Use bounded scans and pagination rather than returning the entire archive.

Alternative: one `completed` state. Rejected because it conflates admission, turn completion, and a sender-reported task outcome.

### 4. Safe shared admission with fairness and startup gating

Messages register ready work with the same session admission coordinator as timers and automations. Preserve the scheduler's effective minimum spacing (currently at least 30 seconds) rather than allowing replies to bypass it. Select eligible work by oldest eligibility time with stable producer/ID tie-breakers; retain a waiting candidate's age instead of refreshing it on every pulse. If necessary, extract a small coordinator around existing reservation code so automations and messages do not race as uncoordinated external producers.

One owner-scoped reservation covers inspection, admission, queueing, and correlated execution. Before submission, revalidate message revision, cancellation, target ownership, session generation, and runtime availability. Busy/unknown state defers input. Foreground races are handled by queued delivery.

Setup subscribes to events, loads both durable stores, restores all recovery reservations, reconciles known evidence, and only then enables producer dispatch and tool registration. Buffer or serialize events during loading; apply durable sequence checks so early or duplicate events cannot erase recovery barriers. Teardown closes both runtimes and scheduler, aborts subscription, and disposes tools. A partial setup failure must perform the same cleanup without deleting stored work.

Alternative: directly prompt on every send. Rejected because it bypasses shared serialization and can accumulate unbounded queued work.

### 5. Conservative recovery, not exactly-once execution

Before calling the host, durably record an immutable admission snapshot and generated host message ID. Pending records with no admission snapshot can be initially submitted after restart. Records with a possible handoff restore their target reservation first and reconcile through official context reads and subsequent correlated events.

Record host acceptance separately from delivery. Persist fast events even when they precede the prompt acknowledgment. Release reservations only when delivery and a correlated terminal event prove the run ended, or definitive evidence proves no host input remains (such as an explicit rejection/cancellation). A final result reply does not release its parent's execution reservation.

Host message presence or an idle target alone does not prove completion. An unresolved admission may block its target indefinitely; no resume, cancellation, or new idempotency key can bypass that existing barrier. Definitive failures consume the message without automatic retry. Pending transient inspection failures use bounded backoff and remain cancellable; confirmed target disappearance fails unadmitted work. An admitted message whose target becomes unavailable remains conservatively unresolved unless terminal/cancellation evidence resolves it.

Alternative: retry after a timeout. Rejected because duplicate instructions can duplicate external side effects. Existing official APIs do not provide enough evidence to promise exactly-once business execution.

### 6. Trusted envelope, participant privacy, and bounded chains

Host metadata and a clearly delimited visible envelope carry immutable origin and correlation fields. Sender text is a separate content field, never a role or metadata override. Explain in the envelope that the content is another chat's message, ordinary permissions apply, and acknowledgment-only responses are unnecessary. Do not auto-forward complete history or auto-generate acknowledgments.

Targets remain discoverable within the existing owner scope, but message content is visible only to its two participants; do not inherit automation's location-wide management policy. Details and replies revalidate caller location and participant identity, including after moves. Confirmed loss of the original sender prevents a reply rather than inventing a substitute target.

Initial implementation defaults (design choices, not additional user requirements): 16 KiB UTF-8 text, idempotency keys of 1-128 characters, page sizes default 20/max 100, 100 outstanding messages per target, 1,000 outstanding messages per location, and reply depth at most 16. Outstanding means pending or admission/execution not yet proven terminal, including unresolved work. Atomically enforce capacity across sends and replies. Root creation counts toward outstanding limits; replies inherit depth and cannot reset it. Reject self-targets. A result has no automatic successor.

These controls bound correlated chains and pending work, not all possible autonomous behavior: an agent can initiate a new root. Ordinary tool permissions and the shared admission cooldown remain important safeguards; the plugin does not promise to identify every semantic loop.

Alternative: unlimited peer chat with instructions alone. Rejected because accidental pingpong can consume tokens and storage indefinitely. Alternative: global broadcast. Excluded because it expands privacy and fan-out complexity.

## Risks / Trade-offs

- [Shared cooldown makes conversational replies slower] -> Document that safety and consistency with timers/automations take precedence over interactive latency.
- [Unresolved admissions can block a target indefinitely] -> Provide actionable inspection; never disguise uncertainty or offer unsafe automatic reset.
- [Terminal history grows over time] -> Bounded pagination and scans; document retention. Cleanup/compaction is a future feature, not silent eviction.
- [A peer's task-success claim can be wrong] -> Label results as explicit sender reports, independently inspectable from execution evidence.
- [Host execution events lack message IDs] -> Preserve one scheduler admission per session, require live delivery correlation and sequence handling, and test foreground races against a real supported host.
- [Admission extraction regresses existing scheduling] -> Keep timer, automation, recovery, and external-reservation regression suites as release gates.
- [Official API compatibility does not prove end-to-end delivery] -> Verify both supported plugin API versions and actual queued wake behavior; record unrun host checks honestly.
- [Finite chains do not prevent deliberately new roots] -> Document the limit accurately; keep permissions, payload/capacity checks, and cooldown in force.

## Migration Plan

1. Introduce additive message storage and tools without rewriting timer or automation records or changing their public schemas.
2. Gate release on existing suites, focused messaging tests, and a documented real-host two-chat round trip and recovery procedure.
3. Document the distinction from subagents and examples in `README.md` and `README.de.md`; document limits, retained records, active-runtime requirement, and unresolved barriers.
4. On rollback, an older plugin ignores the new namespace. Stored messages remain intact but inactive; restoring the messaging-capable version reconciles them conservatively. Do not remove the namespace as part of downgrade.

No material open questions remain for planning. Exact helper extraction can be chosen during implementation within the specified shared-admission and recovery contracts.
