# Spec Delta

## MODIFIED Requirements

### Requirement: Discoverable automation tools
The plugin SHALL expose `automation_create`, `automation_list`, `automation_update`, `automation_pause`, `automation_resume`, and `automation_remove`. Descriptions SHALL explain schedule units, target policies, persistence, ownership, missed-occurrence defaults, and cancellation limits without requiring additional agent instructions. Creation and update guidance SHALL explain that explicit once-only catch-up of missed starts maps to `missedPolicy: "catch-up-once"`, Monday–Friday at 09:00 maps to `0 9 * * 1-5`, and calendar configuration requires an explicit IANA time zone and target. The guidance SHALL distinguish missed starts from retries of failed or interrupted executions and SHALL explain owning-runtime activation and existing admission constraints.

#### Scenario: Natural-language routine
- **WHEN** a user asks for a weekday assigned-PR report with direct links in a new chat
- **THEN** the agent can represent the routine using the registered automation tools
- **AND** the report remains a normal prompt task rather than a provider-specific scheduler operation

#### Scenario: Explicit pause versus run interruption
- **WHEN** the agent inspects the automation tools
- **THEN** their descriptions distinguish pausing future occurrences from interrupting a currently executing chat

#### Scenario: Weekday routine with explicit once-only catch-up
- **WHEN** an agent inspects creation guidance for “jeden Mo–Fr um 9 Uhr mache XXXX; verpasste Starts so bald wie möglich nachholen, aber nur einmal” with the user-specified zone `Europe/Berlin` and target “here”
- **THEN** the guidance identifies `{ "kind": "cron", "expression": "0 9 * * 1-5", "timeZone": "Europe/Berlin" }`, `{ "kind": "current" }`, and `missedPolicy: "catch-up-once"` as the structured representation
- **AND** the configured task remains the user's prompt without provider-specific scheduling configuration

#### Scenario: Missing calendar zone or target
- **WHEN** the agent inspects creation guidance for a calendar routine whose time zone or target is unknown
- **THEN** the descriptions direct it to clarify those values rather than silently choosing the machine's zone or an arbitrary chat

#### Scenario: Explain earliest catch-up and its limits
- **WHEN** the agent inspects create or update guidance for explicit catch-up after downtime
- **THEN** the guidance explains that multiple inactive missed starts coalesce into one due run when the owning OpenCode server and plugin location are active again
- **AND** it explains that busy targets, shared spacing, ordinary permissions, and unresolved prior handoffs can delay or block admission
- **AND** it does not promise automatic OpenCode launch or automatic retries of failed or interrupted runs

#### Scenario: Catch-up is not the default
- **WHEN** a routine is created without an explicit request to catch up missed starts
- **THEN** the tool retains `missedPolicy: "skip"` as its default
