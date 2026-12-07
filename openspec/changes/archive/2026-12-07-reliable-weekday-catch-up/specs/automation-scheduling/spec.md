# Spec Delta

## MODIFIED Requirements

### Requirement: Explicit coalesced catch-up
Only an explicit `catch-up-once` policy SHALL make inactive missed occurrences eligible at activation or resume. One or more missed occurrences SHALL produce at most one catch-up prompt using the current definition. Successful consumption SHALL advance to future recurrence slots without replaying older occurrences. An enabled, unadmitted pending catch-up SHALL survive repeated activation and coalesce further missed slots until admission or explicit clearing by existing management operations. Activation SHALL attempt eligible catch-up without waiting for the next nominal occurrence, subject to existing execution-state, spacing, permission, and recovery constraints. Catch-up SHALL NOT retry previously admitted failed, interrupted, cancelled, or unresolved runs.

#### Scenario: User requests catch-up
- **WHEN** a daily PR report with `catch-up-once` is reactivated after three missed reports
- **THEN** exactly one current-state report becomes due, not three reports
- **AND** the next recurrence after that run is strictly in the future

#### Scenario: Nothing was missed
- **WHEN** a catch-up-enabled automation is reactivated before its first due occurrence
- **THEN** it waits for that occurrence rather than running merely on startup

#### Scenario: Several missed weekday mornings
- **GIVEN** an enabled `0 9 * * 1-5` automation in `Europe/Berlin` with `catch-up-once` missed Monday through Friday while its owning runtime was inactive
- **WHEN** the owning runtime activates on Saturday with an eligible target and no prior outstanding admission
- **THEN** one catch-up prompt is attempted during activation without waiting until Monday
- **AND** after correlated completion the next nominal occurrence is Monday at 09:00 in the saved zone

#### Scenario: Restart before deferred catch-up starts
- **GIVEN** activation has persisted one pending catch-up and advanced the next nominal occurrence into the future, but the target remains busy and no admission has been prepared
- **WHEN** the owning runtime stops and activates again before that next nominal occurrence
- **THEN** the same catch-up remains pending rather than being discarded
- **AND** it is admitted once when the target becomes eligible, subject to shared spacing

#### Scenario: Additional missed slots during repeated downtime
- **GIVEN** one catch-up remains pending and unadmitted
- **WHEN** further nominal slots elapse while the owning runtime is inactive and it activates again
- **THEN** the old pending catch-up and the additional slots remain one obligation rather than a replay queue

#### Scenario: Reload after a completed catch-up
- **GIVEN** the catch-up's correlated completion and future recurrence were durably recorded
- **WHEN** the owning runtime activates again before the next nominal occurrence
- **THEN** it does not admit another catch-up for the consumed slots

#### Scenario: Previously attempted run is not a missed start
- **GIVEN** an automation has a persisted failed, interrupted, cancelled, or unresolved admission
- **WHEN** the owning runtime activates with `catch-up-once`
- **THEN** that admission is not automatically resubmitted as catch-up
- **AND** existing pause, consumed-occurrence, and unresolved-recovery rules continue to apply to the respective outcome

#### Scenario: User pause is respected on startup
- **GIVEN** a catch-up-enabled automation was explicitly paused before admission
- **WHEN** the owning runtime activates after further missed slots
- **THEN** no catch-up is admitted until explicit resume applies the configured missed policy
