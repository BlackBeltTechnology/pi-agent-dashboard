# dashboard-roles-ownership Specification

## Purpose

Establishes pi-agent-dashboard as the sole owner of `~/.pi/agent/providers.json#roles`, `#rolePresets`, and `#activePreset`. Hosts the relocated `flow:role-*` event handlers (previously in pi-flows' `role-manager.ts`), preserves bit-for-bit behaviour, and exposes a single role-reader function consumed by `model:resolve` for `@role` lookups. The `autonomousMode` key remains owned by pi-flows.

## Requirements

### Requirement: pi-agent-dashboard SHALL own `~/.pi/agent/providers.json#roles`, `#rolePresets`, and `#activePreset`

The roles plugin SHALL be the sole writer of the `roles`, `rolePresets`, and `activePreset` keys in `~/.pi/agent/providers.json`. It SHALL write them only from its bridge entry (the `roles:*` handlers and the `update_roles` tool) and from its server REST routes. The roles plugin SHALL be the reader of those keys for serving `roles:*` events, the role catalogue endpoint, the role feed, and alias expansion of `@role` refs.

Core dashboard packages (`extension`, `server`, `client`, `shared`, `dashboard-plugin-runtime`) SHALL NOT read or write these keys. A core component that needs a role's model SHALL obtain it only through the generic alias seam (capability `model-ref-aliases`).

The on-disk format SHALL NOT change. Existing files written by pi-flows' (now-deleted) `role-manager.ts`, or by the dashboard extension before this change, SHALL be read without migration.

Reads MAY tolerate an unparseable file and return the empty role configuration. Writes SHALL NOT: every role write (server routes through the generic `host.providersFile.update` service, and the bridge store used by the `roles:*` handlers and `update_roles`) SHALL refuse with an error and leave the file unchanged when it cannot be parsed, instead of rewriting it without its other keys. Every role write, from the server routes AND from the bridge store, SHALL write a mode-`0600` tmp file, fsync that file before renaming it atomically onto `providers.json`, and fsync the containing directory after the rename. A parse-failure log line SHALL name the file path and the failure reason and SHALL NEVER include an excerpt of the file content.

#### Scenario: Reads tolerate a missing file

- **GIVEN** `~/.pi/agent/providers.json` does NOT exist
- **WHEN** any role read is attempted
- **THEN** the read SHALL return an empty `{ roles: {}, rolePresets: [], activePreset: null }` object
- **AND** SHALL NOT throw or log a fatal error

#### Scenario: Reads tolerate malformed JSON

- **GIVEN** `~/.pi/agent/providers.json` contains unparseable JSON
- **WHEN** any role read is attempted
- **THEN** the read SHALL catch the parse error
- **AND** SHALL return the empty `{ roles: {}, … }` object
- **AND** SHALL log a clear warning to stderr including the file path
- **AND** the warning SHALL NOT include any excerpt of the file content (no raw parser `err.message` that quotes it)

#### Scenario: Writes use atomic tmp+rename

- **WHEN** the roles plugin writes the file from a server route or from the bridge store
- **THEN** the implementation SHALL write to a `.tmp-<id>` sibling created with mode `0600` first, fsync it, `rename` it to the final path, then fsync the directory
- **AND** the file MUST NEVER be observed in a partial state by readers
- **AND** the final file's mode SHALL be `0600`, whether written from a server route or from the bridge

#### Scenario: Writes preserve unrelated keys

- **GIVEN** the file contains `providers`, `roles`, `autonomousMode`, and a hypothetical future key `foo`
- **WHEN** the roles plugin updates `roles` only
- **THEN** the values of the file's `providers`, `autonomousMode`, and `foo` keys SHALL be preserved (deep-equal before and after the write)
- **AND** only the `roles` (and possibly `rolePresets` / `activePreset`) keys SHALL be rewritten

#### Scenario: Writes refuse a corrupt file

- **GIVEN** `~/.pi/agent/providers.json` contains unparseable JSON
- **WHEN** a role write is attempted from a roles plugin server route, a `roles:*` handler, or the `update_roles` tool
- **THEN** the write SHALL be refused with an error (a route responds with an error status; a handler sets `success: false`; the tool reports failure)
- **AND** the file's bytes SHALL be unchanged
- **AND** the log line SHALL name the path and reason without any excerpt of the file content

#### Scenario: Core holds no role reader or writer

- **WHEN** the core dashboard packages are inspected by the plugin boundary gate
- **THEN** none SHALL read or write the `roles`, `rolePresets`, or `activePreset` keys of `providers.json`

### Requirement: pi-agent-dashboard SHALL NOT read or write `~/.pi/agent/providers.json#autonomousMode`

The `autonomousMode` key in `providers.json` is owned by pi-flows (in its new `extensions/autonomous-mode.ts` module). The dashboard SHALL NOT read this key for any reason and SHALL preserve it during writes.

#### Scenario: Dashboard writes do not touch autonomousMode

- **GIVEN** the file contains `autonomousMode: false`
- **WHEN** the dashboard performs a `flow:role-set` that triggers a write
- **THEN** the post-write file SHALL still contain `autonomousMode: false`

### Requirement: The role-events back-end implementation SHALL live in its own module

The implementation of the `roles:*` handlers SHALL live in a dedicated source file of the roles plugin, `packages/roles-plugin/src/bridge/role-handlers.ts`. The roles plugin's bridge entry SHALL register those handlers exactly once per pi session. The dashboard extension (core) SHALL NOT register any `roles:*` handler.

The roles plugin SHALL remain the sole **writer of the role slice** of `~/.pi/agent/providers.json` — the `roles`, `rolePresets`, `activePreset`, `roleNames`, and `removedRoles` keys — and the sole owner of the `roles:*` handler registrations. This SHALL NOT be read as exclusive ownership of the whole file: other components legitimately write sibling keys, and they SHALL preserve the role slice when they do.

Reading is NOT exclusive within the roles plugin and its declared dependants: they MAY read the role slice for read-only purposes. Core packages SHALL NOT read it.

Every component that reads the role slice SHALL normalize the parsed contents through a single normalizer owned by the roles plugin rather than interpreting the raw file itself. The standalone tools `memory-eval` and `openspec-pipeline`, which run without a dashboard runtime and may not import a plugin package, are the only exceptions: each keeps its own small read-only reader of `providers.json#roles`, with unchanged behaviour. The normalizer SHALL be pure — it SHALL accept already-parsed data and SHALL NOT perform filesystem access, so the plugin's client, server and bridge entries can all import it. It SHALL be total: any input, including a missing, empty, or structurally malformed value, SHALL yield a well-formed role configuration rather than throwing.

Normalization SHALL discard role assignments whose value is not a non-empty string, SHALL trim surviving values, and SHALL discard preset entries that are not objects carrying a string `name` and an object `roles` map. Where two preset entries share a name, normalization SHALL retain the **first** such entry and discard the rest — matching the existing save path, which updates the first index matching a name.

Introducing the shared normalizer changes the reported presets for configurations whose stored preset entries are structurally invalid, because such entries were previously relayed uninspected. This is an intended correction, not a regression: an entry that is not an object with a `roles` map cannot be rendered or loaded by any consumer.

These two corrections — discarding structurally invalid preset entries, and refusing to reintroduce a removed-but-assigned role name — are the only reported-payload changes this capability permits. For every configuration whose preset entries are well-formed and whose removal markers do not collide with an assignment, the reported payload SHALL be unchanged.

The **pure** role-schema helpers — the canonical default role-name set, the read-time overlay, and the effective role-name computation — SHALL likewise live alongside the normalizer in the roles plugin package, so that every role read surface derives its schema from one definition. The generic model-reference/thinking-level split SHALL stay in the core shared package, because it names no role.

The read-time overlay SHALL exclude every role name for which a removal marker is in effect, **including a name that also carries an assignment**. An assignment SHALL NOT reintroduce a removed name. This is a correction: overlaying the effective names and then merging the assigned map wholesale reintroduces such a name, so a configuration holding both a removal marker and an assignment for the same role currently reports it.

#### Scenario: Single activate call

- **WHEN** a pi session loads the roles plugin's bridge entry
- **THEN** the `roles:*` handlers SHALL be registered exactly once
- **AND** the dashboard extension's own `activate(pi)` SHALL register no `roles:*` listener

#### Scenario: Relocating pure helpers preserves the event payload

- **GIVEN** the role-schema helpers and the normalizer have been moved from the core shared package into the roles plugin
- **WHEN** the Roles back-end reports the roles map via `roles:get-all`
- **THEN** the payload SHALL be identical to the payload produced before the move
- **AND** the `roles:*` handlers and every write to `providers.json` SHALL be performed by the roles plugin

#### Scenario: A second reader does not become a second writer

- **GIVEN** another roles plugin component reads the role slice of `providers.json`
- **WHEN** it serves that data
- **THEN** it SHALL normalize through the shared normalizer
- **AND** it SHALL NOT write to `providers.json` unless it is one of the roles plugin's declared write paths

#### Scenario: Standalone tools keep their own reader

- **GIVEN** `memory-eval` or `openspec-pipeline` resolves an `@role` ref from `providers.json#roles`
- **WHEN** it runs with no dashboard server or roles plugin loaded
- **THEN** it SHALL resolve through its own local reader with the same result as before this change
- **AND** it SHALL import nothing from the roles plugin package and SHALL NOT write to `providers.json`

#### Scenario: A removal marker beats an assignment for the same role

- **GIVEN** a removal marker is in effect for a role name
- **AND** the assigned-roles map also contains an assignment for that same name
- **WHEN** any read surface reports the roles map
- **THEN** that role name SHALL NOT appear in the reported roles
- **AND** no write to `~/.pi/agent/providers.json` SHALL occur as a result

#### Scenario: Structurally malformed preset entries are discarded, not fatal

- **GIVEN** `rolePresets` contains a non-object entry, or an entry whose `roles` value is not an object
- **WHEN** any read surface normalizes the configuration
- **THEN** normalization SHALL discard that entry
- **AND** SHALL NOT throw
- **AND** the remaining well-formed presets SHALL be retained

### Requirement: pi-agent-dashboard SHALL define a canonical default role-name set and overlay it at read time

The roles plugin SHALL own a canonical default role-name set `DEFAULT_ROLE_NAMES = ["planning", "coding", "compact", "fast", "vision", "research", "naming"]`, defined in the roles plugin package (not read from pi-flows, and not defined in any core dashboard package).

The `naming` role names the model used for automatic session topic-naming. It is a default NAME only: unassigned, the auto-namer falls back to the `fast` role, because the roles plugin, as the alias provider, supplies `["@naming", "@fast"]` as its default refs for purpose `naming` (nothing is seeded into config). Adding this name SHALL NOT change resolution for any existing install.

The default set SHALL contribute role NAMES only; it SHALL NOT assign any model. A default role with no assigned model is "unconfigured". The roles plugin SHALL overlay the effective role-name schema onto the assigned-roles map at READ time, at every surface that **enumerates the role schema for display** — including the `roles:get-all` response and the HTTP role catalogue endpoint — so that no such surface is ever an empty dead end.

This obligation applies to schema-enumeration surfaces only. Surfaces that **resolve** a single role to a model, and surfaces that deliberately report only roles which have an assigned model, SHALL NOT be required to overlay unassigned names, and their existing behaviour is unchanged by this requirement. Assigned values SHALL win over defaults; non-default assigned roles SHALL be preserved.

The **effective role-name schema** is `(DEFAULT_ROLE_NAMES ∪ roleNames ∪ assigned role keys) − removedRoles`. Every read surface SHALL compute it identically, apply the same overlay, and honour removal markers identically, so no two surfaces disagree about which roles the live configuration contains, or about the value assigned to any of them.

A read surface MAY report **additional** role names beyond the effective schema when its own presentation requires them — for example a surface that also reports stored presets may include role names that appear only inside a preset. Such names SHALL be reported as unassigned in the live configuration, and their presence SHALL NOT be construed as a disagreement between surfaces. No read surface SHALL report a role name for which a removal marker is in effect.

The role-name schema SHALL be USER-EDITABLE. `DEFAULT_ROLE_NAMES` seeds the schema for display but is NOT immutable: a user (or the `update_roles` tool) MAY add a role name (implicitly, by assigning a model to a new name) and MAY remove any role name — including a default. Removal is a purge (see the removal requirement below); once removed, a default name SHALL NOT be re-injected by the read-time overlay for that role while a removal marker is in effect. The roles plugin SHALL NOT auto-write default role names to `providers.json`; a role reaches disk only when a model is assigned.

#### Scenario: Default role names available on a fresh install

- **GIVEN** `~/.pi/agent/providers.json` has no `roles` key (or an empty `roles` map) and no removal markers
- **WHEN** the Roles back-end reports the roles map (via `roles:get-all`)
- **THEN** the reported roles SHALL include every name in `DEFAULT_ROLE_NAMES`, including `naming`
- **AND** each default role with no assignment SHALL report an empty/unset model value
- **AND** `~/.pi/agent/providers.json` SHALL NOT be created or modified by the read

#### Scenario: Assigned roles win over defaults in the overlay

- **GIVEN** `roles` contains `{ fast: "anthropic/haiku", custom: "x/y" }`
- **WHEN** the Roles back-end reports the roles map (via `roles:get-all`)
- **THEN** the reported map SHALL contain `fast: "anthropic/haiku"` and `custom: "x/y"`
- **AND** SHALL also contain the remaining un-removed `DEFAULT_ROLE_NAMES` with empty/unset values

#### Scenario: A user-added role persists and is reported

- **GIVEN** a model has been assigned to a new role name `review`
- **WHEN** the Roles back-end reports the roles map
- **THEN** `review` SHALL appear in the reported map with its assigned model

#### Scenario: An unassigned naming role is inert

- **GIVEN** the roles plugin is enabled and `roles` has no `naming` assignment
- **WHEN** the auto-namer resolves its model
- **THEN** resolution SHALL fall back to the `fast` role
- **AND** no write to `~/.pi/agent/providers.json` SHALL occur as a result

#### Scenario: Every read surface agrees on the effective schema

- **GIVEN** a configuration with assigned roles, at least one user-added role, and at least one removal marker in effect
- **WHEN** the roles are read via `roles:get-all` and via the HTTP role catalogue endpoint
- **THEN** both surfaces SHALL report the same effective role-name schema
- **AND** both SHALL report the same assigned value for every role in it
- **AND** neither SHALL report a role name that has a removal marker in effect

#### Scenario: A preset-only role name is not a cross-surface disagreement

- **GIVEN** a stored preset assigns a role name that the live configuration does not contain, and no removal marker applies to it
- **WHEN** the roles are read via `roles:get-all` and via the HTTP role catalogue endpoint
- **THEN** the effective role-name schema reported by both SHALL be unchanged by that preset-only name
- **AND** the HTTP surface MAY additionally report that name, unassigned in the live configuration

#### Scenario: Core defines no default role names

- **WHEN** the core dashboard packages are inspected by the plugin boundary gate
- **THEN** none SHALL define or import `DEFAULT_ROLE_NAMES` or any built-in role name list

### Requirement: The Roles settings panel SHALL render default roles and a setup prompt instead of an empty state

The Roles settings UI (`RolesSettingsSection.tsx`) SHALL render one row per role in the effective roles map (persisted ∪ defaults). When no role has an assigned model, the panel SHALL remain enabled and loaded ("shadow-disabled"), render each default role row with an unassigned placeholder, and show a single banner reading "No roles have been set up — set up now". The legacy empty-state message referencing pi-flows SHALL be removed.

#### Scenario: Fresh install shows default rows and setup banner

- **GIVEN** no role has an assigned model
- **WHEN** the Roles settings panel renders
- **THEN** it SHALL display a row for every name in `DEFAULT_ROLE_NAMES`, each with an unassigned model placeholder
- **AND** it SHALL display a "No roles have been set up — set up now" banner
- **AND** it SHALL NOT display the legacy "install … pi-flows" empty-state text

#### Scenario: Configured roles hide the setup banner

- **GIVEN** at least one role has an assigned model
- **WHEN** the panel renders
- **THEN** the "set up now" banner SHALL NOT be shown

### Requirement: pi-agent-dashboard SHALL register the `roles:*` event handlers

The roles plugin's bridge entry SHALL register listeners for six role events under the `roles:` namespace: `roles:get-all`, `roles:set`, `roles:remove`, `roles:preset-load`, `roles:preset-save`, `roles:preset-delete`. Behaviour is preserved bit-for-bit from the former `flow:role-*` handlers: re-read the file on every event; loading a preset replaces `roles` wholesale; setting a role while a preset is active updates that preset in-place; mutating events set a `success` boolean. The one exception is the write hardening above: a mutating event against an unparseable file now sets `success: false` and writes nothing, instead of rewriting the file. No `flow:`-prefixed alias SHALL be retained. The dashboard extension (core) SHALL register none of them.

The roles plugin's REST write routes SHALL apply the same write semantics as these handlers, so a write made from the browser and a write made from a pi session leave identical file contents.

`roles:set` (and each `set` entry of the roles plugin's batch write route, which carries one optional `preset` per batch) SHALL additionally accept an optional `preset` name. The handler SHALL compare `preset` with `activePreset` as read from the file at write time. When `preset` equals `activePreset`, it SHALL write the live `roles` map and that preset's mirror as today. When `preset` names a stored preset that is not `activePreset`, it SHALL write the role into that preset's `roles` map only, leaving the live `roles` map and `activePreset` unchanged; so a preset switch by another client between staging and Save never redirects the edit into a different preset. An unknown preset name SHALL set `success: false` and write nothing. When `preset` is absent (the Live roles tab, legacy callers), today's full behaviour applies: it writes the live `roles` map AND, while a preset is active, updates that preset in place.

`roles:preset-save` (and the roles plugin's preset-save route) SHALL additionally accept an optional `fromPreset` name. When `fromPreset` names a stored preset, the new preset SHALL copy that stored preset's `roles` map; without `fromPreset` it SHALL snapshot the live `roles` map as today; an unknown `fromPreset`, or a `fromPreset` save whose `name` already names a stored preset, SHALL set `success: false` and write nothing. Saving SHALL NOT change `activePreset` or the live `roles` map.

Browser role writes SHALL travel over the roles plugin's REST routes and SHALL NOT require a live pi session. The core browser gateway SHALL NOT relay any role write.

#### Scenario: roles:get-all returns roles + presets + activePreset

- **GIVEN** the file contains `roles: { fast: "anthropic/opus" }, rolePresets: [{ name: "default", roles: {} }], activePreset: "default"`
- **WHEN** an emitter calls `pi.events.emit("roles:get-all", data)`
- **THEN** `data.roles` SHALL include `fast: "anthropic/opus"` (with the read-time schema overlay)
- **AND** `data.presets` SHALL contain the `default` preset
- **AND** `data.activePreset` SHALL equal `"default"`

#### Scenario: roles:set persists immediately

- **WHEN** an emitter calls `pi.events.emit("roles:set", { role: "coding", modelId: "anthropic/claude-opus-4" })`
- **THEN** `data.success` SHALL be `true`
- **AND** the on-disk file SHALL contain `roles.coding === "anthropic/claude-opus-4"`

#### Scenario: roles:set targets a non-active preset

- **GIVEN** `activePreset` is `"Anthropic"`, a stored preset `"Proxy"` exists, and `roles.vision` is `"anthropic/haiku"`
- **WHEN** an emitter calls `pi.events.emit("roles:set", { role: "vision", modelId: "proxy/haiku", preset: "Proxy" })`
- **THEN** `data.success` SHALL be `true`
- **AND** the on-disk preset `"Proxy"` SHALL contain `roles.vision === "proxy/haiku"`
- **AND** the on-disk `roles.vision` SHALL remain `"anthropic/haiku"` and `activePreset` SHALL remain `"Anthropic"`

#### Scenario: roles:set naming the active preset writes live roles and its mirror

- **GIVEN** `activePreset` is `"Anthropic"`
- **WHEN** an emitter calls `pi.events.emit("roles:set", { role: "vision", modelId: "anthropic/opus", preset: "Anthropic" })`
- **THEN** `data.success` SHALL be `true`
- **AND** the on-disk `roles.vision` and preset `"Anthropic"`'s `roles.vision` SHALL both equal `"anthropic/opus"`

#### Scenario: Concurrent preset switch does not redirect the edit

- **GIVEN** a browser staged `@vision` on in-use tab `"Anthropic"`, then another client loaded preset `"Proxy"` (now `activePreset`)
- **WHEN** the first browser saves a batch through the roles plugin's batch write route with `preset: "Anthropic"` and `set: { vision: "anthropic/opus" }`
- **THEN** only preset `"Anthropic"` SHALL change
- **AND** the live `roles` map, preset `"Proxy"` and `activePreset` `"Proxy"` SHALL be unchanged

#### Scenario: roles:set with an unknown preset writes nothing

- **WHEN** an emitter calls `pi.events.emit("roles:set", { role: "vision", modelId: "proxy/haiku", preset: "Missing" })`
- **THEN** `data.success` SHALL be `false`
- **AND** the file SHALL be unchanged

#### Scenario: role_set forwards preset end to end

- **GIVEN** no pi session is connected and stored preset `"Proxy"` exists
- **WHEN** the browser submits a role assignment for `vision` = `proxy/haiku` with `preset: "Proxy"` in one batch to the roles plugin's batch write route
- **THEN** the on-disk preset `"Proxy"` SHALL contain `roles.vision === "proxy/haiku"`
- **AND** the live `roles` map SHALL be unchanged

#### Scenario: roles:preset-save copies fromPreset

- **GIVEN** stored preset `"Proxy"` with `roles.vision === "proxy/haiku"` and live `roles.vision === "anthropic/haiku"`, `activePreset` `"Anthropic"`
- **WHEN** an emitter calls `pi.events.emit("roles:preset-save", { name: "Proxy 2", fromPreset: "Proxy" })`
- **THEN** `data.success` SHALL be `true`
- **AND** preset `"Proxy 2"` SHALL contain `roles.vision === "proxy/haiku"`
- **AND** `activePreset` SHALL remain `"Anthropic"`

#### Scenario: roles:preset-save without fromPreset snapshots live roles

- **WHEN** an emitter calls `pi.events.emit("roles:preset-save", { name: "Snap" })`
- **THEN** preset `"Snap"` SHALL equal the live `roles` map

#### Scenario: No flow:-prefixed role event is registered

- **WHEN** the roles plugin's bridge entry loads in a pi session
- **THEN** it SHALL register the six `roles:*` listeners
- **AND** no component SHALL register any `flow:role-*` listener (no compatibility alias)

### Requirement: The `roles:get-all` payload SHALL advertise the built-in role-name set

The `roles:get-all` response, and every `roles_list` frame the roles plugin sends to browser clients, SHALL include a `builtinRoleNames: string[]` field equal to `DEFAULT_ROLE_NAMES`. This lets the human UI classify each role as Built-in or Custom without duplicating the default-name constant in the client. The field SHALL be additive; consumers that do not read it SHALL be unaffected.

The field SHALL survive the full relay to the browser. `roles_list` frames travel over the generic plugin message channel, not over a core message type. Frames built by the roles plugin server — both those relayed from a pi session and those built by its file watcher after any write (including a write made through its REST routes) — SHALL carry `builtinRoleNames`. The roles plugin's client listener SHALL write `builtinRoleNames` into the roles plugin config so the Roles settings panel can render the Built-in/Custom split and the "＋ Add custom role" control. A relay hop that omits the field is a defect, since it collapses the UI to the flat back-compat layout and makes custom roles unreachable.

#### Scenario: builtinRoleNames mirrors DEFAULT_ROLE_NAMES

- **GIVEN** the Roles back-end responds to `roles:get-all`
- **THEN** the response SHALL include `builtinRoleNames` equal to `["planning", "coding", "compact", "fast", "vision", "research", "naming"]`
- **AND** the field SHALL be present regardless of how many roles have assigned models

#### Scenario: builtinRoleNames survives the server→browser relay

- **GIVEN** the roles plugin server sends a `roles_list` frame to browser clients
- **WHEN** a browser client receives it
- **THEN** the frame SHALL include the same `builtinRoleNames` array
- **AND** the roles plugin client listener SHALL write `builtinRoleNames` into the `roles` plugin config
- **AND** the Roles settings panel SHALL render the Built-in/Custom groups and the "＋ Add custom role" control

#### Scenario: A REST write produces a frame carrying builtinRoleNames

- **WHEN** a role is assigned through the roles plugin's REST route
- **THEN** the `roles_list` frame broadcast after the write SHALL include `builtinRoleNames`

### Requirement: A `role_remove` message SHALL purge a custom role from the schema and every preset

The roles plugin SHALL expose a human-initiated role-removal REST route that removes a role via the existing `removeRoleFromSchema` path: the role SHALL be deleted from the role-name schema, the active roles map, and every preset's roles map in a single atomic write, after which a fresh `roles_list` frame SHALL reach connected clients. This is the human-facing counterpart of the `update_roles` tool's `remove_role` action. The route SHALL NOT require a live pi session, and the core server SHALL NOT accept or relay a `role_remove` WebSocket message.

The route SHALL re-validate the target name and SHALL reject a name in `DEFAULT_ROLE_NAMES` (built-in roles are permanent from the UI); a rejected removal SHALL perform no write and report failure. Unrelated top-level keys of `providers.json` SHALL be preserved.

#### Scenario: role_remove purges a custom role everywhere

- **GIVEN** presets `cheap` and `premium` both bind a custom role `doubt-verifier-1`
- **WHEN** the browser calls the role-removal route for `doubt-verifier-1`
- **THEN** `doubt-verifier-1` SHALL be absent from the active roles map, from `cheap`, and from `premium`
- **AND** a `roles_list` frame reflecting the removal SHALL reach connected clients
- **AND** other top-level keys of `providers.json` SHALL be unchanged

#### Scenario: role_remove refuses a built-in role

- **WHEN** the browser calls the role-removal route for `planning` (a built-in)
- **THEN** no write SHALL occur and the route SHALL report failure
- **AND** `planning` SHALL remain in the effective role-name schema

#### Scenario: Removal works with no pi session connected

- **GIVEN** no pi session is connected
- **WHEN** the browser calls the role-removal route for a custom role
- **THEN** the role SHALL be purged as above
