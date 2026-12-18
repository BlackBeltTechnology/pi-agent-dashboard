# Spec Delta

## ADDED Requirements

### Requirement: Flows bridge reports its active run as background work
When the core bridge's background-work probe fires, the flows plugin bridge SHALL add one entry of kind `flow`, with count 1 and the flow name as label, while a run is active in its own process (same tracking as "Flows bridge reports the active run on request"). It SHALL add nothing while no run is active. It SHALL add to the probe's list, never replace it, and SHALL never throw. When a run starts or ends it SHALL signal a background-work change.

#### Scenario: Active run is reported
- **GIVEN** run `d585f5b9` of `batch:apply` started in this pi process and has not completed
- **WHEN** the background-work probe fires
- **THEN** the bridge SHALL add `{kind: "flow", count: 1, label: "batch:apply"}`

#### Scenario: Completed or cancelled run is not reported
- **GIVEN** the last run in this pi process emitted `flow:complete` with its `runId`, including after a cancel
- **WHEN** the background-work probe fires
- **THEN** the bridge SHALL add no entry

#### Scenario: Run start signals a change
- **WHEN** a run starts in this pi process
- **THEN** the bridge SHALL signal a background-work change, so a heartbeat reporting the run is sent right away

#### Scenario: Another plugin's entry is kept
- **GIVEN** another plugin has already added an entry to the probe's list
- **WHEN** the flows bridge answers with an active run
- **THEN** both entries SHALL be in the list
