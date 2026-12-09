## MODIFIED Requirements

### Requirement: Server SHALL terminate every non-terminal subagent when a session ends

On every session end reported by the plugin status-ended notification (`plugin-synthetic-events`), which fires on the same `onEnded` seam as the tool-call heal, the subagents plugin SHALL collect every subagent id whose latest lifecycle frame is `subagent_created` or `subagent_started`. A frame is a lifecycle frame when it is one of `subagent_created`, `subagent_started`, `subagent_completed` or `subagent_failed`. For each such id it SHALL append and broadcast a synthesized `subagent_failed` event with `data: { id, error: "parent session ended", healedBy: "session_ended" }`. A `subagent_started` after a terminal frame SHALL make the subagent open again only when its `details.slotGrantedAt` is later than that of every earlier frame of the subagent (a steered agent's next run); a start with the same or no `slotGrantedAt` (a late duplicate of the finished run) SHALL NOT. Core SHALL NOT perform this scan. This SHALL NOT depend on `agentId` recovery from a `tool_execution_update`.

#### Scenario: subagent that never ticked is still terminated

- **GIVEN** stored events `subagent_created{id:"ag-9"}` and `subagent_started{id:"ag-9"}` with no `tool_execution_update` carrying `agentId` and no terminal subagent event
- **WHEN** the session ends
- **THEN** a `subagent_failed{id:"ag-9", error:"parent session ended"}` SHALL be inserted and broadcast
- **AND** the reducer SHALL show `ag-9` as `failed`

#### Scenario: completed subagent is left alone

- **GIVEN** `subagent_started{id:"ag-1"}` followed by `subagent_completed{id:"ag-1"}`
- **WHEN** the session ends
- **THEN** no synthesized subagent event SHALL be produced for `ag-1`

#### Scenario: steered subagent's next run is terminated

- **GIVEN** `subagent_started{id:"ag-1", slotGrantedAt:100}`, `subagent_completed{id:"ag-1"}`, then `subagent_started{id:"ag-1", slotGrantedAt:300}`
- **WHEN** the session ends
- **THEN** a `subagent_failed{id:"ag-1", error:"parent session ended"}` SHALL be inserted

#### Scenario: late duplicate start does not reopen a finished subagent

- **GIVEN** `subagent_started{id:"ag-1", slotGrantedAt:100}`, `subagent_completed{id:"ag-1"}`, then a late `subagent_started{id:"ag-1", slotGrantedAt:100}`
- **WHEN** the session ends
- **THEN** no synthesized subagent event SHALL be produced for `ag-1`
