## MODIFIED Requirements

### Requirement: pi-agent-dashboard SHALL own `~/.pi/agent/providers.json#roles`, `#rolePresets`, and `#activePreset`

The dashboard extension SHALL be the sole writer of the `roles`, `rolePresets`, and `activePreset` keys in `~/.pi/agent/providers.json`. The dashboard SHALL be a reader of those keys as needed for serving `roles:*` events and for `model:resolve` `@role` lookups.

The on-disk format SHALL NOT change. Existing files written by pi-flows' (now-deleted) `role-manager.ts` SHALL be read without migration.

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

#### Scenario: Writes use atomic tmp+rename

- **WHEN** the dashboard writes the file
- **THEN** the implementation SHALL write to a `.tmp-<id>` sibling first, fsync, then `rename` to the final path
- **AND** the file MUST NEVER be observed in a partial state by readers

#### Scenario: Writes preserve unrelated keys

- **GIVEN** the file contains `providers`, `roles`, `autonomousMode`, and a hypothetical future key `foo`
- **WHEN** the dashboard updates `roles` only
- **THEN** the file's `providers`, `autonomousMode`, and `foo` keys SHALL be preserved bit-for-bit
- **AND** only the `roles` (and possibly `rolePresets` / `activePreset`) keys SHALL be rewritten

### Requirement: pi-agent-dashboard SHALL register the `roles:*` event handlers

The dashboard extension SHALL register listeners for five dashboard-owned role events under the `roles:` namespace: `roles:get-all`, `roles:set`, `roles:preset-load`, `roles:preset-save`, `roles:preset-delete`. Behaviour is preserved bit-for-bit from the former `flow:role-*` handlers: re-read the file on every event; loading a preset replaces `roles` wholesale; setting a role while a preset is active updates that preset in-place; mutating events set a `success` boolean. No `flow:`-prefixed alias SHALL be retained.

`roles:set` (and the client `role_set` message that reaches it) SHALL additionally accept an optional `preset` name. The handler SHALL compare `preset` with `activePreset` as read from the file at write time. When `preset` equals `activePreset`, it SHALL write the live `roles` map and that preset's mirror as today. When `preset` names a stored preset that is not `activePreset`, it SHALL write the role into that preset's `roles` map only, leaving the live `roles` map and `activePreset` unchanged; so a preset switch by another client between staging and Save never redirects the edit into a different preset. An unknown preset name SHALL set `success: false` and write nothing. When `preset` is absent (the Live roles tab, legacy callers), today's full behaviour applies: it writes the live `roles` map AND, while a preset is active, updates that preset in place.

`roles:preset-save` (and the client `role_preset_save` message) SHALL additionally accept an optional `fromPreset` name. When `fromPreset` names a stored preset, the new preset SHALL copy that stored preset's `roles` map; without `fromPreset` it SHALL snapshot the live `roles` map as today; an unknown `fromPreset`, or a `fromPreset` save whose `name` already names a stored preset, SHALL set `success: false` and write nothing. Saving SHALL NOT change `activePreset` or the live `roles` map.

The browser gateway and the bridge dispatch SHALL forward `preset` (on `role_set`) and `fromPreset` (on `role_preset_save`) unchanged to these handlers. There is no capability negotiation: a pi session still running the previous bridge ignores `preset` and writes as before, so pi sessions need a reload after upgrade (`npm run reload`).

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
- **WHEN** the first browser saves `role_set` with `role: "vision"`, `modelId: "anthropic/opus"`, `preset: "Anthropic"`
- **THEN** only preset `"Anthropic"` SHALL change
- **AND** the live `roles` map, preset `"Proxy"` and `activePreset` `"Proxy"` SHALL be unchanged

#### Scenario: roles:set with an unknown preset writes nothing

- **WHEN** an emitter calls `pi.events.emit("roles:set", { role: "vision", modelId: "proxy/haiku", preset: "Missing" })`
- **THEN** `data.success` SHALL be `false`
- **AND** the file SHALL be unchanged

#### Scenario: role_set forwards preset end to end

- **WHEN** the browser sends `{ type: "role_set", sessionId, role: "vision", modelId: "proxy/haiku", preset: "Proxy" }`
- **THEN** the bridge SHALL emit `roles:set` with `preset: "Proxy"`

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

- **WHEN** the dashboard extension's `activate(pi)` runs
- **THEN** it SHALL register the five `roles:*` listeners
- **AND** it SHALL NOT register any `flow:role-*` listener (no compatibility alias)
