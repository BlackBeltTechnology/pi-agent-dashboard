# model-ref-aliases Specification

## Purpose
Core extension point that lets plugins give meaning to alias model refs (`@<name>[:level]`) without core knowing what an alias stands for, so the same alias resolves identically in pi sessions, the dashboard server and the browser.

## Requirements

### Requirement: Alias ref grammar
An alias ref SHALL be any model reference whose first character is `@`; every such ref SHALL be offered to the alias provider. A trailing `:<level>` SHALL be split off only when it is a canonical thinking level; any other suffix SHALL stay part of the offered name, so a provider's error text for it is unchanged. Every other model reference SHALL be a literal and SHALL never be offered to an alias provider.

#### Scenario: Alias with a level suffix
- **WHEN** a consumer resolves `@fast:low`
- **THEN** alias providers SHALL be asked to expand `@fast`
- **AND** `low` SHALL be kept as the ref's level

#### Scenario: Non-canonical suffix stays in the name
- **WHEN** a consumer resolves `@fast:weird`
- **THEN** the alias provider SHALL be offered `@fast:weird` (name `fast:weird`) with no level split off
- **AND** the provider's error text for that name SHALL be reported unchanged

#### Scenario: Literal is never expanded
- **WHEN** a consumer resolves `anthropic/claude-opus-4-8:high`
- **THEN** no alias provider SHALL be consulted

### Requirement: Session-side alias expansion
In a pi session, the core `model:resolve` handler SHALL expand an alias ref by emitting a synchronous alias-expansion event carrying the bare alias. A provider SHALL answer synchronously with either a literal `provider/id[:level]` or an error (optionally with diagnostics). Core SHALL then resolve the literal through its one registry, thinking-level and auth pipeline, so `probe.model` is set before the handler's first asynchronous step.

#### Scenario: Provider answers with a literal
- **GIVEN** a provider maps `@fast` to `proxy/cc/claude-sonnet-5-5:high`
- **WHEN** an emitter emits `model:resolve` with ref `@fast` and reads the probe right after the emit
- **THEN** `probe.model` SHALL be the registry model `proxy/cc/claude-sonnet-5-5`
- **AND** `probe.thinkingLevel` SHALL be `high`

#### Scenario: Result is independent of extension load order
- **WHEN** the single alias provider's listener is registered before, or after, the core `model:resolve` listener
- **THEN** resolving the same alias SHALL produce the same probe fields

### Requirement: Ref level beats literal level
When an alias ref carries a level, that level SHALL override any level in the literal the provider returned. Without a ref level, the literal's level SHALL apply; without either, no level SHALL be set by alias expansion.

#### Scenario: Ref level overrides
- **GIVEN** `@fast` expands to `proxy/cc/claude-sonnet-5-5:high`
- **WHEN** `@fast:low` is resolved
- **THEN** the resolved thinking level SHALL be `low`

### Requirement: One alias provider per prefix
The server service and the browser registry SHALL hold at most one alias provider for the `@` prefix. A second plugin's registration SHALL be refused and logged once, naming both plugins; the first SHALL stay in effect.

#### Scenario: Second server registration is refused
- **GIVEN** plugin A provides the alias expander
- **WHEN** plugin B also provides one
- **THEN** plugin A's expander SHALL stay in effect
- **AND** one log line SHALL name both plugins

### Requirement: Bus providers answer only their own prefix
On the session bus, a provider SHALL stay silent for refs whose prefix it does not own. The owner of a prefix SHALL answer every name under it; the roles plugin answers an unknown `@name` with today's verbatim not-assigned error. A provider SHALL leave an expansion another listener already answered untouched; setting either `literal` or `error` counts as answered.

#### Scenario: Unknown name under an owned prefix gets today's error
- **GIVEN** the roles plugin is the `@` provider and no role `nonexistent` exists
- **WHEN** core emits `model:expand-alias` for `@nonexistent`
- **THEN** the answer's `error` SHALL equal today's `Role "@nonexistent" is not assigned …` text verbatim

#### Scenario: Answered expansion is not overwritten on the bus
- **GIVEN** one listener already set a literal for `@fast`
- **WHEN** another listener sees the same expansion
- **THEN** it SHALL leave the literal unchanged

### Requirement: Server provider registration records its owner
On the server a plugin SHALL register its alias provider through a host registration service that records the owning plugin id. The owning plugin MAY re-register (reload), replacing its own provider without a refusal. Consumers, core and plugins alike, SHALL look the provider up on each use and SHALL NOT capture it at their own registration, so plugin load order does not change results.

#### Scenario: Same plugin re-registers
- **GIVEN** plugin A provides the alias expander
- **WHEN** plugin A registers again after a reload
- **THEN** the new registration SHALL replace the old one without a refusal

#### Scenario: Consumer registered before the provider
- **GIVEN** a consumer plugin loaded before the alias provider registered
- **WHEN** the consumer expands `@fast` after the provider registered
- **THEN** it SHALL get the provider's answer, not the no-provider error

### Requirement: Provider answers carry diagnostics
A provider's error answer MAY carry diagnostics: known alias names and their current literals (today's `roles` key). In a session core SHALL merge them into `probe.available`, keeping fields already present (`probe.available = {...probe.available, ...diagnostics}`); on the server they go unchanged to the warning detail, so emitters list available aliases exactly as before.

#### Scenario: Unassigned alias with diagnostics
- **GIVEN** the provider reports `@planning` as unassigned with diagnostics `{ roles: {...} }` listing every alias
- **AND** `probe.available` already holds other fields
- **WHEN** a subagent resolves `@planning`
- **THEN** `probe.error` SHALL be the provider's `error` text
- **AND** `probe.available` SHALL keep its existing fields and carry the provider's `roles` key unchanged

### Requirement: Provider error answers carry two texts
A provider's error answer SHALL carry `error`, the full resolution error that core puts in `probe.error`, and `reason`, the short not-configured reason that consumers such as the auto-namer embed in their stop text. The roles plugin SHALL take both verbatim from today's strings.

#### Scenario: Unassigned role answer
- **GIVEN** the `fast` role has no assigned model
- **WHEN** the roles plugin is asked to expand `@fast`
- **THEN** `error` SHALL be `Role "@fast" is not assigned in ~/.pi/agent/providers.json#roles.`
- **AND** `reason` SHALL be `role 'fast' not configured yet`

### Requirement: Session alias provider presence probe
In a pi session core SHALL detect a registered bus alias provider through a synchronous presence probe, `model:alias-providers`, to which each provider pushes its prefix. Core SHALL use it only to decide the in-core fallback during migration phases P2-P6: the fallback runs only when no provider is present; a present provider that stays silent SHALL NOT trigger it.

#### Scenario: Present provider stays silent
- **GIVEN** the roles plugin bridge pushed `@` on `model:alias-providers`
- **WHEN** an expansion of `@x` gets no answer
- **THEN** core SHALL NOT run the in-core fallback resolver

#### Scenario: No provider present during migration
- **GIVEN** no listener pushed a prefix on `model:alias-providers`
- **WHEN** an alias ref is resolved during phases P2-P6
- **THEN** core SHALL use the in-core fallback resolver

### Requirement: An empty alias name is the provider's to reject
The ref `@` (empty name) SHALL be offered to the provider like any alias ref. When a provider answers with an error, that text SHALL be reported verbatim; only when no provider answers SHALL the generic no-provider error apply.

#### Scenario: Bare @ with the roles plugin enabled
- **WHEN** a subagent resolves `@`
- **THEN** `probe.error` SHALL be the provider's existing empty-name error text

### Requirement: No alias provider yields one generic error
When no provider answers an alias ref, resolution SHALL fail with an error naming the alias ref and no plugin. A session SHALL set `probe.error`; server consumers SHALL take their existing unresolved path (drop and warning). Literal refs SHALL keep resolving.

#### Scenario: Roles plugin disabled
- **GIVEN** no alias provider is registered
- **WHEN** a subagent resolves `@fast`
- **THEN** `probe.error` SHALL name `@fast`
- **AND** `probe.model` SHALL be unset

#### Scenario: Literals unaffected
- **GIVEN** no alias provider is registered
- **WHEN** `anthropic/claude-opus-4-8` is resolved
- **THEN** it SHALL resolve exactly as it does with a provider registered

### Requirement: Server-side alias expansion
The dashboard server SHALL expand alias refs through an expander that a plugin provides under a generic service key. Every server consumer of model refs (spawn choice on every spawn road, the question brief model, the provider completion test) SHALL use it. Expansion SHALL read the provider's current state on each call, with no cross-call cache.

#### Scenario: Spawn with an alias
- **GIVEN** a provider maps `@fast` to `anthropic/claude-haiku-4-5:low`
- **WHEN** a session is spawned over REST with model `@fast`
- **THEN** the spawned pi SHALL receive model `anthropic/claude-haiku-4-5` and thinking `low`

#### Scenario: Provider state change is seen at once
- **WHEN** the provider's mapping for `@fast` changes and a spawn follows
- **THEN** the spawn SHALL use the new mapping without a restart

### Requirement: Browser alias registry
The browser runtime SHALL hold an alias registry that plugins fill. Core surfaces that list, display or pick aliases SHALL read only this registry. The registry SHALL expose the alias list, resolution of an alias to its current literal (or its unresolved reason), and a change subscription. Until a registered provider delivers its first snapshot, its aliases SHALL report `resolving`; alias pickers SHALL hide their alias tab only when no provider registered once client plugins finished loading.

#### Scenario: No provider registered
- **WHEN** no plugin registered an alias provider and client plugins finished loading
- **THEN** the alias list SHALL be empty and alias pickers SHALL hide their alias tab

#### Scenario: Provider registered before its first snapshot
- **GIVEN** the roles plugin registered its provider but its first role snapshot has not arrived
- **WHEN** a picker trigger shows `@planning`
- **THEN** the registry SHALL report `@planning` as `resolving` and the trigger SHALL show its resolving state, not an unresolved notice
- **AND** the alias tab SHALL NOT be hidden

### Requirement: Alias changes refresh every browser consumer
When an alias provider reports a change, every mounted browser consumer of the registry SHALL re-read its aliases and resolutions without a remount, page reload or picker reopen.

#### Scenario: Preset switch updates a closed picker trigger
- **GIVEN** a picker trigger shows `@planning` resolving to model X
- **WHEN** a preset switch maps `@planning` to model Y
- **THEN** the closed trigger SHALL show model Y without being opened

### Requirement: Core names no alias owner
Core SHALL hard-code no alias names, read no alias provider's storage, resolve no alias, name no role WebSocket verb or role route, and import nothing from an alias-providing plugin; identical copy MAY keep the word "role". The boundary gate's role-vocabulary `keep` entries SHALL be exactly four literals: the `/api/roles` and `/api/roles/used-by` tier rows, `unresolved-role`, and the Home status field `roles`; unrelated `keep` rows stay untouched. Core SHALL test green without the roles plugin.

#### Scenario: Core without the roles plugin
- **WHEN** core tests run with the roles plugin not loaded
- **THEN** they SHALL pass, literals SHALL resolve and every alias ref SHALL report the generic no-provider error

#### Scenario: No static core dependency
- **WHEN** the boundary gate scans core packages
- **THEN** it SHALL find no import of, and no dependency on, the roles plugin package

#### Scenario: Gate catches a regression
- **WHEN** a core source file imports a role module or reads `providers.json#roles`
- **THEN** the boundary gate SHALL fail and name the file

#### Scenario: Recorded exceptions are exactly four
- **WHEN** the boundary gate runs its role-vocabulary check over core
- **THEN** its role-vocabulary `keep` entries SHALL be exactly the four recorded literals: the `/api/roles` and `/api/roles/used-by` read-only tier rows, the persisted `PiMirrorSkip` value `unresolved-role`, and the Home status snapshot field `roles`
- **AND** it SHALL fail on any other role literal in core
- **AND** the allowlist's other `keep` rows, unrelated to role vocabulary, SHALL be left untouched

### Requirement: Provider supplies default refs by purpose
The alias provider SHALL supply default refs by purpose, on the session bus through a synchronous alias-defaults probe and on the server through the registration service: `naming`, `brief` and `completion-test`. A consumer SHALL use the optional user override config key when set, else the provider's defaults. With neither, the ref list SHALL be empty. Nothing SHALL be seeded into config.

#### Scenario: Roles plugin defaults
- **GIVEN** the roles plugin is the alias provider and no override is set
- **WHEN** a consumer asks for defaults for `naming`, `brief` and `completion-test`
- **THEN** it SHALL get `["@naming","@fast"]`, `["@fast"]` and `["@fast"]`

#### Scenario: Override wins
- **GIVEN** config sets `namingModelRefs: ["@coding"]`
- **WHEN** the namer picks its ref list
- **THEN** it SHALL use `["@coding"]`

#### Scenario: No provider and no override
- **GIVEN** no alias provider is registered and no override is set
- **WHEN** a consumer asks for defaults for `naming`
- **THEN** the ref list SHALL be empty and config SHALL be unchanged
