# Spec Delta

## MODIFIED Requirements

### Requirement: The context manager subscribes to no settlement event
The context manager SHALL depend on no settlement event (`turn_end`, `agent_end`, `agent_before_settle`, `agent_settled`) for its tools, its pinned section or lesson delivery, so these work unchanged in `pi-dashboard-subagents` (≥0.5.0) children, whose loaders strip those handlers. Boundary compaction and automatic lesson drafting use settlement events and therefore SHALL NOT run in such children; compactions pi starts there are still served through `session_before_compact`. Its subscribed hook set SHALL be one exported constant, checked by a test that needs no producer package.

#### Scenario: Hook set is fixed
- **WHEN** the factory loads with the flag on and every `pi.on` call is recorded, without `pi-dashboard-subagents` installed
- **THEN** the recorded hooks equal the exported constant

#### Scenario: Subagent child without settlement hooks
- **WHEN** an active session runs a `pi-dashboard-subagents` child that loads the context manager and kb-extension
- **THEN** the child's context manager registers, sets its `context` section and serves `context_search`, and the child ends without an error
- **AND** a matching lesson card is delivered in the child and no review call is made
