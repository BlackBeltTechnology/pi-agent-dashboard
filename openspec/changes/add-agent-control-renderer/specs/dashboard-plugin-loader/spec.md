## MODIFIED Requirements

### Requirement: Tool-renderer claims own tool-row behaviour

A `tool-renderer` claim MAY declare `expandWhileRunning: boolean`, `resultPending` and `expandWhenComplete` (each predicate field is the name of an exported sync predicate). The shell SHALL use these fields, not hard-coded tool names, for auto-expansion and pending-result detection. A row that mounts complete SHALL start expanded when its claim's `expandWhenComplete(toolDetails, session)` returns true. While mounted and not toggled by the user, a row SHALL set `expanded` to `hasImages || predicate` on each transition from running to complete and when a real end replaces a heal (`healedBy` cleared); a claim without the predicate SHALL leave `expanded` unchanged. A throw or non-boolean SHALL count as false and warn once. With no matching claim the shell SHALL fall back to the built-in renderer, then `GenericToolRenderer`.

#### Scenario: Agent rows without the plugin
- **WHEN** the subagents plugin is disabled and an `Agent` tool call is rendered
- **THEN** the row SHALL render with `GenericToolRenderer` and SHALL NOT auto-expand

#### Scenario: Completed row seeded open by its claim
- **GIVEN** a claim whose `expandWhenComplete` returns true for the row's `toolDetails`
- **WHEN** the completed row mounts (or the claim registers after mount)
- **THEN** the row SHALL render expanded
- **AND** a row of the same claim without images whose predicate returns false SHALL render collapsed

#### Scenario: Throwing predicate falls back to collapsed
- **WHEN** `expandWhenComplete` throws for a completed row
- **THEN** the row SHALL render collapsed and one warning SHALL name the plugin id and tool name

#### Scenario: Running row settles to the predicate
- **GIVEN** a row expanded by `expandWhileRunning` and never toggled
- **WHEN** it transitions to complete and `expandWhenComplete` returns false
- **THEN** the row SHALL collapse
- **AND** had the user toggled it while running, it SHALL keep the user's state

#### Scenario: Real end after a settle heal
- **GIVEN** a collapsed, untoggled row healed with `healedBy:"turn_settled"`
- **WHEN** the real end arrives and the predicate returns true for its details
- **THEN** the row SHALL expand

#### Scenario: Claim without the predicate keeps running expansion
- **GIVEN** an `Agent` row expanded by `expandWhileRunning`
- **WHEN** it completes
- **THEN** the row SHALL stay expanded
