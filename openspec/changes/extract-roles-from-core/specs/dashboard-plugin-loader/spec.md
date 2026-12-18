# Spec Delta

## MODIFIED Requirements

### Requirement: The Subagents plugin SHALL NOT hard-depend on the Roles plugin

The Subagents plugin manifest SHALL NOT declare `roles` in its `dependsOn` array. The bundled Explore agent's `@fast` model alias SHALL be resolved at spawn time via the core `model:resolve` event, whose alias expansion the Roles plugin bridge entry answers (capability `model-ref-aliases`); when the role is unconfigured, resolution degrades to the Roles plugin's verbatim `model:resolve` error rather than the Subagents plugin failing to load. When the Roles plugin is disabled, `@fast` SHALL fail with the generic no-provider error. An empty or disabled Roles plugin SHALL NOT cascade-disable or block loading of the Subagents plugin.

#### Scenario: Subagents loads with Roles empty

- **GIVEN** the Roles plugin is enabled but no role has an assigned model
- **WHEN** the loader processes the Subagents plugin
- **THEN** Subagents SHALL load (`loaded: true`) and its claims SHALL register
- **AND** the loader SHALL NOT record a `missingDeps` entry for `roles` on the Subagents status

#### Scenario: Subagents loads with Roles disabled

- **GIVEN** the Roles plugin is disabled in config
- **WHEN** the loader processes the Subagents plugin
- **THEN** Subagents SHALL still load (`loaded: true`); disabling Roles SHALL NOT cascade-disable Subagents
- **AND** spawning the bundled Explore agent with `model: "@fast"` SHALL surface the generic no-provider error `No alias provider answered "@fast".` as a spawn-time error

#### Scenario: Unconfigured `@fast` degrades, does not crash

- **GIVEN** Subagents is loaded and the `fast` role has no assigned model
- **WHEN** the bundled Explore agent is spawned with `model: "@fast"`
- **THEN** the `model:resolve` probe SHALL return with `probe.model` unset and `probe.error` equal to the provider's verbatim text `Role "@fast" is not assigned in ~/.pi/agent/providers.json#roles.`, and the harness SHALL surface that error as a spawn-time error
