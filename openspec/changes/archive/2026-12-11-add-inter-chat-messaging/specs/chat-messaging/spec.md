# Chat Messaging Spec Delta

## Purpose

Enable independently maintained OpenCode chats to exchange durable requests, questions, and explicit results while retaining their own context, permissions, and working location.

## ADDED Requirements

### Requirement: Explicit scoped destinations
The plugin SHALL discover bounded, paginated existing-chat candidates matching the invoking project and directory. Sending SHALL require a concrete target ID. Source identity SHALL come from the invocation, not caller-supplied fields. Ambiguous descriptions, self-targets, and foreign targets SHALL NOT create messages. Workspace identity SHALL namespace storage but SHALL NOT add a target eligibility boundary.

#### Scenario: Resolve an existing chat
- **WHEN** an agent lists targets using a title search
- **THEN** it receives only in-scope IDs, titles, locations, and activity states
- **AND** an ambiguous description requires clarification rather than first-match selection

#### Scenario: Reject identity override or foreign destination
- **WHEN** input attempts to override the sender or names an out-of-scope target
- **THEN** it fails without persistence, admission, or foreign-context disclosure

#### Scenario: Reject sending to oneself
- **WHEN** a chat addresses itself
- **THEN** the plugin rejects the send and points to ordinary chat input or timers instead

### Requirement: Durable nonblocking send
A valid send SHALL persist its immutable ID, sender, target, content, kind, creation time, and correlation before reporting acceptance. It SHALL return without waiting for either chat to become idle or for a reply. Failed persistence SHALL NOT dispatch a prompt or report acceptance. A caller-provided idempotency key SHALL deduplicate identical retries from that sender within the owning scope.

#### Scenario: Sender and recipient are busy
- **WHEN** a valid request is sent during the sender's active execution to a busy recipient
- **THEN** the tool promptly returns its persisted message ID and pending state
- **AND** delivery waits without blocking the sender's execution

#### Scenario: Persistence failure
- **WHEN** storing a new message fails
- **THEN** the send reports a bounded error and no prompt is submitted

#### Scenario: Repeat an acknowledged or uncertain tool call
- **WHEN** a sender repeats identical input using the same idempotency key
- **THEN** it receives the original message ID and current state without creating another message
- **AND** different input under that key is rejected as a conflict

### Requirement: Preserve recipient context and authority
Messages SHALL use ordinary queued delivery without interrupting existing work or overriding the recipient's history, agent, model, permissions, or location. The visible envelope SHALL identify the originating chat and message correlation as inter-chat content, not a user or system directive. The plugin SHALL NOT copy chat histories, execute requested tools itself, bypass approval, or automatically generate replies.

#### Scenario: User work races with admission
- **WHEN** foreground work starts after the idle check but before submission
- **THEN** delivery queues behind that work without steering or interrupting it

#### Scenario: Message asks for privileged work
- **WHEN** the received content requests an operation requiring approval
- **THEN** the recipient's ordinary permission process remains in force
- **AND** sender-controlled text does not alter the envelope's trusted origin fields

### Requirement: Correlated asynchronous replies
A reply SHALL reference a delivered message addressed to the invoking chat and derive its destination from that message's sender. It SHALL preserve a root conversation ID and direct parent ID, support question, update, and result kinds, and use the same durable asynchronous delivery contract as a send. A reply SHALL NOT be generated merely because execution ended.

#### Scenario: Ask a question and answer it
- **WHEN** B replies with a question to A's delivered request and A replies to that question
- **THEN** both new messages retain the root conversation ID, reference their direct parents, and return to the correct peer
- **AND** neither sender waits for the other's processing

#### Scenario: Unauthorized reply reference
- **WHEN** a chat attempts to reply to a message not delivered to that chat
- **THEN** the operation fails without sending or exposing that message's content

#### Scenario: Explicit result
- **WHEN** the original request recipient sends a result reply with outcome succeeded, failed, or blocked
- **THEN** that explicit claim is inspectable against the request independently of transport and execution status
- **AND** a question or update alone does not mark the request completed

### Requirement: Separate delivery execution and result states
Inspection SHALL distinguish durable acceptance, pending admission, host acceptance, delivery, correlated execution outcome, and uncertainty. A successful turn or idle session SHALL NOT prove task success. An explicit result SHALL remain a sender-reported claim rather than independent verification, and its own delivery state SHALL remain visible.

#### Scenario: Recipient asks instead of completing
- **WHEN** a request's execution succeeds after sending a question
- **THEN** its execution outcome is succeeded but no successful task result is inferred

#### Scenario: Result is waiting for its destination
- **WHEN** a result reply has been persisted but not yet delivered
- **THEN** inspection shows the explicit result and the reply's pending delivery separately

### Requirement: Shared safe admission
Messages, timers, and automations targeting a session SHALL share an exclusive admission reservation and the effective session minimum spacing. Busy or unknown sessions and unresolved admissions SHALL defer new input. A reservation SHALL remain until correlated terminal evidence. Different sessions SHALL progress independently; eligible work SHALL NOT starve indefinitely.

#### Scenario: Three producers target one chat
- **WHEN** a message, timer, and automation become eligible together
- **THEN** at most one prompt is admitted at a time and the other work waits through completion and cooldown
- **AND** repeated arrivals cannot indefinitely starve an already eligible producer

#### Scenario: Another target remains usable
- **WHEN** one target has an unresolved handoff and a second target is eligible
- **THEN** work for the second target can proceed independently

### Requirement: Restart-safe pending work and recovery
Pending messages SHALL survive restart without automatic expiry and resume only with the owning OpenCode runtime active. Admission identity SHALL be persisted before submission. A possible handoff SHALL NOT be replayed automatically; insufficient correlated evidence SHALL leave an inspectable unresolved barrier. Neither current idle state nor message presence alone SHALL establish a terminal outcome.

#### Scenario: Restart before admission
- **WHEN** a persisted message has never entered admission and the plugin restarts
- **THEN** it remains pending and is eligible for one initial submission when its target is eligible

#### Scenario: Crash around host acceptance
- **WHEN** the plugin restarts after saving admission intent but without a definitive handoff outcome
- **THEN** it reconciles the recorded host message identity rather than resubmitting
- **AND** insufficient evidence retains an unresolved target barrier

#### Scenario: Offline completion cannot be proved
- **WHEN** the recorded host message is present after restart but no correlated terminal outcome can be established
- **THEN** the message remains unresolved even if the target is idle

### Requirement: Bounded failures and target changes
Confirmed deletion or movement of a target outside the owning location SHALL fail an unadmitted message with an actionable reason, without substitution. Transient inspection errors SHALL NOT masquerade as deletion. Definitive submission rejection or execution failure SHALL NOT trigger automatic retries. Uncertain submission or event-stream loss SHALL conservatively block affected admissions.

#### Scenario: Target is renamed or moved
- **WHEN** a target is renamed
- **THEN** delivery continues to its stored ID rather than resolving the title again
- **AND** confirmed movement outside scope before admission fails the message without creating another chat

#### Scenario: Temporary inspection failure
- **WHEN** target inspection fails transiently before any submission attempt
- **THEN** the message remains pending with a bounded diagnostic rather than being marked deleted

#### Scenario: Definitive rejection or uncertain acceptance
- **WHEN** host submission definitively rejects a message
- **THEN** it becomes failed without automatic retry
- **AND** an ambiguous handoff instead remains unresolved without replacement submission

### Requirement: Participant inspection and safe cancellation
The plugin SHALL provide bounded paginated listing and detail inspection to each message's sender and recipient, with content, correlation, timestamps, states, and bounded errors. Other chats SHALL receive a scope-local not-found result for that message. The sender SHALL be able to cancel a message only before admission intent is committed; cancellation SHALL survive restart and SHALL NOT interrupt execution or retract admitted input.

#### Scenario: Sender inspects outstanding work
- **WHEN** a sender lists sent messages and opens one by ID
- **THEN** it can distinguish busy deferral from host acceptance, delivery, failure, and uncertainty

#### Scenario: Unrelated chat guesses a message ID
- **WHEN** another in-scope chat requests detail or cancellation of a message in which it is not a participant
- **THEN** it receives not-found without content or mutation

#### Scenario: Cancellation races with admission
- **WHEN** cancellation is persisted before admission intent
- **THEN** the message is never submitted, including after restart
- **AND** cancellation after admission intent is rejected without releasing any outstanding barrier

### Requirement: Bounded message traffic
The plugin SHALL enforce documented finite limits on payload size, outstanding messages, and correlated chain depth. Limits SHALL apply before accepting new work, including replies, and SHALL NOT discard accepted work. The envelope SHALL say that acknowledgment-only replies are unnecessary. No message SHALL create an automatic reply or successor task.

#### Scenario: Reply chain reaches its limit
- **WHEN** another correlated reply would exceed the documented depth limit
- **THEN** it is rejected with a bounded limit error and no successor message is created

#### Scenario: Capacity or payload exceeds the limit
- **WHEN** a new send or reply exceeds a documented payload or outstanding-work limit
- **THEN** it is rejected before acceptance while already accepted messages remain intact

### Requirement: Lifecycle isolation and compatibility
Messaging SHALL work through the plugin's official APIs without OpenChamber. Its storage and tools SHALL remain distinct from schedules. Restart SHALL install all durable recovery barriers before new dispatch. Unload SHALL stop admissions and release runtime resources without deleting pending messages. Existing timer and automation behavior SHALL remain compatible; multi-server coordination is not promised.

#### Scenario: Use without a graphical client
- **WHEN** the plugin runs in a supported OpenCode host without OpenChamber
- **THEN** discovery, sending, replies, and inspection remain available

#### Scenario: Plugin reload with mixed outstanding work
- **WHEN** messages and automations have outstanding admissions during reload
- **THEN** their recovery barriers are restored before any message, timer, or automation can submit new work
- **AND** unload does not silently delete pending messages or alter saved schedules
