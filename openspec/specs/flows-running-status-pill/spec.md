# flows-running-status-pill Specification

## Purpose
TBD - created by archiving change fix-flows-plugin-polish. Update Purpose after archive.

## Requirements

### Requirement: Running-flow status pill lives in the FLOWS subcard

The FLOWS subcard SHALL render a status pill above the action button row whenever a session has an active flow (`flowState !== null` per the flows-plugin's session-state context). The pill SHALL include:

- The status icon — animated spinner when `flowState.status === "running"`,
  a check when `"success"`, a warning when `"error"`, a stop when
  `"aborted"`. When the run is **waiting** (every running step has an open
  question, see `flow-parent-questions`) the icon SHALL be a static purple
  question mark instead of the spinner.
- The flow name (`flowState.flowName`).
- Agent counts (done / total) when status is `"running"` and the run is not
  waiting. A waiting run SHALL show `waiting` and the nearest remaining time
  instead. A **mixed** run (an open question plus a running step without one)
  SHALL keep the spinner and the counts and add a purple open-question count.
- An **Ask session** button while the run has an open question not yet sent
  (see `flow-parent-questions`). Click sends one
  `{ type: "plugin_action", pluginId: "flows", action: "flow.ask-session", sessionId, payload: { questionId, requestId } }`
  per open question not yet sent, via `usePluginSend`; disabled when all are sent.
- An "Abort" button when status is `"running"`. Click sends
  `{ type: "plugin_action", pluginId: "flows", action: "flow.abort", sessionId }`
  via `usePluginSend`, then, when the run carries a `runId`,
  `{ type: "plugin_action", pluginId: "flows", action: "flow.dismiss-summary", sessionId, payload: { runId } }`
  so the aborted run is closed and never shown again. The pill SHALL NOT send a `flow_control` message.

#### Scenario: Pill renders when flow is running

- **GIVEN** a session whose `flowState.flowName = "custom:test"` and
  `flowState.status = "running"` with 1 of 3 agents complete and no open question
- **WHEN** the user views the FLOWS subcard
- **THEN** the subcard SHALL render the pill showing
  "custom:test · 1/3 agents" with the animated spinner icon

#### Scenario: Pill includes Abort button when running

- **GIVEN** the pill is rendering for a flow whose `status = "running"`
- **WHEN** the user clicks the "Abort" button
- **THEN** the plugin SHALL dispatch
  `{ type: "plugin_action", pluginId: "flows", action: "flow.abort", sessionId }`
  via `usePluginSend`

#### Scenario: Pill omits Abort when flow is not running

- **GIVEN** the pill is rendering for a flow whose `status = "success"`,
  `"error"`, or `"aborted"`
- **THEN** the rendered pill SHALL NOT include an Abort button

#### Scenario: Pill is hidden when no flow active

- **GIVEN** a session whose `flowState` is `null` (no flow running or
  recently completed)
- **WHEN** the FLOWS subcard renders
- **THEN** the subcard SHALL NOT render the status pill

#### Scenario: Waiting flow

- **GIVEN** flow `ship-feature` is running and its only running step has an open question expiring in 58 minutes
- **WHEN** the FLOWS subcard renders
- **THEN** the pill SHALL show a static purple question-mark icon, "ship-feature · waiting", `58m`, **Ask session** and Abort

#### Scenario: Mixed flow

- **GIVEN** a running flow with 1 of 4 agents done, one step waiting on a question and another step still running
- **WHEN** the FLOWS subcard renders
- **THEN** the pill SHALL show the spinner, "ship-feature · 1/4 agents", a purple open-question count of 1, **Ask session** and Abort

#### Scenario: Ask session from the pill

- **GIVEN** one open question `q-7f2` not yet sent
- **WHEN** the user clicks **Ask session** on the pill
- **THEN** the plugin SHALL dispatch `{ type: "plugin_action", pluginId: "flows", action: "flow.ask-session", sessionId, payload: { questionId: "q-7f2", requestId } }`

#### Scenario: Pill Abort closes the run by runId

- **GIVEN** the pill is rendering running run `r9`
- **WHEN** the user clicks the "Abort" button
- **THEN** the plugin SHALL dispatch `flow.abort` and then `flow.dismiss-summary` with `payload: { runId: "r9" }`
- **AND** the pill SHALL NOT render for run `r9` afterwards

### Requirement: Flow activity badge no longer claims `session-card-badge`

The flows-plugin manifest SHALL NOT contain a
`session-card-badge` claim. The `FlowActivityBadge` renderer remains
available as a component, but it is consumed only by
`SessionFlowActions` (inside the FLOWS subcard) — not by the
`session-card-badge` slot.

#### Scenario: Manifest has no session-card-badge claim

- **WHEN** static analysis inspects
  `packages/flows-plugin/package.json#pi-dashboard-plugin.claims`
- **THEN** no claim SHALL have slot `"session-card-badge"`

#### Scenario: WORKSPACE subcard no longer shows flow activity

- **GIVEN** a session whose `flowState.flowName = "custom:test"` is
  running
- **WHEN** the user views the WORKSPACE subcard
- **THEN** the WORKSPACE subcard SHALL NOT render any flow activity
  badge for this session
- **AND** the FLOWS subcard SHALL render the status pill (per the
  Requirement above)
