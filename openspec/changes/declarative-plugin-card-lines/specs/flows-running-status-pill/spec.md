# Spec Delta

## ADDED Requirements

### Requirement: A flow run shows as one line

A session with an active flow SHALL show one fact line with the flow name and its state: "N of M agents" while running, the outcome when finished, or "waiting" with the nearest remaining time when every running step has an open question. A finished run SHALL offer no Abort. No line SHALL render without an active flow.

#### Scenario: Running flow

- **GIVEN** flow `custom:test` runs with 1 of 3 agents complete and no open question
- **WHEN** the session row renders
- **THEN** the line SHALL read "custom:test, 1 of 3 agents"

#### Scenario: Waiting flow

- **GIVEN** the only running step of `ship-feature` has an open question expiring in 58 minutes
- **WHEN** the row renders
- **THEN** the line SHALL say "waiting" and "58m"

#### Scenario: Mixed flow

- **GIVEN** 1 of 4 agents is done, one step waits on a question and another still runs
- **WHEN** the row renders
- **THEN** the line SHALL show "1 of 4 agents" and its follow-up "1 question waiting"

#### Scenario: Finished flow

- **WHEN** a flow ended with success, error or abort
- **THEN** the line SHALL name the outcome and offer no Abort

### Requirement: Flow line actions send the same messages

On the selected row, Abort SHALL send `flow.abort` and then, when the run has a run id, `flow.dismiss-summary` with that id, so the run is never shown again. Ask session SHALL send one `flow.ask-session` per open question not yet sent and SHALL be disabled when all are sent. Neither SHALL send a `flow_control` message.

#### Scenario: Abort

- **WHEN** the user activates Abort on running run `r9`
- **THEN** the plugin SHALL send `flow.abort` and then `flow.dismiss-summary` for `r9`
- **AND** no line SHALL render for run `r9` afterwards

#### Scenario: Ask session

- **GIVEN** one open question `q-7f2` not yet sent
- **WHEN** the user activates Ask session
- **THEN** the plugin SHALL send `flow.ask-session` with that question id

## REMOVED Requirements

### Requirement: Running-flow status pill lives in the FLOWS subcard
**Reason**: The pill needs a box of its own on every card with a flow.
**Migration**: See "A flow run shows as one line" and "Flow line actions send the same messages".
