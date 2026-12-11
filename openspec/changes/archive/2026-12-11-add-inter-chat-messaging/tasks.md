# Tasks

## 1. Durable message domain and storage

- [x] 1.1 Add versioned immutable message, admission, correlation, and orthogonal outcome types with validation; verify focused tests reject malformed owners, forged correlation, invalid kind/outcome combinations, oversized UTF-8 payloads, and invalid idempotency keys.
- [x] 1.2 Add owner-scoped message storage with serialized durable transitions and bounded pagination using official plugin storage; verify restart round trips, Windows/POSIX ownership rules, repeated scan cursors, malformed records, storage failures, and namespace isolation from automations.
- [x] 1.3 Implement atomic per-sender idempotency and owner/target outstanding-capacity checks; verify concurrent identical calls return one ID, conflicts fail, concurrent sends cannot exceed limits, and terminal/unresolved records count as designed.
- [x] 1.4 Document storage retention, limits, active-runtime dependence, and acceptance-versus-delivery in `docs/chat-messaging.md`; verify documented fields/defaults match the storage tests and accepted work never silently expires.

## 2. Scoped sending replies and inspection

- [x] 2.1 Reuse or extract scoped host inspection and candidate discovery without altering automation contracts; verify target pagination, ambiguous-description guidance, rename stability, self-send rejection, foreign projects/directories, workspace-independent target eligibility, and existing automation-host tests.
- [x] 2.2 Implement nonblocking durable sends and derived-destination replies with root/parent identities and depth limits; verify busy sender/recipient calls return promptly, wrong recipient or undelivered parent fails, question-answer chains preserve correlation, and result claims cannot close unrelated root requests.
- [x] 2.3 Implement participant-only list/detail views and sender-only pre-admission cancellation; verify unrelated chats see not-found, sender/recipient moves are revalidated, cancellation survives reload, and cancellation/admission races have one durable winner.
- [x] 2.4 Add trusted metadata and a clearly delimited inter-chat envelope without automatic replies or history copying; verify source spoofing and delimiter text cannot override metadata, agent/model/permissions stay unchanged, and results remain separate from execution completion.
- [x] 2.5 Extend `docs/chat-messaging.md` with a two-existing-chat request, question, and explicit result walkthrough plus the distinction from subagents; verify each example uses the implemented fields, derived reply destination, and documented chain bounds.

## 3. Shared dispatch and durable recovery

- [x] 3.1 Extend or extract the session admission coordinator for fair timer/automation/message selection while preserving effective cooldown; verify mixed-producer exclusivity, oldest eligible work without starvation, stable tie-breaking, independent targets, and `test/scheduler-external.test.ts` plus dispatch regressions.
- [x] 3.2 Add message eligibility and final pre-submission revalidation with persist-before-prompt admission identities; verify busy/unknown deferral, foreground races using queued delivery, cancellation/revision races, target deletion/movement, and persistence failure with zero host submissions.
- [x] 3.3 Correlate fast inbox/terminal events and persist execution outcomes without inferring task success; verify duplicate/out-of-order events, events preceding acknowledgment, unrelated foreground outcomes, explicit result before parent completion, interruption, and definitive host cancellation/rejection.
- [x] 3.4 Restore pending messages and all possible-handoff reservations before dispatch; verify crashes before admission, before/after host acceptance, after delivery, and after offline completion never cause blind replay, and insufficient evidence retains a target-local unresolved barrier.
- [x] 3.5 Implement bounded transient-inspection backoff and conservative event-stream/storage failure handling; verify failures remain inspectable, confirmed target loss is distinct from transient errors, admitted uncertainty cannot be cancelled away, and unaffected targets remain usable where evidence permits.
- [x] 3.6 Document recovery states, indefinite unresolved blocking, cooldown latency, no automatic retry/startup, and no exactly-once task guarantee in `docs/chat-messaging.md`; verify documentation examples match tested state transitions.

## 4. Plugin tools lifecycle and compatibility

- [x] 4.1 Register `chat_targets`, `chat_send`, `chat_reply`, `chat_messages`, `chat_message`, and `chat_cancel` with bounded schemas, required idempotency keys, invocation-derived ownership, and existing JSON error conventions; verify tool tests cover unknown fields, bounded diagnostics, invalid combinations, and no OpenChamber dependency.
- [x] 4.2 Refactor setup to load stores, buffer/serialize early events, restore all durable producer barriers, and enable dispatch only afterward; verify reload with mixed admissions cannot submit early and setup failure/unload disposes subscriptions, timers, runtimes, and tool registration without deleting durable work.
- [x] 4.3 Extend official API/adapter compatibility tests for supported plugin versions and retained target context; verify `test/api-contract.test.ts`, `test/opencode-adapter.test.ts`, existing automation lifecycle tests, and typecheck pass without timer/automation schema changes.
- [x] 4.4 Update `README.md` and `README.de.md` with tool usage, examples, participant privacy, scope boundaries, limits, retention, and the subagent distinction; verify documentation assertions and tool/schema examples agree in both languages.

## 5. End-to-end acceptance and release gates

- [x] 5.1 Add real-host messaging fixtures and a reproducible two-existing-chat smoke procedure to `docs/chat-messaging.md`; verify queued request, question, answer, explicit result, busy recipient, unchanged model/permissions, participant inspection, and functionality without OpenChamber against a supported active host.
- [x] 5.2 Exercise real-host reload/recovery and mixed message/timer/automation contention with controlled interruption points; verify no duplicate host message, restored unresolved barriers, pending-work survival, and no overlapping scheduler inputs, recording exact host evidence and any unrun checks.
- [x] 5.3 Run `npm run typecheck`, `npm test`, and `npm run build`, plus focused real-host checks; verify all existing and new suites pass and map every chat-messaging scenario to a test or explicit host verification before declaring the change complete.
- [x] 5.4 Verify an older-version rollback leaves the message namespace intact and restoring the messaging-capable version reconciles rather than blindly replaying; record the tested downgrade/re-enable procedure in `docs/chat-messaging.md`.
