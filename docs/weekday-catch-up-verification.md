# Weekday catch-up verification

Change: `reliable-weekday-catch-up`. Recorded on 2026-12-07, Windows x64.

## Automated checks

- `npm run typecheck`: passed.
- `npm run build`: passed.
- `npm test`: 259 passed, 3 isolated-host tests skipped by their default opt-in gates.
- `openspec validate reliable-weekday-catch-up --strict`: passed.
- `git diff --check`: passed. No dependency, API argument, persistence schema, main-spec or historical archive changes.
- Before the runtime correction, the new `weekday pending catch-up survives reload before the next nominal slot without admission` test failed at the second activation's pending timestamp assertion. After the correction, it passes with fresh runtime/store/scheduler instances over the same persisted storage.

## Scheduling delta scenario evidence

All named tests below are in `test/automations.test.ts`, unless stated otherwise.

- **User requests catch-up**: `explicit catch-up collapses missed slots to one outstanding current-state check` verifies one prompt and a future next slot.
- **Nothing was missed**: `weekday catch-up before the first nominal occurrence does not invent missed history` verifies no startup submission across reload before the first date.
- **Several missed weekday mornings**: `Saturday activation catches up missed weekdays once and completed reload waits until Monday` verifies one immediate admission, the missed Monday identity, and next Monday 09:00 Berlin after correlated completion.
- **Restart before deferred catch-up starts**: `weekday pending catch-up survives reload before the next nominal slot without admission` verifies persisted pending identity with no prepared run. `additional offline weekday slots retain one pending catch-up until the busy target is idle` verifies later admission via the ordinary eligibility check. Existing `test/scheduler-external.test.ts` tests retain shared reservation and spacing coverage.
- **Additional missed slots during repeated downtime**: `additional offline weekday slots retain one pending catch-up until the busy target is idle` verifies the earliest pending identity and one accepted prompt after more weekday slots elapsed.
- **Reload after a completed catch-up**: `Saturday activation catches up missed weekdays once and completed reload waits until Monday` verifies persisted completion and no repeated admission on Sunday.
- **Previously attempted run is not a missed start**: `persisted %s catch-up is not retried on reload` covers failed, cancelled and interrupted outcomes; `catch-up reload retains unresolved admission identity instead of resubmitting` covers accepted but unproved completion. `activation discards consumed pending and overdue timestamps after clock rollback` verifies the consumed high-water boundary.
- **User pause is respected on startup**: `paused catch-up stays inactive across reload until explicit resume` verifies persisted pause and an explicit resume before admission.

## Management delta scenario evidence

All named tests below are in `test/automation-tools.test.ts`.

- **Natural-language routine**: existing `weekday PR-link request uses explicit zone and reusable-new-chat policy without provider integration` verifies the structured tool representation, not probabilistic language interpretation.
- **Explicit pause versus run interruption**: existing runtime interruption tests and unchanged pause descriptions distinguish future admissions from an executing session.
- **Weekday routine with explicit once-only catch-up**: `German weekday once-only catch-up request persists explicit zone target and policy` verifies returned/persisted arguments, unchanged schema version and no provider/retry fields.
- **Missing calendar zone or target**: `create and update describe weekday missed-start catch-up without changing required arguments` verifies clarification guidance in both descriptions and the unchanged required input contract. Existing invalid calendar/target tests verify controlled rejection.
- **Explain earliest catch-up and its limits**: the same create/update description test verifies owning-runtime activation, shared spacing, ordinary permissions, unresolved barriers and no automatic launch or failure retry.
- **Catch-up is not the default**: `automation tool inventory schemas defaults and control operations are discoverable` and existing weekday skip-default tests verify persisted `skip` without explicit catch-up.

Documentation tests in `test/automation-docs.test.ts` verify matching bilingual examples, explicit inputs, missed-start-only limits, and the unexecuted C01 marker. The historical-contract test projects the two modified requirements in memory and permits only the original or explicitly planned content before synchronization; archived artifacts are not rewritten.

## Evidence limitations

The new **C01** private-client procedure in `docs/smoke-test.md` is **unexecuted**. The dated calendar tests use deterministic fake time, not real waiting across weekdays or changes to the system clock. Hard-coded request/tool fixtures do not certify arbitrary model interpretation. A coalesced obligation is not a distributed exactly-once task-success guarantee; unresolved prior admissions still block automatic resubmission. Existing A01–A12 client evidence remains historical and does not certify this change.

## Isolated-host integration

The opt-in `npm run test:integration` run passed all three suites on pinned **OpenCode 2.4.1**, Windows x64, in **339.78 seconds**. It used `SCHEDULER_REAL_HOST=1`, `SCHEDULER_EXPECTED_VERSION=2.4.1` and the existing private binary under `scheduler-cli-241/node_modules/@opencode/cli/bin/opencode.exe`. Only disposable loopback servers, fixture models and unique configuration/state directories were used; no shared server was restarted or reconfigured.

Evidence directories under `C:/Users/Lars.Brandt/AppData/Local/Temp/opencode/`:

- `scheduler-real-zgcHPn`: timer/lifecycle suite, including `history.json`, `lifecycle-history.json`, `automation-evidence.json` and `test-output.log`.
- `scheduler-automation-real-ogmRvv/evidence.json`: persistent-definition/restart/recovery suite; recorded version `2.4.1`.
- `scheduler-automation-acceptance-W5Uyvh/evidence.json`: misfire, target, shared-dispatch and terminal-outcome acceptance suite; recorded version `2.4.1`.

The three default-skipped tests in the unit run are counted here only because this separate opt-in run executed and passed them. This run does not recertify OpenCode 2.3.2, arbitrary model interpretation or the unexecuted C01 client procedure.
