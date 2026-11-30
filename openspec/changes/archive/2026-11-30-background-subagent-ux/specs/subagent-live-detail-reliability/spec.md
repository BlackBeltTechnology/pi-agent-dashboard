## MODIFIED Requirements

### Requirement: Subagent inspector resolves a run by its runner session id

The subagent inspector (the card's inline expand and the `/session/:sessionId/subagent/:agentId` route) SHALL resolve a subagent's live timeline when the `:agentId` slot holds the runner session id, provided the run's frames carried `agentSessionId`. Because the reducer dual-indexes `session.subagents`, a `subagents.get(<runner session id>)` SHALL return the same `SubagentState` as `subagents.get(<agentId>)`, and the "Subagent not found in this session." placeholder SHALL NOT be shown for a runner session id that belongs to a tracked subagent of that parent session.

#### Scenario: Deep-link with a runner session id resolves the timeline

- **GIVEN** a subagent whose frames carried `agentSessionId` and whose reduced state is present under both keys
- **WHEN** the inspector is opened with the runner session id in the `:agentId` slot
- **THEN** the live timeline SHALL render (not the "Subagent not found" placeholder)

#### Scenario: Backfilled completed subagent is resolvable by either id

- **GIVEN** state-replay (on `/resume` or refresh) synthesizes no `subagents:*` frames and rehydrates completed subagents solely via the `tool_execution_end` (`toolName === "Agent"`) backfill
- **WHEN** the backfill's `endDetails` (an `AgentDetails`) carry `agentSessionId`
- **THEN** the backfilled `SubagentState` SHALL be indexed under both the `agentId` and the `agentSessionId` keys
- **AND** a deep link with that runner session id in the `:agentId` slot SHALL resolve the rehydrated timeline after refresh

#### Scenario: Unknown id still shows the placeholder

- **WHEN** the inspector is opened with an id that is neither a tracked `agentId` nor a tracked `agentSessionId` for that parent session
- **THEN** the "Subagent not found in this session." placeholder SHALL be shown (unchanged)
