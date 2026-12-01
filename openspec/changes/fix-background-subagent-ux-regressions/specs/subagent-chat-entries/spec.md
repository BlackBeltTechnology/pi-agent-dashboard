# Spec Delta

## MODIFIED Requirements

### Requirement: subagents:run renders as one row

The subagents plugin SHALL claim the `custom-entry-renderer` slot for `subagents:run`. Each entry SHALL render as a single background agent row for its agent and outcome (`completed` tick with the result line, `stopped` stop mark, `failed` red mark with the error line), without a header. A body that does not parse, or an entry without a status and without a result, SHALL render as plain preformatted text.

#### Scenario: Stopped run
- **WHEN** a `subagents:run` entry with `status: "stopped"` renders
- **THEN** it SHALL show one row with the stop mark and "stopped"

#### Scenario: Run with a full transcript renders as a row
- **GIVEN** a `subagents:run` entry `{ id, agentId, run, status: "completed", result: "DONE", details }` whose `details` holds the run's whole transcript (thousands of lines)
- **WHEN** the entry renders, live or after reload
- **THEN** it SHALL show one row with the tick and the line "DONE"
- **AND** no raw JSON SHALL be shown
