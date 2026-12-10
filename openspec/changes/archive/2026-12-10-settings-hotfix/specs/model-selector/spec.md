## MODIFIED Requirements

### Requirement: Roles UI surfaces via settings-section plugin contribution

The dashboard SHALL surface role-to-model assignment and presets through a `settings-section` plugin contribution claimed by a bundled built-in plugin, with **deferred persistence through the host Settings Save / Discard**. The claim's `tab` field is inert (see `dashboard-plugin-loader`) and SHALL NOT be relied on for placement.

Roles-UI behaviour — preset tabs, per-tab staged (pending) edits, the `preset` field on writes, "Use this preset" and the `+` (new preset) flow — is specified by `roles-settings-ui`, which this capability defers to; the scenarios below summarise it. In short: picks are staged per tab and never dispatched at pick time; every write from a preset tab carries `preset` (only the "Live roles" tab sends none).

#### Scenario: Picking a model only updates pending state

- **WHEN** the user picks a model on the selected tab whose label differs from that tab's persisted value for the role
- **THEN** the contribution SHALL stage it for that tab and role and SHALL NOT dispatch a `role_set`
- **AND** the row SHALL render the picked value and an "Unsaved" marker

#### Scenario: Picking the persisted value back clears dirty

- **WHEN** the user picks a model whose label equals the selected tab's persisted value for that role
- **THEN** the staged entry SHALL be removed and the row SHALL render without an "Unsaved" marker

#### Scenario: Save dispatches only changed roles

- **WHEN** the user activates the host Save while tabs hold staged roles that differ from the persisted ones
- **THEN** one `role_set` per such role SHALL be dispatched, carrying `preset` = its tab for every preset tab including the in-use tab, and no `preset` only from the "Live roles" tab, as `roles-settings-ui` specifies
- **AND** each message SHALL carry `modelId` equal to the staged label and `provider` parsed as the prefix before `/`
- **AND** the staged entries SHALL be cleared at dispatch, as today

#### Scenario: Save when clean dispatches nothing

- **WHEN** no tab holds a staged value that differs from the persisted one
- **THEN** the contribution SHALL report itself clean to the host and SHALL NOT dispatch any messages
- **AND** the host Save SHALL be rendered as disabled

#### Scenario: Reload discards pending and re-reads from server

- **WHEN** the user activates the host Discard
- **THEN** the staged edits of every tab SHALL be dropped immediately
- **AND** the rows SHALL render the persisted values (no "Unsaved" markers) starting on the next render

#### Scenario: Inbound roles_list auto-cleans matching pending entries

- **WHEN** a `roles_list` arrives (via `usePluginConfig` update) where a tab's persisted value for a role equals that tab's staged value
- **THEN** that staged entry SHALL be removed and the row SHALL render without an "Unsaved" marker

#### Scenario: Inbound roles_list preserves conflicting pending entries

- **WHEN** a `roles_list` arrives where a tab's persisted value for a role differs from both its previous value and the staged value
- **THEN** the staged entry SHALL be kept and the "Unsaved" marker SHALL remain visible

#### Scenario: Preset Load while dirty surfaces a confirmation

- **GIVEN** the viewed non-active preset's tab, or any other tab, holds staged edits
- **WHEN** the Roles section renders
- **THEN** "Use this preset" SHALL be disabled with the tooltip "Save or discard first", as `roles-settings-ui` specifies, and no confirmation prompt SHALL be shown
- **AND** no staged edit SHALL be dropped and no `role_preset_load` SHALL be dispatched until the host Save or Discard makes every tab clean
- **AND** merely selecting a tab SHALL NOT prompt or dispatch `role_preset_load`

#### Scenario: Preset Save while dirty saves edits first

- **GIVEN** the viewed tab, or any other tab, holds staged edits
- **WHEN** the Roles section renders
- **THEN** the `+` ("New preset") button SHALL be disabled with the tooltip "Save or discard first", as `roles-settings-ui` specifies
- **AND** no staged edit SHALL be flushed implicitly: no `role_set` or `role_preset_save` SHALL be dispatched until the host Save or Discard makes every tab clean
- **AND** once every tab is clean, `+` SHALL dispatch `role_preset_save` with the chosen name and `fromPreset` = the viewed tab and select the new preset's tab without activating it

### Requirement: Role refs render through one shared display
`@blackbelt-technology/dashboard-plugin-runtime` SHALL export a presentational `RoleRef` component that renders an `@role[:level]` reference as: the role token (`@role`, monospace, bordered, `--text-primary`), the resolved model's id (`--text-primary`, monospace, truncating), and the thinking level as a chip (12 px, `--text-secondary`, with visually hidden "thinking" text). The model SHALL render as `<span class="sr-only">provider/</span>id` inside the same element, with no `aria-label` override, so `textContent` and the accessible name contain `provider/id` while the visible text stays short. When a model value is present it SHALL be shown (for a `dangling` binding that is the last model kept, alongside the status pill from `role-model-bindings`); only when no model value exists SHALL the warning pill "No model assigned" render. `RoleRef` SHALL take its visible strings ("No model assigned", "from", "thinking") through a `labels` prop with English defaults, so each host passes its own translated strings. Every surface that shows a role ref SHALL use `RoleRef`: the `ModelSelector` trigger (so every host that mounts it: composer, OpenSpec run-config, grammar, automation dialog, Blackhole base and chain pickers) and its Roles tab, the role in each roles settings "Used by" row, and the Blackhole chain-slot summary; hosts SHALL NOT render role refs with their own markup. `RoleRef` SHALL take strings in and SHALL NOT fetch.

#### Scenario: Same ref, same display in two hosts
- **WHEN** the Roles tab row for `@fast` and the roles settings "Used by" row for `fast` both show `fast` resolved to `anthropic/claude-haiku-4-5` at level `low`
- **THEN** both render the role token "@fast", the visible model "claude-haiku-4-5", a level chip "low", and text content containing "anthropic/claude-haiku-4-5" (the provider prefix in a `sr-only` span, no `aria-label` on the element)
- **AND** the roles settings row `roles-row-fast` SHALL show the level `low` only inside its model selector, with no separate level chip

#### Scenario: Unresolved role is stated in text
- **WHEN** `RoleRef` renders `@research` with no resolution
- **THEN** it shows "@research" and a warning-severity pill "No model assigned"

#### Scenario: Trigger keeps the full ref readable
- **GIVEN** `current` is `@fast` resolving to `anthropic/claude-haiku-4-5` at `low`
- **THEN** the trigger's visible text is "@fast", "claude-haiku-4-5" and "low", and its text content contains "anthropic/claude-haiku-4-5"
