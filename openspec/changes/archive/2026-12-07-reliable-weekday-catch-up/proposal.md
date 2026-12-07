# Proposal

## Why

Users want to express routines such as “every Monday–Friday at 09:00 do XXXX; if OpenCode was unavailable, catch up as soon as possible, once rather than once per missed date.” Calendar schedules and `catch-up-once` already exist, but the agent-facing guidance does not fully explain this intent and activation can discard a persisted, unadmitted catch-up when OpenCode reloads again before the next nominal occurrence.

## What Changes

- Explain how natural-language weekday routines map to the existing five-field cron schedule, explicit IANA time zone, explicit target, and `missedPolicy: "catch-up-once"`.
- Preserve one pending, unadmitted catch-up across repeated activation/reload, even when `nextOccurrence` is already in the future. Coalesce additional missed slots into that same obligation.
- Attempt eligible catch-up during activation without waiting for the next nominal schedule; retain existing busy-target checks, shared spacing, permissions, and conservative unresolved-run barriers.
- Add deterministic coverage for weekday downtime, busy-target deferral, repeated restart before admission, and no replay after correlated completion, failure, or interruption.
- Document matching German and English examples, including startup limitations and the difference between missed starts and failed executions.
- Keep default `skip`, existing APIs and stored schema unchanged. No breaking changes are intended.

## Capabilities

### New Capabilities

None. Reuse the established automation capabilities.

### Modified Capabilities

- `automation-scheduling`: Strengthen explicit coalesced catch-up to retain an unadmitted obligation across repeated activation and define prompt eligibility at startup without replaying attempted runs.
- `automation-management`: Make the tool contract explain natural-language weekday catch-up, required clarification of time zone/target, and the missed-start-only boundary.

## Impact

- Runtime: `src/automations.ts` activation bookkeeping; reuse `pendingOccurrence`, `nextOccurrence`, recurrence anchors, and the existing dispatcher. `src/automation-management.ts` resume/completion behavior remains the compatibility reference.
- Agent API: descriptions in `src/automation-tools.ts`; no new tool, argument, policy value, natural-language parser, or provider integration.
- Tests: `test/automations.test.ts`, `test/automation-tools.test.ts`, documentation coverage and the existing isolated-host restart checks.
- Documentation: `README.md`, `README.de.md`, `docs/development.md`, and a focused smoke check in `docs/smoke-test.md`.
- No dependency addition, persistence migration, external daemon, automatic OpenCode launch, automatic approval, cross-project scheduler, or automatic retry of failed/interrupted/unresolved admissions. Publishing and installation changes are outside this proposal.
