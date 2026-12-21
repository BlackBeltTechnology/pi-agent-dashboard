## MODIFIED Requirements

### Requirement: One spawn-choice resolver serves every spawn road

The server SHALL resolve the spawn-time model through one resolver shared by every spawn road: browser WS `spawn_session`, `POST /api/session/spawn`, the plugin `spawnSession` hook (and the MCP tool bound to it), and the bridge `spawn_new_session`. `model` MAY be `provider/id`, `provider/id:<level>`, `@role` or `@role:<level>`. An `@` alias ref SHALL be expanded once, at spawn time, through the server `model.aliases` plugin service (provided by the roles plugin, which resolves `@role` against `~/.pi/agent/providers.json#roles`); core SHALL NOT read the roles file. pi SHALL then receive the expanded concrete `provider/id` as `--model`, without a level suffix. The alias service SHALL be consulted only for `@` refs. When no `model.aliases` provider is registered, an `@` ref SHALL take the existing unresolvable-ref drop path with the generic message `No alias provider answered "@<name>".`. Literal refs SHALL keep each road's existing validation semantics. With the roles plugin enabled, every road SHALL produce the same argv and warnings as before this change.

#### Scenario: Role resolved at spawn time
- **GIVEN** `providers.json#roles` contains `planning: "anthropic/claude-opus-5-5:high"` and the roles plugin is enabled
- **WHEN** a spawn arrives with `model: "@planning"` and no `thinkingLevel`
- **THEN** pi SHALL be spawned with `--model anthropic/claude-opus-5-5` and `--thinking high`

#### Scenario: Spawned session does not follow later role edits
- **GIVEN** a session was spawned from `@planning` while it resolved to model A
- **WHEN** role `planning` is later reassigned to model B
- **THEN** the running session's model SHALL remain A

#### Scenario: Literal ref reads no roles file
- **WHEN** a spawn arrives with `model: "openai/gpt-6"`
- **THEN** the resolver SHALL NOT consult the `model.aliases` service
- **AND** nothing SHALL read `providers.json`

#### Scenario: Alias ref without an alias provider
- **GIVEN** no `model.aliases` provider is registered (roles plugin disabled)
- **WHEN** the browser sends `spawn_session {cwd:"/p", model:"@planning"}`
- **THEN** pi SHALL be spawned without `--model`
- **AND** `spawn_result` SHALL carry a `choiceWarning` of `No alias provider answered "@planning".`

### Requirement: Role thinking level follows one precedence

For an `@role` ref the resolver SHALL pick the thinking level by precedence: explicit `thinkingLevel` field > ref `:<level>` suffix > the level in the literal the `model.aliases` service returned (the role-assigned level). The level SHALL never be appended to `--model`. On every road, a choice carrying only a thinking level SHALL be paired with the configured default model when one exists. When the configured default model is a role ref (`@<role>` or `@<role>:<level>`), the pairing SHALL expand it through `model.aliases` first and pair the expanded `provider/id`, with the choice's explicit thinking level winning. When the pairing's default role ref does not resolve (unknown role, unassigned, assigned a value without `provider/`, or no alias provider registered), the spawn SHALL proceed without `--model`, the failure SHALL be logged, and the pairing SHALL NOT add a warning, a `choiceWarning`, or a REST error, because the request itself carried no model. A request that carries the role ref as its own `model` (for example a spawn surface that promoted the Settings default) SHALL keep the existing unresolvable-role handling of the dropped-choice requirement, with the alias service's error text.

#### Scenario: Explicit thinking level beats the role level
- **GIVEN** role `planning` is assigned `anthropic/claude-opus-5-5:high`
- **WHEN** a spawn arrives with `model: "@planning"` and `thinkingLevel: "low"`
- **THEN** pi SHALL be spawned with `--model anthropic/claude-opus-5-5` and `--thinking low`

#### Scenario: Ref suffix beats the role level
- **GIVEN** role `planning` is assigned `anthropic/claude-opus-5-5:high`
- **WHEN** a spawn arrives with `model: "@planning:medium"`
- **THEN** pi SHALL be spawned with `--model anthropic/claude-opus-5-5` and `--thinking medium`

#### Scenario: Thinking-only choice pairs with the default model
- **GIVEN** Settings `defaultModel` is `anthropic/claude-sonnet-5-5`
- **WHEN** a REST or plugin spawn arrives with only `thinkingLevel: "high"`
- **THEN** pi SHALL be spawned with `--model anthropic/claude-sonnet-5-5 --thinking high`

#### Scenario: Thinking-only choice pairs with a role default
- **GIVEN** Settings `defaultModel` is `@planning` and role `planning` is assigned `anthropic/claude-sonnet-5-5:high`
- **WHEN** a REST or plugin spawn arrives with only `thinkingLevel: "low"`
- **THEN** pi SHALL be spawned with `--model anthropic/claude-sonnet-5-5 --thinking low`

#### Scenario: Thinking-only choice with an unresolved role default
- **GIVEN** Settings `defaultModel` is `@validate` and `validate` has no model in the current role map, or no alias provider is registered
- **WHEN** a REST spawn arrives with only `thinkingLevel: "low"`
- **THEN** the request SHALL succeed
- **AND** pi SHALL be spawned without `--model` and with `--thinking low`

#### Scenario: Promoted role default that does not resolve warns
- **GIVEN** Settings `defaultModel` is `@validate` and `validate` has no model in the current role map
- **WHEN** the user spawns from the folder home without changing the model chip
- **THEN** pi SHALL be spawned without `--model`
- **AND** `spawn_result` SHALL carry a `choiceWarning` naming `validate`, the same text as before this change

#### Scenario: Role default reaches pi with the role level from a spawn surface
- **GIVEN** Settings `defaultModel` is `@planning`, `defaultThinkingLevel` is `""`, and role `planning` is assigned `anthropic/claude-sonnet-5-5:high`
- **WHEN** the user spawns from the folder home without changing the model or thinking chip
- **THEN** pi SHALL be spawned with `--model anthropic/claude-sonnet-5-5` and `--thinking high`
