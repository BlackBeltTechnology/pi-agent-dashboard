## MODIFIED Requirements

### Requirement: The dashboard SHALL register a `list_roles` agent tool

The roles plugin's bridge entry SHALL register a `list_roles` tool via `pi.registerTool` in every pi session where the roles plugin is enabled; the core dashboard extension SHALL NOT register it. The tool is READ-ONLY and returns the role configuration only — NO models slice (model listing is the separate `list_models` tool). It is the discovery surface the role guideline points agents at, so it SHALL report only roles an agent can actually use.

The returned object SHALL contain:

- `roles`: an object mapping role name to its bound model ref, containing ONLY roles that (a) are on the effective role schema (`overlayRoles`: a name in `removedRoles` is excluded even when still assigned), (b) have a non-empty assigned model, and (c) when the session registry is hydrated, whose model (ref without thinking level, as `provider/id`) is in `getRegistry().getAvailable()`.
- `unavailable`: an object mapping role name to `{ ref, reason }` for roles meeting (a) and (b) but failing (c); `reason` SHALL be `"model-not-available"`. Empty object when none.
- `registryReady`: `true` when the registry is hydrated; `false` otherwise, in which case check (c) is skipped (every role meeting (a)+(b) is in `roles`) and a `reason` string is included.
- `presets`: an array of preset names.
- `activePreset`: the active preset name, or `null`.

The tool SHALL read the role slice through the roles plugin's single role-config reader (no independent file reader), and SHALL tolerate a missing/malformed role slice by returning `{ roles: {}, unavailable: {}, presets: [], activePreset: null }` plus `registryReady`.

#### Scenario: list_roles returns bound roles only
- **GIVEN** `providers.json#roles` contains `{ planning: "anthropic/claude-x", coding: "openai/gpt-5", vision: "" }` and both models are available
- **WHEN** an agent invokes `list_roles`
- **THEN** the result `roles` SHALL deep-equal `{ planning: "anthropic/claude-x", coding: "openai/gpt-5" }`
- **AND** `vision` SHALL be absent from `roles` and from `unavailable`
- **AND** the result SHALL NOT contain a `models` key

#### Scenario: Removed role is not listed even if still assigned
- **GIVEN** `roles` contains `vision: "anthropic/claude-x"` and `removedRoles` contains `"vision"`
- **WHEN** an agent invokes `list_roles`
- **THEN** `vision` SHALL be absent from `roles` and from `unavailable`

#### Scenario: Role bound to an unavailable model
- **GIVEN** `roles` contains `fast: "anthropic/claude-x:low"` and `review: "local/missing-model"`, and the registry's available models include `anthropic/claude-x` but not `local/missing-model`
- **WHEN** an agent invokes `list_roles`
- **THEN** `roles` SHALL deep-equal `{ fast: "anthropic/claude-x:low" }`
- **AND** `unavailable.review` SHALL deep-equal `{ ref: "local/missing-model", reason: "model-not-available" }`
- **AND** `registryReady` SHALL be `true`

#### Scenario: Registry not hydrated
- **GIVEN** `getRegistry()` returns a falsy value and `roles` contains `fast: "anthropic/claude-x"`
- **WHEN** an agent invokes `list_roles`
- **THEN** `roles` SHALL contain `fast`, `registryReady` SHALL be `false`, and a `reason` SHALL be present

#### Scenario: list_roles returns presets and activePreset
- **GIVEN** `rolePresets` contains `cheap` and `premium` and `activePreset` is `cheap`
- **WHEN** an agent invokes `list_roles`
- **THEN** `presets` SHALL contain `"cheap"` and `"premium"`
- **AND** `activePreset` SHALL equal `"cheap"`

#### Scenario: list_roles is absent when the roles plugin is disabled
- **GIVEN** the roles plugin is disabled
- **WHEN** a pi session starts
- **THEN** no `list_roles` tool SHALL be registered
- **AND** `list_models` SHALL still be registered

### Requirement: The dashboard SHALL register an `update_roles` agent tool with confirmed, dispatched writes

The roles plugin's bridge entry SHALL register an `update_roles` tool via `pi.registerTool` in every pi session where the roles plugin is enabled; the core dashboard extension SHALL NOT register it. The tool uses a discriminated `action` schema and mutates the global `~/.pi/agent/providers.json` through the shared role-accessor and the existing atomic tmp+rename write path. Every mutating invocation SHALL require an `ask_user` confirmation before writing, because the file is shared by all sessions and processes on the machine.

Actions:

- `set_role { role, ref, preset? }` — bind `ref` to `role`. When `preset` is omitted, write into the active roles map (and mirror into the active preset if one is active, preserving current behavior). When `preset` is given, write into that named preset's roles map. If `role` does not exist, it SHALL be created (implicit add).
- `remove_role { role }` — remove `role` from the role-name schema AND purge its binding from the active roles map and from every preset.
- `create_preset { name }` — capture the current roles map as a new named preset.
- `load_preset { name }` — replace the active roles map with the named preset (wholesale) and set it active.
- `delete_preset { name }` — remove the named preset; clear `activePreset` if it referenced it.

Each invocation SHALL return a result object carrying at least `{ success: boolean }` and, on failure, a human-readable `error`.

#### Scenario: set_role creates a new role on first assignment

- **GIVEN** `roles` has no `review` key
- **WHEN** an agent invokes `update_roles { action: "set_role", role: "review", ref: "anthropic/claude-x" }` and the user confirms
- **THEN** `success` SHALL be `true`
- **AND** `providers.json#roles.review` SHALL equal `"anthropic/claude-x"`
- **AND** `review` SHALL now be part of the role-name schema

#### Scenario: set_role targets a named preset without loading it

- **GIVEN** a preset `premium` exists and is NOT the active preset
- **WHEN** an agent invokes `update_roles { action: "set_role", role: "coding", ref: "openai/gpt-5", preset: "premium" }` and the user confirms
- **THEN** `premium.roles.coding` SHALL equal `"openai/gpt-5"`
- **AND** the active roles map SHALL be unchanged

#### Scenario: Every mutating action requires confirmation

- **WHEN** an agent invokes any `update_roles` action
- **THEN** the tool SHALL request an `ask_user` confirmation before writing
- **AND** if the user declines, `success` SHALL be `false`
- **AND** `providers.json` SHALL NOT be written

#### Scenario: remove_role purges the role from every preset

- **GIVEN** role `vision` is bound in the active map and in presets `cheap` and `premium`
- **WHEN** an agent invokes `update_roles { action: "remove_role", role: "vision" }` and the user confirms
- **THEN** `vision` SHALL be absent from the role-name schema, the active roles map, and both presets
- **AND** the write SHALL be atomic (tmp+rename) preserving unrelated keys

#### Scenario: Writes preserve unrelated top-level keys

- **GIVEN** `providers.json` contains `providers` and `autonomousMode`
- **WHEN** any confirmed `update_roles` write runs
- **THEN** `providers` and `autonomousMode` SHALL be preserved bit-for-bit

#### Scenario: Tool output is unchanged by the move

- **GIVEN** the same `providers.json` and registry
- **WHEN** an agent invokes `list_roles` or a confirmed `update_roles` action before and after the move into the roles plugin
- **THEN** the returned objects and the resulting `providers.json` bytes SHALL be identical

