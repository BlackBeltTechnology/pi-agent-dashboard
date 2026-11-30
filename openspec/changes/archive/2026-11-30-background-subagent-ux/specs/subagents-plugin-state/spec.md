## RENAMED Requirements

- FROM: `### Requirement: SubagentPopoutClaim consumes the primitive`
- TO: `### Requirement: SubagentDetailClaim consumes the primitive`

## MODIFIED Requirements

### Requirement: SubagentDetailClaim consumes the primitive

The subagents-plugin SHALL ship a `SubagentDetailClaim` component that reads subagent state via `useSessionSubagents(params.sessionId)` (NOT via direct access to shell `SessionState`). The claim SHALL render the `SubagentDetailPage` body, wrapped with the standard slot props from `shell-overlay-route`.

#### Scenario: Claim uses the primitive

- **WHEN** `SubagentDetailClaim` resolves a subagent page URL with `params.sessionId = "sess_1"` and `params.agentId = "a1"`
- **THEN** it SHALL call `useSessionSubagents("sess_1")`
- **AND** it SHALL look up `subagents.get("a1")` from that map
- **AND** it SHALL render `SubagentDetailPage` with the resolved data
