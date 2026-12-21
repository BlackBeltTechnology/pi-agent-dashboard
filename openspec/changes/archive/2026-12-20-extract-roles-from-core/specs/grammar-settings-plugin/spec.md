# Spec Delta

## MODIFIED Requirements

### Requirement: The grammar model MAY follow a model role

The grammar model picker SHALL enable the model-selector Role tab. A role pick SHALL persist in the plugin config as a role ref (`@<role>[:<level>]`) alongside the existing direct `llm: { provider, model }` shape, and the plugin `configSchema` SHALL accept both. Each grammar check SHALL resolve a role ref at check time through the server alias service `model.aliases` (capability `model-ref-aliases`), looked up on each check, so a role or preset change takes effect on the next check without re-saving grammar settings. An unresolved role, including one with no alias provider registered, SHALL fail the check with a distinct, user-visible "model role unassigned" outcome, never silently using another model.

#### Scenario: Role pick persists as a role ref
- **WHEN** the user picks `@fast` in the grammar model picker and the host Save Bar commits
- **THEN** the plugin config SHALL store the role ref `@fast` for the grammar model

#### Scenario: Preset change applies on the next check
- **GIVEN** the grammar model is `@fast`
- **WHEN** the active preset reassigns `fast` and a grammar check runs
- **THEN** the check SHALL use the newly assigned model

#### Scenario: Unassigned role fails visibly
- **WHEN** the grammar model is `@fast`, `fast` is unassigned, and a check runs
- **THEN** the check SHALL fail with a "model role unassigned" outcome naming `@fast`

#### Scenario: Direct model config is unchanged
- **WHEN** the persisted grammar model is a direct `llm: { provider, model }`
- **THEN** checks SHALL behave exactly as before this change

#### Scenario: No alias provider fails visibly
- **GIVEN** the roles plugin is disabled, so no alias provider is registered
- **WHEN** the grammar model is `@fast` and a check runs
- **THEN** the check SHALL fail with a "model role unassigned" outcome naming `@fast`
