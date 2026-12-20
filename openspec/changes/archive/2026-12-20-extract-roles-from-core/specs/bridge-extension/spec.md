## MODIFIED Requirements

### Requirement: Role-ref default model resolves at application time

When `config.defaultModel` is a role ref (`@<role>` or `@<role>:<level>`), the bridge SHALL expand it by emitting the `model:expand-alias` sub-event directly (answered by the alias provider; see `model-ref-aliases`), not through the full `model:resolve` handler, and SHALL keep its own `provider/id` parsing, model-registry lookup and pending-retry logic for the returned literal, at the moment it applies the default model — at `session_start` and on the deferred custom-provider retry path — and SHALL apply the resolved `provider/id` under the same brand-new-session gate as a concrete default. The bridge SHALL NOT read the role map itself and SHALL NOT cache the resolution across sessions, so a preset Load or role edit made before a session starts determines that session's model.

When the ref does not resolve to a `provider/id` (unknown role, no model assigned in the effective role map, an assigned value without `provider/`, or no alias provider answered), the bridge SHALL NOT call `pi.setModel()`, SHALL NOT enter the pending-retry path, SHALL leave pi's own model resolution intact, and SHALL log one line naming the ref. When the ref resolves to a model not yet present in the model registry, the bridge SHALL use the existing pending-retry path; the retry SHALL expand the alias again, so the model applied is the role's resolution at the moment it is applied.

Running and resumed sessions SHALL NOT change model when the role map changes.

#### Scenario: Role default resolves to the active preset's model
- **GIVEN** `config.defaultModel` is `@planning` and role `planning` is assigned `anthropic/claude-sonnet-5-5`
- **WHEN** a brand-new startup session passes the default-model gate
- **THEN** the bridge SHALL call `pi.setModel()` with `anthropic/claude-sonnet-5-5`

#### Scenario: Preset load changes the next new session's model
- **GIVEN** `config.defaultModel` is `@planning`
- **WHEN** the user loads a preset assigning `planning` to `proxy/cc/claude-sonnet-5-5` and then starts a brand-new session
- **THEN** the bridge SHALL call `pi.setModel()` with `proxy/cc/claude-sonnet-5-5`

#### Scenario: Running session keeps its model across a preset load
- **GIVEN** a running session started with `@planning` resolved to `anthropic/claude-sonnet-5-5`
- **WHEN** the user loads a preset assigning `planning` to a different model
- **THEN** the running session's model SHALL remain `anthropic/claude-sonnet-5-5`

#### Scenario: Unassigned role falls back to pi's default
- **GIVEN** `config.defaultModel` is `@validate` and `validate` has no model in the effective role map
- **WHEN** a brand-new startup session passes the default-model gate
- **THEN** the bridge SHALL NOT call `pi.setModel()`
- **AND** the bridge SHALL log one line naming `@validate`
- **AND** the session's model SHALL be pi's own resolution

#### Scenario: Resolved model from a late custom provider applies on retry
- **GIVEN** `config.defaultModel` is `@planning` resolving to `local/ocg/longcat-2.5-preview-free`, whose provider is not ready at startup
- **WHEN** the provider's models become available and the role map is unchanged
- **THEN** the bridge SHALL apply `local/ocg/longcat-2.5-preview-free` through the pending-retry path

#### Scenario: Retry re-expands the alias
- **GIVEN** `config.defaultModel` is `@planning` expanding to `local/ocg/longcat-2.5-preview-free`, which is not yet in the model registry, so the bridge entered the pending-retry path
- **WHEN** a preset load maps `planning` to `local/ocg/other-model` and the retry runs once both models are registered
- **THEN** the retry SHALL emit `model:expand-alias` again and the bridge SHALL apply `local/ocg/other-model`

#### Scenario: Role assigned a value without a provider is unresolved
- **GIVEN** `config.defaultModel` is `@coding` and role `coding` is assigned `claude-haiku-5-5` (no `provider/`)
- **WHEN** a brand-new startup session passes the default-model gate
- **THEN** the bridge SHALL NOT call `pi.setModel()` and SHALL log one line naming `@coding`

#### Scenario: No alias provider leaves pi's model intact
- **GIVEN** `config.defaultModel` is `@planning` and no alias provider is registered (roles plugin disabled)
- **WHEN** a brand-new startup session passes the default-model gate
- **THEN** the bridge SHALL NOT call `pi.setModel()` and SHALL NOT enter the pending-retry path
- **AND** the bridge SHALL log one line naming `@planning`
