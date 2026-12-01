# Spec Delta

## MODIFIED Requirements

### Requirement: Dismissal survives replay
Dismissing a finished flow run that carries a `runId` SHALL be persisted by the flows plugin bridge as a `flow-run-close` session entry, and the reduced flow state SHALL exclude every run whose `runId` was dismissed, regardless of the order in which the dismiss and the run's events arrive. A dismiss without a `runId` SHALL keep the live-only clear-all behaviour. A running run the user aborted from the dashboard counts as dismissed (see `flow-controls` "Abort flow button") and SHALL likewise never reappear, live or on replay.

#### Scenario: Dismissed run stays dismissed after reload
- **GIVEN** a finished run `batch:apply` with `runId` `r1` that the user dismissed while the session was connected
- **WHEN** the session is replayed from its persisted entries
- **THEN** the flow slot SHALL NOT show `batch:apply`

#### Scenario: Close record sorted before the run's events
- **WHEN** the reducer receives `flow_summary_dismissed { runId: "r1" }` before `flow_started { runId: "r1" }` and `flow_complete` for that run
- **THEN** the resulting flow state SHALL NOT contain run `r1`

#### Scenario: Only the dismissed run is removed
- **GIVEN** finished runs `r1` (`alpha`) and `r2` (`beta`)
- **WHEN** `flow_summary_dismissed { runId: "r1" }` is reduced
- **THEN** `beta` SHALL remain in the flow state and `alpha` SHALL NOT

#### Scenario: Legacy dismiss without runId
- **WHEN** `flow_summary_dismissed {}` is reduced
- **THEN** the flow state SHALL be cleared as before and the bridge SHALL persist nothing

#### Scenario: Dashboard-aborted run does not reopen after restart
- **GIVEN** the user aborted running run `r9` from the dashboard, so `flow-run-close { runId: "r9" }` and `flow_complete { runId: "r9", status: "aborted" }` were persisted
- **WHEN** the session is replayed after a dashboard server restart
- **THEN** the flow slot SHALL NOT show run `r9`

## ADDED Requirements

### Requirement: Flow state is reduced per run
The flows plugin SHALL reduce each flow event that carries a `runId` into the state of that run only, so events of different runs MAY interleave in any order without changing any run's state. Within a run, events SHALL apply in stream order. `flow_summary_started` and `flow_summary_ready`, which carry no `runId`, SHALL apply to the run the flow slot shows when its flow name matches. Other events without a `runId` SHALL keep the single-slot behaviour.

#### Scenario: Interleaved runs after a pi-flows seq reset
- **GIVEN** the persisted runs of session `01a2135b…`: `f8662098` (seq 0..834, success), `9eb020f0` (seq 1312..1517, aborted, started 2026-11-30) and live run `d585f5b9` (seq 0..821, started 2026-12-01, no `flow_complete`), replayed sorted by `seq` so their events interleave
- **WHEN** the session flow state is reduced
- **THEN** run `d585f5b9` SHALL have status `running` with only its own agent cards
- **AND** `f8662098` SHALL be `success` and `9eb020f0` `aborted`, each with only its own cards

#### Scenario: Completion of another run does not end a running run
- **GIVEN** run `C` is running
- **WHEN** `flow_complete { runId: "B", status: "aborted" }` is reduced
- **THEN** run `C` SHALL remain `running`

#### Scenario: Summary-ready applies to the shown run
- **GIVEN** run `C` of flow `batch:apply` completed and is shown in the flow slot
- **WHEN** `flow_summary_ready { flowName: "batch:apply", nextStep: "/opsx:archive" }` without a `runId` is reduced
- **THEN** run `C` SHALL carry `nextStep` `/opsx:archive` and the summary stats

#### Scenario: Legacy events without runId
- **WHEN** flow events without a `runId` are reduced
- **THEN** the resulting flow state SHALL equal the single-slot reduction used before this change

#### Scenario: Rejected start does not touch any run
- **GIVEN** run `C` is running
- **WHEN** `flow_complete { status: "rejected", flowName: "x" }` without a `runId` is reduced
- **THEN** run `C` SHALL remain `running` and the last rejection SHALL name flow `x`

### Requirement: Flow slot shows the latest-started run
The flow slot SHALL show the run with the latest start time, taken from its `flow_started` timestamp or its snapshot `startedAt` and never from `seq`, and SHALL show nothing when that run is dismissed. A dismissal SHALL NOT bring an older run into the slot. For each flow name, the per-flow list SHALL hold that name's latest-started run and SHALL drop the name when that run is dismissed.

#### Scenario: Newer run wins over a higher-seq older run
- **GIVEN** finished run `A` (started 2026-11-30, seq 1312..1517) and run `D` (started 2026-12-01, seq 0..821), neither dismissed
- **WHEN** the session flow state is reduced
- **THEN** the flow slot SHALL show run `D`

#### Scenario: Dismissing the shown run empties the slot
- **GIVEN** finished runs `A` (older) and `D` (newer) of different flows, and the slot shows `D`
- **WHEN** `flow_summary_dismissed { runId: "D" }` is reduced
- **THEN** the flow slot SHALL show no run

#### Scenario: Snapshot-seeded run wins over a higher-seq older run
- **GIVEN** finished run `A` (started 2026-11-30, its records replayed) and run `D` known only from a `flow_run_snapshot` with `startedAt` 2026-12-01
- **WHEN** the session flow state is reduced
- **THEN** the flow slot SHALL show run `D`
- **AND** the latest flow start time SHALL be `D`'s `startedAt`

#### Scenario: A stale running run does not pin the slot
- **GIVEN** run `P` replays as `running` because its pi process died before `flow_complete`, and a later run `Q` completed
- **WHEN** the session flow state is reduced
- **THEN** the flow slot SHALL show run `Q`
- **AND** the rendered flow panel and the dock chip SHALL show run `Q`, not `P`

### Requirement: A live run reattaches from a bridge snapshot
When the flows plugin client receives a `flow_run_snapshot { runId, flowName, startedAt, state }`, it SHALL set that run's state to the snapshot, and later events for that run SHALL apply on top of it. While the viewed session has an event for a `runId` that has no state, no `flow_complete` and is not dismissed, the client SHALL send `plugin_action flow.request-catalog` at the catalog re-ask interval, up to the catalog attempts per view, until that run has state.

#### Scenario: Live run reattaches after a server restart
- **GIVEN** run `d585f5b9` is still running in pi and the dashboard server restarts, and the replay window leaves its `flow_started` in the unloaded gap
- **WHEN** the bridge answers the server's report request with `flow_run_snapshot` for `d585f5b9`
- **THEN** the flow slot SHALL show `d585f5b9` as running with its agent cards
- **AND** each later live event for `d585f5b9` SHALL update its cards

#### Scenario: Orphan run triggers a bounded re-ask
- **GIVEN** the viewed session has events for run `R`, no state for `R`, and `R` is not dismissed
- **WHEN** one re-ask interval passes
- **THEN** the client SHALL send `flow.request-catalog` for that session
- **AND** it SHALL repeat at each interval up to the configured attempts, and SHALL stop as soon as a snapshot for `R` is reduced

#### Scenario: Finished run in the replay gap is not asked for
- **GIVEN** run `F`'s `flow_started` is in the unloaded gap and its `flow_complete` was replayed
- **WHEN** the session flow state is reduced
- **THEN** the client SHALL NOT send `flow.request-catalog` on account of `F`

#### Scenario: Malformed snapshot is ignored
- **GIVEN** run `R` has state from replayed events
- **WHEN** a `flow_run_snapshot` for `R` without a valid `state` is reduced
- **THEN** run `R` SHALL keep its state

#### Scenario: Dismissed run's snapshot stays hidden
- **GIVEN** run `R` was dismissed
- **WHEN** a `flow_run_snapshot` for `R` is reduced
- **THEN** the flow slot SHALL NOT show `R`
