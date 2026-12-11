# Inter-chat messaging

This capability connects independently maintained existing OpenCode chats in the same project and directory. Workspace identity namespaces storage but is not an additional target eligibility boundary: the official session API exposes only directory for target location. It does not create subagents, new chats, or schedules, and does not depend on OpenChamber. Subagents remain the appropriate choice for newly delegated work.

## Persistence and limits

Messages use the official plugin storage under the separate `chat-messages/v1/` owner namespace. Each record retains its immutable message ID, source and target chat IDs, text, kind, root/parent correlation, idempotency key, creation time, revision, transport state, and separate admission/execution evidence. Result replies additionally carry an explicit sender-reported outcome; a successful turn is not proof of task success.

Acceptance means the message has been durably stored, not that the host has accepted a prompt, delivered it, or successfully performed the task. Writes become visible only after persistence succeeds. Pending messages have no automatic expiry. Terminal records and idempotency keys are retained in this version; accepted work is never silently evicted to free capacity.

Execution requires an active OpenCode server and the owning plugin location. The plugin does not start OpenCode automatically. Another project, worktree, or server does not inherit the messages. An older plugin version ignores this namespace rather than deleting it.

Initial limits:

- Message text: 16,384 UTF-8 bytes, containing non-whitespace text.
- Idempotency key: 1–128 characters, containing non-whitespace text, scoped to the sender and owning location.
- Outstanding messages: 100 per target and 1,000 per owning location.
- Correlated reply depth: at most 16; the root has depth zero.
- List pages: default 20, maximum 100.

Identical retries under the same sender's idempotency key return the original message and its current state, including after reload. Different input under the same key is rejected as a conflict. Capacity checks and idempotency are serialized, so concurrent sends cannot bypass limits. Repeating accepted work does not require a new capacity slot.

Outstanding work includes pending messages and admissions whose execution has not been proven terminal, including unresolved handoffs. Definitive failures, pre-admission cancellations, and proven terminal executions free outstanding capacity without deleting history. Unreadable stored messages are left untouched and diagnosed; new acceptance is blocked when their unknown state prevents safe capacity checks.

## Implementation verification

The model and storage contracts are exercised in `test/chat-message.test.ts` and `test/chat-message-store.test.ts`, including UTF-8 limits, simultaneous retries, concurrent target capacity, location capacity, retained keys, restart loading, persistence failure, malformed data, and canonical Windows/POSIX ownership.

Unit-tested sending, delivery, and tools are integrated with the plugin. Real-host acceptance remains a separate gate; storage and mocked-host tests alone are not evidence of end-to-end delivery.

## Two existing chats: request, question, result

The following tool inputs are backed by the messaging domain methods; real-host delivery remains a separate verification gate. Start with two existing chats A and B in the same project and directory. Resolve B with `chat_targets` and use its concrete ID; ask the user if a description matches multiple chats.

1. A sends `chat_send({ sessionID: "B", text: "Review the v2 API contract", kind: "request", idempotencyKey: "review-v2" })`. Store the returned message ID as `requestID`. Acceptance is durable and nonblocking even when either chat is busy.
2. After delivery, B asks `chat_reply({ messageID: requestID, text: "Include pagination?", kind: "question", idempotencyKey: "review-v2-question" })`. Store its ID as `questionID`. The target is derived as A, not provided by B.
3. After that question is delivered, A answers `chat_reply({ messageID: questionID, text: "Yes, include pagination", kind: "update", idempotencyKey: "review-v2-answer" })`. This reply goes back to B and retains the original root ID.
4. B reports `chat_reply({ messageID: requestID, text: "Reviewed; pagination is consistent", kind: "result", outcome: "succeeded", idempotencyKey: "review-v2-result" })`. This is B's explicit result claim, not independent proof of correctness. A `failed` or `blocked` outcome is also supported.

The root has depth zero, and each reply adds one up to depth 16. No automatic reply or acknowledgment is generated. A result from A answering B's question cannot mark A's original request to B completed. A successful host turn without an explicit result also does not mark the request completed.

Only a delivered message's recipient can reply. Only the sender and recipient can inspect its content; another chat cannot gain message access by guessing an ID. The sender can cancel pending work before admission intent, but cannot retract admitted input. Changing chats or renaming B does not change the stored target ID. Moving a participant outside the project/directory prevents access from the new location.

## Delivery and recovery

Transport states are `pending` (durably accepted, not admitted), `admitting` (host identity saved before submission), `queued` (host acceptance), `delivered` (matching inbox delivery), `unresolved` (a possible handoff whose outcome cannot be proved), `failed` (definitive failure), and `cancelled` (sender cancellation before admission). Execution outcome is separate: `succeeded`, `failed`, `interrupted`, or exact host inbox `cancelled`. A peer-reported result outcome is independently `succeeded`, `failed`, or `blocked`.

Timer, automation, and message input share a target-session reservation and the effective cooldown, at least 30 seconds by default. Eligible work uses oldest eligibility with stable tie-breaking, not whichever producer happens to wake first. Busy/unknown targets defer admission. Ordinary foreground work racing with an idle check is protected by `delivery: "queue"`, not interrupted.

On reload, previously pending work can receive its initial submission. Any possible prior handoff restores a reservation and becomes `unresolved` until correlated live evidence proves a terminal outcome. Current idle state, historical message presence, or a peer's result claim cannot clear that barrier. Unresolved work can block its target indefinitely; cancellation and new idempotency keys cannot bypass it. Other targets can continue independently.

Definitive target disappearance or project/directory movement fails unadmitted work without selecting a substitute. Definite missing-target rejection fails without automatic retry. An ambiguous prompt error instead remains unresolved without automatic resubmission. Transient inspection errors leave work pending with bounded exponential backoff (30 seconds up to 5 minutes); they do not prove deletion. Lost event evidence stops new message dispatch and records outstanding handoffs as unresolved. Failed persistence never becomes evidence of completion.

There is no exactly-once task guarantee: a successful turn may have asked a question, and a result is only the peer's explicit claim. No automatic retry of admitted work, automatic reply, automatic OpenCode startup, or multi-server coordination is provided.

## Isolated real-host smoke procedure

Build first with `npm run build`. Set `SCHEDULER_REAL_HOST=1` and run `npx vitest run test/chat-message-real-host.test.ts`. On Windows PowerShell, set the flag with `$env:SCHEDULER_REAL_HOST='1'`. Override `SCHEDULER_OPENCODE_BIN` to select the supported executable, and optionally set `SCHEDULER_EXPECTED_VERSION` to enforce its exact version. The default fixture executable is `C:/nvm4w/nodejs/node_modules/@opencode/cli/bin/opencode.exe`.

The fixture starts a private loopback host with separate data/config roots under `SCHEDULER_TEST_TMP` (default `C:/Users/Lars.Brandt/AppData/Local/Temp/opencode`), a deterministic loopback model, and a denial for shell tools. It does not use provider credentials or attach to the user's existing server. It creates A, B, and unrelated C before messaging, holds B busy, submits a durable request, releases B, then exercises question, answer, and explicit result delivery. It verifies participant privacy and retained model/agent/permissions. Cooldown can make the round trip take several minutes.

Evidence is written to `evidence.json`, `host.log`, and `requests.json` in the printed fixture directory. A skipped test is not a passed real-host check.

Verified on Windows x64, 2026-12-11:

- OpenCode 2.4.1: round-trip smoke passed; evidence `C:/Users/Lars.Brandt/AppData/Local/Temp/opencode/scheduler-chat-real-5ZUPqG/evidence.json`.
- OpenCode 2.4.5: additional round-trip smoke passed; evidence `C:/Users/Lars.Brandt/AppData/Local/Temp/opencode/scheduler-chat-real-WMR8jE/evidence.json`.

These are deterministic fixture checks, not certification of arbitrary model interpretation or business-task correctness. Reload/contention/rollback require their separate evidence.

## Acceptance scenario mapping

- Explicit scoped destinations: `chat-message-host.test.ts`, `chat-message-tools.test.ts` (project/directory, self, pagination, identity overrides); ambiguity is tool guidance, not automatic interpretation.
- Durable nonblocking send: `chat-message-store.test.ts`, `chat-messages.test.ts` (persist-before-publication, busy peers, idempotency and conflicts).
- Preserve recipient context and authority: `chat-message-host.test.ts` and the isolated real-host fixture (queue-only fields, trusted origin, no copied history, retained model/agent/permissions).
- Correlated asynchronous replies: `chat-messages.test.ts` and the real-host round trip (questions, direct parent/root identity, derived destination, authorized recipient, explicit result).
- Separate delivery/execution/result states: `chat-message.test.ts`, `chat-messages.test.ts`, `chat-message-dispatch.test.ts` (successful turn without task result, pending result delivery).
- Shared safe admission: `scheduler-external.test.ts`, `scheduler-dispatch.test.ts`, `automations.test.ts` (exclusion, cooldown, oldest work, independent targets), plus the opt-in real-host contention check.
- Restart-safe work and recovery: `chat-message-store.test.ts`, `chat-message-dispatch.test.ts`, `opencode-adapter.test.ts`, plus opt-in real-host reload (pending initial submit, possible handoff, offline uncertainty, mixed startup barriers).
- Bounded failures and target changes: `chat-message-host.test.ts`, `chat-message-dispatch.test.ts` (rename, missing/moved target, transient backoff, definite rejection, ambiguous acknowledgment).
- Participant inspection and safe cancellation: `chat-messages.test.ts`, `chat-message-tools.test.ts`, real-host C denial (participant privacy, pagination, moved caller, cancellation/admission race).
- Bounded traffic: `chat-message.test.ts`, `chat-message-store.test.ts`, `chat-messages.test.ts` (UTF-8 payload, target/location capacity, reply depth, no successor generation).
- Lifecycle isolation and compatibility: `api-contract.test.ts`, `opencode-adapter.test.ts`, isolated real-host fixture (both API contracts, no OpenChamber dependency, startup/unload cleanup and retained records).

Use `SCHEDULER_CHAT_RECOVERY=1` with the isolated host test for controlled pending/admitted restarts and message/timer/automation contention behind a restored barrier. Keep its evidence distinct from the basic round trip.

Initial extended runs on 2026-12-11 timed out on `CHAT_RESTART_PENDING` after a private server restart. Original diagnostics: `C:/Users/Lars.Brandt/AppData/Local/Temp/opencode/scheduler-chat-real-vTCNB3/host.log` and `requests.json`. An instrumented 2.4.1 run (`scheduler-chat-real-ynLp5z/recovery-progress.json`) proved that after explicit sender activation the message remained durably `pending`, while B still exposed `busy > idle` from the crashed foreground execution, despite an unrelated `outcome: succeeded`. The scheduler correctly refuses to infer idle from that field.

The recovery fixture now activates the owning location through A and submits ordinary foreground input to B so the host settles its own state before testing pending dispatch. This does not bypass an admitted-message recovery barrier. `chat-message-dispatch.test.ts` includes a regression for the stale busy timestamp case. A second fixture correction excludes `CONTROL:` instructions from assertions about actual scheduled inputs: creating a timer is not its execution.

Corrected full recovery/contention/downgrade runs passed on Windows x64, 2026-12-11:

- OpenCode 2.4.1: `C:/Users/Lars.Brandt/AppData/Local/Temp/opencode/scheduler-chat-real-ozLjua/evidence.json`.
- OpenCode 2.3.2: `C:/Users/Lars.Brandt/AppData/Local/Temp/opencode/scheduler-chat-real-1vKNpn/evidence.json`.

Both prove pending initial delivery exactly once after normal host activation, admitted uncertainty retained without replay, message/timer/automation exclusion behind the restored barrier, and downgrade/re-enable retention with old plugin 0.2.1. Logs and deterministic model requests are retained alongside each evidence file. These are isolated fixtures, not a promise of autonomous recovery of a host's stale busy timestamps or certification of arbitrary model behavior.

## Scenario-level verification index

Each heading below matches the change specification verbatim. Test paths are relative to `test/`; the real-host entry refers to the opt-in fixture, not a skipped default run.

- **Resolve an existing chat** — `chat-message-host.test.ts`, scoped discovery; ambiguity requires clarification in `chat_targets` guidance.
- **Reject identity override or foreign destination** — `chat-message-tools.test.ts`, sender override; `chat-message-host.test.ts`, foreign project/directory rejection.
- **Reject sending to oneself** — `chat-message-host.test.ts`, stable-ID target validation.
- **Sender and recipient are busy** — `chat-messages.test.ts`, nonblocking durable send; `chat-message-real-host.test.ts`, held recipient.
- **Persistence failure** — `chat-message-store.test.ts`, durable publication failure; `chat-message-dispatch.test.ts`, zero submissions on storage failure.
- **Repeat an acknowledged or uncertain tool call** — `chat-message-store.test.ts`, concurrent idempotent acceptance, conflict and reload.
- **User work races with admission** — `chat-message-host.test.ts`, queue-only prompt contract; `scheduler-dispatch.test.ts`, active execution race.
- **Message asks for privileged work** — `chat-message-host.test.ts`, unchanged permission inputs; `chat-message-real-host.test.ts`, retained shell-deny permission. No actual privileged side effect is attempted.
- **Ask a question and answer it** — `chat-messages.test.ts`, derived destinations and lineage; `chat-message-real-host.test.ts`, round trip.
- **Unauthorized reply reference** — `chat-messages.test.ts`, wrong recipient and undelivered parent rejection.
- **Explicit result** — `chat-messages.test.ts`, explicit result isolation; real-host result claim.
- **Recipient asks instead of completing** — `chat-message-dispatch.test.ts`, successful execution without inferred result; question/update behavior in `chat-messages.test.ts`.
- **Result is waiting for its destination** — `chat-messages.test.ts`, explicit result with `pending` transport.
- **Three producers target one chat** — `scheduler-external.test.ts`, mixed-producer exclusion/cooldown; real-host recovery contention behind a restored barrier.
- **Another target remains usable** — `chat-message-dispatch.test.ts`, target-local restored barrier and independent target.
- **Restart before admission** — `chat-message-dispatch.test.ts`, pending recovery and stale busy timestamps; real-host pending restart after normal host activation.
- **Crash around host acceptance** — `chat-message-dispatch.test.ts`, admitting/queued/delivered recovery without replay.
- **Offline completion cannot be proved** — `chat-message-dispatch.test.ts`, restored delivery cannot infer completion from idle/succeeded alone.
- **Target is renamed or moved** — `chat-message-host.test.ts`, stable ID and foreign location; `chat-message-dispatch.test.ts`, final revalidation.
- **Temporary inspection failure** — `chat-message-dispatch.test.ts`, bounded backoff and independent target.
- **Definitive rejection or uncertain acceptance** — `chat-message-dispatch.test.ts`, exact missing-session rejection versus ambiguous error.
- **Sender inspects outstanding work** — `chat-messages.test.ts`, participant list/detail; real-host state inspection.
- **Unrelated chat guesses a message ID** — `chat-messages.test.ts`, participant privacy; real-host unrelated C rejection.
- **Cancellation races with admission** — `chat-messages.test.ts`, serialized intent/cancel winner; `chat-message-dispatch.test.ts`, cancellation during revalidation.
- **Reply chain reaches its limit** — `chat-messages.test.ts`, depth 16 and rejection of successor.
- **Capacity or payload exceeds the limit** — `chat-message.test.ts`, UTF-8 bytes; `chat-message-store.test.ts`, concurrent target/location caps.
- **Use without a graphical client** — `chat-message-real-host.test.ts`, isolated HTTP server without OpenChamber.
- **Plugin reload with mixed outstanding work** — `opencode-adapter.test.ts`, restore all barriers before new dispatch and cleanup; real-host mixed recovery contention.

## Isolated downgrade and re-enable procedure

Set `SCHEDULER_CHAT_RECOVERY=1` and `SCHEDULER_ROLLBACK_PACKAGE` to an already installed pre-messaging package directory before running the real-host fixture. The fixture changes only its private config: it stops the private server, selects the older plugin, starts it with the same private data root, invokes `timer_list` to activate it, stops again, restores the messaging-enabled plugin, and inspects the original message IDs. It verifies pending content/idempotency and the unresolved admission identity survive, and that no second host message appears. It does not publish, downgrade the user's installation, remove storage, or clear recovery barriers.

The fixture's old package is version 0.2.1 without messaging (`scheduler-release-Cs1kjy/node_modules/@zebrajaeger/opencode-scheduler` under the approved temporary directory). Both full runs listed above include successful rollback evidence under `recovery.rollback`; the stored unresolved host message identity and pending payload/idempotency key survive without a second host message.

Final local gate on 2026-12-11: `npm run typecheck`, `npm test` (455 passed; 4 opt-in host tests skipped in the default suite), `npm run build`, and `openspec validate add-inter-chat-messaging --strict` passed. The new host fixture was separately executed with recovery and rollback enabled on both pinned versions above. All 28 specification scenarios have an entry in the scenario index, checked by `chat-message-docs.test.ts`. Existing timer/automation real-host fixtures were not rerun in this gate; their unit/API regressions passed, and the new host matrix exercised mixed-producer recovery exclusion.
