## MODIFIED Requirements

### Requirement: A plugin projects its custom entry body before display truncation

A plugin's client entry MAY export `customEntryProjectors` (`{ customType, project(content) }`). For a `customType` an enabled plugin projects, the shell SHALL apply `project(raw)` before body extraction and display truncation, identically live and on replay. The shell SHALL name no plugin entry type.

#### Scenario: Large subagents run renders the run card
- **GIVEN** the subagents plugin is enabled and a `subagents:run` entry whose `details` holds a 300-line timeline
- **WHEN** the entry is reduced, live or on replay
- **THEN** the row body SHALL keep `status`, `result`, `id`, `agentId`, `run`, `cwd` and, from `details`, `subagentType`, `description`, `turnCount`, `tokens`, `durationMs` and `modelName`
- **AND** it SHALL drop the timeline and every non-scalar value, and render the run card, not the raw JSON dump

#### Scenario: Non-scalar identity values are omitted
- **WHEN** a `subagents:run` entry's `details.description` is an object and `details.turnCount` is a string
- **THEN** the projected body SHALL omit `description` and `turnCount`

#### Scenario: Throwing projector falls back
- **GIVEN** a projector that throws for its custom type
- **WHEN** several entries of that type are reduced
- **THEN** each row SHALL use the generic body and exactly one warning SHALL be logged for that plugin and type

#### Scenario: Disabled plugin projects nothing
- **GIVEN** the subagents plugin is disabled
- **WHEN** a `subagents:run` entry is reduced
- **THEN** the row SHALL be the generic custom-entry body

#### Scenario: Projector-only plugin re-folds
- **WHEN** the runtime loader registers a plugin exporting only `customEntryProjectors`
- **THEN** its id SHALL be in `reducerIds`
