## MODIFIED Requirements

### Requirement: Role refs SHALL resolve through one shared resolver

Every consumer resolving a role ref SHALL resolve it through the model-ref alias seam (`model-ref-aliases`): inside a pi session through the `model:expand-alias` sub-event of `model:resolve`, in the dashboard server through the `model.aliases` service, and in the browser through the alias registry. Consumers in core and in other plugins SHALL NOT read the `roles` map or import role resolution code; an offline tool with no dashboard runtime SHALL keep its own local resolver copy (design D11) and SHALL NOT import the roles plugin. The roles plugin SHALL implement the single resolver behind every one of these paths, reading the `roles` map from `~/.pi/agent/providers.json` at resolve time (a preset load already materializes the preset into `roles`, so the resolver SHALL NOT apply `rolePresets`/`activePreset` itself). Level splitting SHALL use one shared canonical thinking-level list. Resolution SHALL return the concrete `<provider>/<id>` plus a thinking level, where a level written on the ref SHALL override the level carried by the role's own assignment. An unassigned or unknown role SHALL resolve to an explicit "unresolved" outcome carrying a reason, never to an empty or arbitrary model; the reason strings SHALL be the same as before this change. When the roles plugin is not enabled, every role ref SHALL fail with the generic no-provider error of `model-ref-aliases`.

#### Scenario: Ref level overrides role level
- **GIVEN** role `fast` is assigned `anthropic/claude-haiku-4-5:low`
- **WHEN** `@fast:medium` is resolved
- **THEN** the result SHALL be model `anthropic/claude-haiku-4-5` with level `medium`

#### Scenario: Role level used when ref has none
- **GIVEN** role `fast` is assigned `anthropic/claude-haiku-4-5:low`
- **WHEN** `@fast` is resolved
- **THEN** the result SHALL be model `anthropic/claude-haiku-4-5` with level `low`

#### Scenario: Unassigned role is unresolved, not empty
- **WHEN** `@research` is resolved and `research` has no assignment
- **THEN** the outcome SHALL be unresolved with a reason naming the role

#### Scenario: Preset change is visible on the next resolve
- **WHEN** the active preset changes and a role ref is resolved afterwards
- **THEN** the result SHALL reflect the new preset's assignment without restarting the server

#### Scenario: Every path gives the same answer
- **GIVEN** role `fast` is assigned `anthropic/claude-haiku-4-5:low`
- **WHEN** `@fast` is resolved by a pi session's `model:resolve`, by a server spawn with model `@fast`, and by a plugin through the `model.aliases` service
- **THEN** all three SHALL yield model `anthropic/claude-haiku-4-5` with level `low`

#### Scenario: Roles plugin disabled
- **GIVEN** the roles plugin is not enabled
- **WHEN** any consumer resolves `@fast`
- **THEN** the outcome SHALL be unresolved with the generic no-provider error naming `@fast`
- **AND** a direct ref `anthropic/claude-haiku-4-5` SHALL resolve as before
