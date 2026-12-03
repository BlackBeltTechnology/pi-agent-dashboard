# Spec Delta

## MODIFIED Requirements

### Requirement: Core SHALL name no subagent contract identifier

Production sources under `packages/extension/src`, `packages/server/src`, `packages/shared/src`, `packages/client/src` and `packages/dashboard-plugin-runtime/src` SHALL NOT contain a subagent event type, bus channel, message type, state field, config key, wire type name or health field, and SHALL NOT compare a tool name to, or key a tool-name table by, the subagents plugin's tool names (`Agent`, `AgentControl`). Tests, generated files and i18n catalogs are exempt. Role names, settings labels, UI text that happens to say "Agent", and comments are not contract identifiers. Occurrences exempted through the reasoned allowlist are not violations.

#### Scenario: Core names no subagent event type
- **WHEN** core production sources are searched for `subagent_created`, `subagents:`, `SubagentState`, `subagentTickThrottle` or `SUBAGENT_EVENT_MAP`
- **THEN** no match SHALL be found

#### Scenario: Core names no subagents tool or health field
- **WHEN** core production sources are checked for `toolName === "Agent"`-style comparisons, tool-name tables keyed `Agent` or `AgentControl`, and the identifier `deferredSubagentFrames`
- **THEN** no match SHALL be found outside the reasoned allowlist

#### Scenario: Plugin owns the contract
- **WHEN** the subagent wire types and event names are searched for
- **THEN** they SHALL be found in the subagents plugin's package and nowhere in core
