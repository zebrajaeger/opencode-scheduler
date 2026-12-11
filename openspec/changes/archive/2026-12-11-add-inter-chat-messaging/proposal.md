# Proposal

## Why

Existing, independently maintained OpenCode chats need to exchange requests, questions, and results without losing their accumulated context or depending on OpenChamber. Subagents already serve newly delegated work, while scheduled automations do not provide an immediate, correlated conversation between existing chats.

## What Changes

- Add explicit, asynchronous messaging between existing chats in the same project/plugin location, with discoverable targets and immutable sender identity.
- Provide correlated replies that return to the original sender without blocking either chat or copying its history.
- Persist pending messages and admission identities across restart; expose acceptance, delivery, execution outcome, and explicit task result separately.
- Use normal queued OpenCode delivery and existing session-level serialization, preserving target context and permissions.
- Make uncertainty, unavailable targets, queue limits, and reply-chain limits inspectable; never blindly replay an uncertain handoff.
- Keep automatic chat creation, project/worktree crossing, automatic replies, workflow dependencies, agent teams, and automatic OpenCode startup out of scope.
- Preserve existing timer and automation APIs and their recovery guarantees. No breaking API changes are intended.

## Capabilities

### New Capabilities

- `chat-messaging`: Scoped messaging and correlated replies between independently maintained existing chats, including durable delivery, inspection, cancellation before admission, and bounded conversation chains.

### Modified Capabilities

None. The new capability shares existing admission infrastructure but does not change timer or automation requirements.

## Impact

- Add messaging runtime, durable storage, and plugin tools alongside `src/automations.ts`, `src/automation-store.ts`, and `src/automation-tools.ts`.
- Integrate registration and lifecycle events in `src/opencode-adapter.ts`; reuse or extract scoped host helpers from `src/automation-host.ts` and reservations from `src/scheduler.ts` without weakening existing behavior.
- Use the existing official `@opencode/plugin` session, storage, and event APIs; no external service or OpenChamber dependency is planned.
- Add focused unit, compatibility, recovery, and real-host tests, plus English/German documentation and a reproducible messaging smoke procedure.
