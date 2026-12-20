## MODIFIED Requirements

### Requirement: Roles UI surfaces via settings-section plugin contribution

The dashboard SHALL surface role-to-model assignment and presets through a `settings-section` plugin contribution claimed by a bundled built-in plugin, with **deferred persistence through the host Settings Save / Discard**. The claim's `tab` field is inert (see `dashboard-plugin-loader`) and SHALL NOT be relied on for placement. Role and preset writes SHALL go to the roles plugin's own server routes, not to core WebSocket verbs.

Roles-UI behaviour — preset tabs, per-tab staged (pending) edits, the `preset` field on writes, "Use this preset" and the `+` (new preset) flow — is specified by `roles-settings-ui`, which this capability defers to; the scenarios below summarise it. In short: picks are staged per tab and never written at pick time; every write from a preset tab carries `preset` (only the "Live roles" tab sends none).

#### Scenario: Picking a model only updates pending state

- **WHEN** the user picks a model on the selected tab whose label differs from that tab's persisted value for the role
- **THEN** the contribution SHALL stage it for that tab and role and SHALL NOT send a role write
- **AND** the row SHALL render the picked value and an "Unsaved" marker

#### Scenario: Picking the persisted value back clears dirty

- **WHEN** the user picks a model whose label equals the selected tab's persisted value for that role
- **THEN** the staged entry SHALL be removed and the row SHALL render without an "Unsaved" marker

#### Scenario: Save dispatches only changed roles

- **WHEN** the user activates the host Save while tabs hold staged roles that differ from the persisted ones
- **THEN** ONE batch write per tab holding changed roles SHALL be sent to the roles plugin, carrying `preset` = its tab for every preset tab including the in-use tab, and no `preset` only from the "Live roles" tab, as `roles-settings-ui` specifies
- **AND** each batch SHALL set every changed role of that tab to the model equal to its staged label, whose provider is the prefix before `/`
- **AND** each batch SHALL be all-or-nothing: a successful batch clears that tab's staged entries; a failed batch writes nothing, leaves that tab's staged entries dirty, and no later tab's batch SHALL be sent

#### Scenario: Save when clean dispatches nothing

- **WHEN** no tab holds a staged value that differs from the persisted one
- **THEN** the contribution SHALL report itself clean to the host and SHALL NOT send any write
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
- **AND** no staged edit SHALL be dropped and no preset load SHALL be sent until the host Save or Discard makes every tab clean
- **AND** merely selecting a tab SHALL NOT prompt or send a preset load

#### Scenario: Preset Save while dirty saves edits first

- **GIVEN** the viewed tab, or any other tab, holds staged edits
- **WHEN** the Roles section renders
- **THEN** the `+` ("New preset") button SHALL be disabled with the tooltip "Save or discard first", as `roles-settings-ui` specifies
- **AND** no staged edit SHALL be flushed implicitly: no role write or preset save SHALL be sent until the host Save or Discard makes every tab clean
- **AND** once every tab is clean, `+` SHALL send a preset save with the chosen name and `fromPreset` = the viewed tab and select the new preset's tab without activating it

#### Scenario: Preset switch works without a live session

- **GIVEN** no pi session is connected
- **WHEN** the user activates "Use this preset" on a clean tab
- **THEN** the preset SHALL be loaded and a `roles_list` reflecting it SHALL arrive

### Requirement: `ModelSelector` is reachable from plugins via the primitive registry

The same `ModelSelector` component used by the composer's merged model chip SHALL be reachable from any plugin via `useUiPrimitive("ui:model-selector")` without the plugin importing client internals or declaring `@blackbelt-technology/pi-dashboard-web` as a dependency. Plugins consuming the primitive SHALL get identical behavior (provider filter, typeahead, keyboard navigation, pending-state with 10 s timeout) to the composer's usage.

#### Scenario: Builtins-plugin consumes the primitive

- **WHEN** the builtins-plugin's `BuiltInRolesSettings` renders the per-role model picker
- **THEN** it SHALL obtain the picker via `useUiPrimitive("ui:model-selector")`
- **AND** SHALL NOT contain its own inline picker JSX duplicating provider filter / typeahead behavior
- **AND** SHALL NOT add `@blackbelt-technology/pi-dashboard-web` to its `dependencies`

#### Scenario: Selection emits `"provider/modelId"` to the host

- **WHEN** the user picks a model from the picker rendered inside `BuiltInRolesSettings`
- **THEN** the host's `onSelect` callback SHALL be invoked with the full `"<provider>/<id>"` string (matching the composer's semantics)
- **AND** the host SHALL forward that exact string as the model of the role write it sends to the roles plugin

### Requirement: Role values persist in `"provider/modelId"` form

When `BuiltInRolesSettings` writes a role assignment, the model carried by the role write to the roles plugin SHALL be the full `"<provider>/<id>"` string. The roles plugin server SHALL write that value verbatim, so the persisted role entry in `~/.pi/agent/providers.json#roles` SHALL contain the full `"<provider>/<id>"` string.

This makes the persisted role value resolvable unambiguously by pi-flows' `flow-engine/execution.ts` — its existing `modelId.split("/")` path picks the provider-aware `modelRegistry.find(provider, id)` branch when `parts.length >= 2`, so the architect agent (which uses `model: @planning`) SHALL find the correct model in the registry.

#### Scenario: Writing a role yields a slash-form value on disk

- **GIVEN** a user assigns the model labeled `proxy/cc/deepseek-v4-flash` to role `planning` via `BuiltInRolesSettings`
- **WHEN** the roles plugin finishes the write
- **THEN** `~/.pi/agent/providers.json#roles.planning` SHALL equal `"proxy/cc/deepseek-v4-flash"`

#### Scenario: pi-flows resolves the role via the provider-aware path

- **GIVEN** `roles.planning` is `"proxy/cc/deepseek-v4-flash"`
- **WHEN** pi-flows spawns the architect (which declares `model: @planning`)
- **THEN** `resolveModel("@planning", …)` SHALL return `{ modelId: "proxy/cc/deepseek-v4-flash" }`
- **AND** `execution.ts` SHALL call `options.modelRegistry.find("proxy", "cc/deepseek-v4-flash")`
- **AND** the lookup SHALL succeed (assuming the proxy provider is registered and has that model)
- **AND** the architect SHALL spawn against the correct provider's credentials and base URL

### Requirement: Roles UI SHALL let the user add a custom role (atomic name + model)

The `BuiltInRolesSettings` settings-section contribution SHALL provide an **＋ Add custom role** affordance. Activating it SHALL reveal an inline, `@`-prefixed role-name input with live validation via the shared `isValidRoleName(name, existingNames)` helper, where `existingNames` is the set of effective role names currently shown. The confirm control SHALL be disabled while the input is invalid, and an inline hint SHALL indicate why (see the validation requirement).

On a valid name being confirmed, the contribution SHALL open the shared `ui:model-selector` primitive scoped to the new name. Selecting a model SHALL stage the assignment in local `pending` state keyed by the new name (NOT write immediately), exactly as an existing-role pick does. The new role SHALL therefore be created only when the unified Settings Save flushes `pending` as a role write to the roles plugin; a custom role SHALL NOT reach disk from a name alone. Cancelling the input (Escape or the cancel control) before a model is selected SHALL add nothing.

#### Scenario: Adding a custom role stages, then Save persists

- **GIVEN** the Roles section is open and no role named `doubt-verifier-1` exists
- **WHEN** the user clicks **＋ Add custom role**, types `doubt-verifier-1`, confirms, and picks model `anthropic/claude-haiku-4-5`
- **THEN** a pill `@doubt-verifier-1` SHALL render in the Custom group with an unsaved (dirty) marker
- **AND** no role write SHALL be sent yet
- **WHEN** the user triggers the unified Settings Save
- **THEN** exactly one role write SHALL be sent with role `doubt-verifier-1` and model `anthropic/claude-haiku-4-5`

#### Scenario: Cancelling the add flow persists nothing

- **GIVEN** the user clicked **＋ Add custom role** and typed a name
- **WHEN** the user presses Escape before selecting a model
- **THEN** no pill SHALL be added and `pending` SHALL be unchanged

### Requirement: Custom roles SHALL be removable; built-in roles SHALL NOT

Each Custom role pill SHALL expose a **×** remove control; Built-in role pills SHALL NOT. Activating **×** SHALL prompt for confirmation (`window.confirm`); on confirm the contribution SHALL send a role removal for that role to the roles plugin and SHALL drop any `pending` entry for it; on cancel it SHALL do nothing. Removal SHALL take effect immediately (not staged through the Settings Save buffer), consistent with preset deletion.

#### Scenario: Removing a custom role dispatches role_remove

- **GIVEN** a custom role `@doubt-verifier-1` is shown with a **×** control
- **WHEN** the user clicks **×** and confirms
- **THEN** a role removal for `doubt-verifier-1` SHALL be sent to the roles plugin
- **AND** any `pending["doubt-verifier-1"]` entry SHALL be cleared

#### Scenario: Built-in roles expose no removal control

- **GIVEN** the built-in role `@planning` is rendered
- **THEN** its pill SHALL NOT expose a **×** remove control

### Requirement: The model-selector primitive SHALL offer an opt-in Role tab

`ui:model-selector` SHALL accept an opt-in `allowRoles` prop. When `allowRoles` is set AND an alias provider is registered in the browser alias registry (the roles plugin registers the `@` provider), the picker SHALL present a "Models" | "Roles" tab switch following the WAI-ARIA tabs pattern: a `role="tablist"` with two `role="tab"` buttons carrying `aria-selected`, `aria-controls` and roving `tabindex`, ArrowLeft/ArrowRight moving selection and focus between them, each controlling a `role="tabpanel"`; each tab SHALL be at least 44 px tall below the `sm` breakpoint and 32 px from `sm` up. The Roles tab SHALL list every alias the registry lists (every effective role, built-in and custom) through the shared role-ref display (see "Role refs render through one shared display"): its current resolution (model and thinking level), or a warning pill "No model assigned" carrying `data-testid="role-unassigned"`; the current role SHALL be marked with a check icon and `aria-current="true"`. Selecting a role SHALL invoke `onSelect` with `@<role>`. When `current` is a role ref, the picker SHALL open on the Roles tab and the trigger SHALL show the role and its current resolution through the shared role-ref display. The Roles tab and the trigger SHALL re-render with the registry's current aliases whenever the registry reports a change, open or closed, without a remount or reopen. When `allowRoles` is absent, or no alias provider is registered, the picker SHALL render and behave exactly as the plain model picker.

#### Scenario: Role tab hidden without opt-in
- **WHEN** a caller renders the primitive without `allowRoles`
- **THEN** no Role tab SHALL be rendered

#### Scenario: Role tab hidden without roles plugin
- **WHEN** a caller sets `allowRoles` but no alias provider is registered (the roles plugin is not enabled)
- **THEN** no Role tab SHALL be rendered and the picker SHALL behave as the plain model picker

#### Scenario: Selecting a role emits a role ref
- **WHEN** the user picks role `fast` on the Role tab
- **THEN** `onSelect` SHALL be called with `@fast`

#### Scenario: Custom roles are listed
- **GIVEN** a custom role `doubt-verifier` exists
- **WHEN** the Role tab opens
- **THEN** `doubt-verifier` SHALL be listed alongside the built-in roles

#### Scenario: Trigger shows resolution of a bound role
- **GIVEN** `current` is `@fast` and `fast` resolves to `anthropic/claude-haiku-4-5`
- **THEN** the trigger SHALL show `@fast` together with `anthropic/claude-haiku-4-5`

#### Scenario: Trigger follows a role change without reopening
- **GIVEN** `current` is `@planning`, the trigger shows `anthropic/claude-sonnet-5-5`, and the picker is closed
- **WHEN** a preset switch makes `planning` resolve to `proxy/cc/claude-sonnet-5-5`
- **THEN** the trigger SHALL show `@planning` with `cc/claude-sonnet-5-5` without being opened or remounted

#### Scenario: Unassigned role is selectable but flagged
- **WHEN** the Role tab lists a role with no assignment
- **THEN** the row SHALL show the warning pill "No model assigned" (`data-testid="role-unassigned"`)

### Requirement: Session model pickers SHALL resolve a role once

The StatusBar / composer model picker and the openspec run-dialog model picker SHALL enable the Role tab. Picking a role there SHALL resolve it once at pick time through the alias registry (the provider answers from current role data, not a list cached before a change) and change the session model to the resolved concrete model, and the thinking level to the resolved level when present AND supported by that model (an unsupported level SHALL be skipped with a notice, leaving the model change in place). The session SHALL NOT follow later changes to that role or preset. After such a pick the trigger SHALL indicate the role it was resolved from, as the translated text "from @<role>" at 12 px in `--text-secondary` after the model (`data-testid="model-via-role"` kept), until the session model changes again. Spawn-choice chips (the worktree spawn dialog chip and the folder spawn menu chip) SHALL NOT be session model pickers under this requirement: they SHALL store an `@role` reference verbatim, and the server SHALL resolve it once at spawn time through its alias expander. Pick notices (unassigned, level skipped, roles unavailable when no alias provider answers) SHALL render as a warning-severity callout with an icon and `role="status"`, keeping `data-testid="role-pick-notice"` / `run-config-role-notice` and `data-kind`.

#### Scenario: Pick a role in the status bar
- **GIVEN** `coding` resolves to `anthropic/claude-sonnet-4-5:high`
- **WHEN** the user picks `@coding` in the status-bar picker
- **THEN** the session model SHALL change to `anthropic/claude-sonnet-4-5` and the session thinking level SHALL change to `high`
- **AND** the trigger SHALL indicate "from @coding"

#### Scenario: Later preset change does not move the session
- **WHEN** after that pick the active preset reassigns `coding` to another model
- **THEN** the running session's model SHALL remain `anthropic/claude-sonnet-4-5`

#### Scenario: Unsupported resolved level is skipped
- **GIVEN** `fast` resolves to a model that does not support level `high` and the ref carries `high`
- **WHEN** the user picks `@fast` in a session picker
- **THEN** the session model SHALL change AND the thinking level SHALL NOT be set to `high` AND a warning callout SHALL say the model was set from the role and the level was left unchanged

#### Scenario: Unassigned role cannot change the session model
- **WHEN** the user picks a role that is unassigned in a session picker
- **THEN** the session model SHALL NOT change and the picker SHALL show that the role is unassigned

#### Scenario: Pick right after a preset switch uses the new assignment
- **GIVEN** a preset switch has just reassigned `coding` to `openai/gpt-5`
- **WHEN** the user picks `@coding` in the status-bar picker
- **THEN** the session model SHALL change to `openai/gpt-5`

#### Scenario: Spawn-choice chip stores the role reference
- **WHEN** the user picks `@coding` in the worktree spawn dialog chip
- **THEN** the chip SHALL hold `@coding` (not its resolved model) and the spawn SHALL carry `model: "@coding"`

### Requirement: Role refs render through one shared display
`@blackbelt-technology/dashboard-plugin-runtime` SHALL export a presentational `RoleRef` component that renders an `@role[:level]` reference as: the role token (`@role`, monospace, bordered, `--text-primary`), the resolved model's id (`--text-primary`, monospace, truncating), and the thinking level as a chip (12 px, `--text-secondary`, with visually hidden "thinking" text). The model SHALL render as `<span class="sr-only">provider/</span>id` inside the same element, with no `aria-label` override, so `textContent` and the accessible name contain `provider/id` while the visible text stays short. When a model value is present it SHALL be shown (for a `dangling` binding that is the last model kept, alongside the status pill from `role-model-bindings`); only when no model value exists SHALL the warning pill "No model assigned" render. `RoleRef` SHALL take its visible strings ("No model assigned", "from", "thinking") through a `labels` prop with English defaults, so each host passes its own translated strings. Every surface that shows a role ref SHALL use `RoleRef`: the `ModelSelector` trigger (so every host that mounts it: composer, OpenSpec run-config, grammar, automation dialog, Blackhole base and chain pickers) and its Roles tab, the role in each roles settings "Used by" row, and the Blackhole chain-slot summary; hosts SHALL NOT render role refs with their own markup. `RoleRef` SHALL take strings in and SHALL NOT fetch. Core hosts SHALL pass it the resolution the browser alias registry currently holds, so every core `RoleRef` shows the current resolution after an alias change.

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

#### Scenario: Core display follows an alias change
- **GIVEN** a core `ModelSelector` trigger shows `@fast` resolving to `anthropic/claude-haiku-4-5`
- **WHEN** `fast` is reassigned to `openai/gpt-5-mini`
- **THEN** the trigger's `RoleRef` SHALL show "gpt-5-mini" without a remount
