# Spec Delta

## MODIFIED Requirements

### Requirement: Abort flow button
The flow dashboard header SHALL include an "Abort" button that dispatches `plugin_action { pluginId: "flows", action: "flow.abort" }` to stop the running flow. When the flow slot's run is `running`, carries a `runId` and is the displayed run (no other flow tab selected), the button SHALL also dispatch `plugin_action { pluginId: "flows", action: "flow.dismiss-summary", payload: { runId } }` for that run, so the aborted run is closed and never shown again, live or after replay.

#### Scenario: Abort running flow
- **WHEN** the user clicks the abort button while a flow is running
- **THEN** a `plugin_action` with `pluginId: "flows"` and `action: "flow.abort"` SHALL be sent to the server
- **AND** no `flow_control` message SHALL be sent

#### Scenario: Abort button hidden when no flow running
- **WHEN** no flow is active for the session
- **THEN** the abort button SHALL NOT be displayed

#### Scenario: Abort closes the run by runId
- **GIVEN** running run `r9` is shown in the flow slot
- **WHEN** the user clicks Abort in the panel header
- **THEN** `flow.abort` SHALL be sent, followed by `flow.dismiss-summary` with `payload.runId` `r9`
- **AND** run `r9` SHALL NOT be shown in the flow slot afterwards, live or after a restart or refresh

#### Scenario: Abort with another flow tab selected
- **GIVEN** running run `r9` of flow `alpha` is the slot run and the user has selected the tab of finished flow `beta`
- **WHEN** the user clicks Abort
- **THEN** only `flow.abort` SHALL be sent and flow `beta` SHALL stay visible

#### Scenario: Abort of a run without runId
- **GIVEN** the running run carries no `runId` (older pi-flows)
- **WHEN** the user clicks Abort
- **THEN** only `flow.abort` SHALL be sent

#### Scenario: Run cancelled outside the dashboard stays visible
- **GIVEN** run `r7` ended with `flow_complete { status: "aborted" }` without a dashboard Abort click (e.g. an agent `flow_control cancel`)
- **WHEN** the session is replayed
- **THEN** run `r7` SHALL remain eligible for the flow slot until the user closes it
