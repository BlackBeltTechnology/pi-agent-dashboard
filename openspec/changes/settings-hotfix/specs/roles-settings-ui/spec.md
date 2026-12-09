## ADDED Requirements

### Requirement: Role rows share one grid

Built-in and custom role rows SHALL render in one grid with the same columns: name, model selector, remove. The remove column SHALL be reserved (empty, no control) on built-in rows so model selectors align across both groups. The `@<role>` name SHALL never wrap; a name too long for its column SHALL truncate with an ellipsis and show the full `@<role>` as a tooltip. Rows SHALL keep `data-testid="roles-row-<role>"`.

#### Scenario: Long custom role name does not wrap

- **GIVEN** a custom role `propose-review-1` and a narrow content column
- **WHEN** the Roles section renders
- **THEN** `@propose-review-1` SHALL render on one line, truncated with an ellipsis if it does not fit
- **AND** hovering the name SHALL show the tooltip `@propose-review-1`

#### Scenario: Built-in and custom model selectors align

- **WHEN** the Roles section renders built-in role `planning` and custom role `decision`
- **THEN** the model selectors in `roles-row-planning` and `roles-row-decision` SHALL start at the same horizontal position
- **AND** `roles-row-planning` SHALL show no remove control

### Requirement: Role info icon is a HelpTip

The ⓘ next to each role name SHALL be the shared settings HelpTip: keyboard-focusable, labelled with `@<role>`, and opening the role's description (built-in roles) or "Custom role. Flows and agents ask for it as @<role>." (custom roles) on hover, focus or activation.

#### Scenario: Role help opens from the keyboard

- **WHEN** the user tabs to the ⓘ beside `@vision` and presses Enter
- **THEN** a HelpTip SHALL open showing the `@vision` role description

### Requirement: Presets are tabs on top of the roles card

Each stored preset SHALL render as a tab (`roles-preset-tab-<name>`) in a "Presets" tablist (roving tabindex) on top of the roles card, followed by a `+` button outside it (`roles-preset-new`, "New preset"). The in-use preset (`activePreset`) SHALL show an "In use" dot and be selected on open. With no preset in use, a first "Live roles" tab SHALL show the live `roles` map, selected. Selecting a tab SHALL show that preset for editing without dispatching `role_preset_load`.

#### Scenario: Tabs mark the preset in use

- **GIVEN** presets `Anthropic` and `Proxy`, with `activePreset` `Anthropic`
- **WHEN** the Roles section renders
- **THEN** tabs "Anthropic" and "Proxy" SHALL render, followed by the "New preset" button
- **AND** only "Anthropic" SHALL show the "In use" dot, be selected and show "In use. Changes apply to new sessions."

#### Scenario: Viewing another preset changes nothing live

- **GIVEN** `activePreset` is `Anthropic` and preset `Proxy` assigns `planning` to `proxy/opus-5-5`
- **WHEN** the user selects the "Proxy" tab
- **THEN** `roles-row-planning` SHALL show `proxy/opus-5-5` and the card SHALL show "Not in use. Edits stay in Proxy." with "Use this preset"
- **AND** no `role_preset_load` message SHALL be dispatched and `activePreset` SHALL remain `Anthropic`

#### Scenario: No preset in use

- **GIVEN** `activePreset` is null
- **WHEN** the Roles section renders
- **THEN** the "Live roles" tab SHALL be first and selected, and no tab SHALL show the "In use" dot

### Requirement: Preset tab status line

The card's top line SHALL read "In use. Changes apply to new sessions." on the in-use tab, and "Not in use. Edits stay in <name>." with a "Use this preset" button on any other preset tab; "Use this preset" is the only control that activates a preset. It SHALL be disabled while any tab has unsaved staged edits ("Save or discard first").

#### Scenario: Non-active tab status

- **WHEN** the user selects the "Proxy" tab while `Anthropic` is in use
- **THEN** the card SHALL show "Not in use. Edits stay in Proxy." and a "Use this preset" button

### Requirement: Edits on a preset tab are written to that preset

Role edits SHALL be staged per tab under the host Save; switching tabs SHALL keep each tab's staged edits, and host Discard SHALL drop all of them. On Save each edit from a preset tab SHALL be sent as `role_set` carrying `preset: "<tab name>"` (the in-use tab included); edits from the "Live roles" tab SHALL carry no `preset`. An edit on a non-active preset SHALL change that preset only; the live `roles` map and `activePreset` SHALL be unchanged (see `dashboard-roles-ownership`).

#### Scenario: Saving an edit to a non-active preset

- **GIVEN** `activePreset` is `Anthropic` and the "Proxy" tab is selected
- **WHEN** the user assigns `@vision` a new model and activates the host Save
- **THEN** a `role_set` message with `role: "vision"` and `preset: "Proxy"` SHALL be dispatched
- **AND** the live `roles.vision`, preset `Anthropic` and `activePreset` SHALL be unchanged

#### Scenario: Switching tabs keeps staged edits

- **GIVEN** the user staged `@vision` on "Proxy", then selected "Anthropic"
- **WHEN** the user selects "Proxy" again
- **THEN** `roles-row-vision` SHALL show the staged model with the "Unsaved" pill

### Requirement: Preset actions wait while any tab has unsaved edits

While any tab (the viewed tab or any other, the "Live roles" tab included) has unsaved staged edits, `roles-preset-new`, "Use this preset" and preset delete SHALL be disabled with the tooltip "Save or discard first"; none SHALL flush or drop staged edits implicitly. The host Save and Reload SHALL stay the only way to persist or discard them.

#### Scenario: Preset actions wait for Save or Reload

- **GIVEN** the "Proxy" tab is selected and has a staged `@vision` edit
- **WHEN** the Roles section renders
- **THEN** `roles-preset-new` and "Use this preset" SHALL be disabled with the tooltip "Save or discard first"
- **AND** no `role_set`, `role_preset_save` or `role_preset_load` message SHALL be dispatched until the host Save or Reload is activated

#### Scenario: Another tab's edits also block

- **GIVEN** the "Anthropic" tab has a staged `@vision` edit and the user selects the clean "Proxy" tab
- **WHEN** the Roles section renders
- **THEN** `roles-preset-new` and "Use this preset" SHALL be disabled with the tooltip "Save or discard first"

### Requirement: Staged edits compare against their own tab's stored map

Each tab's staged edits SHALL be compared against THAT tab's stored map: a non-active preset tab against that preset's stored `roles`, and only the in-use tab (or the "Live roles" tab) against the live `roles` map. This comparison decides both the round-trip-clean rule and the acknowledgement reconcile rule.

#### Scenario: Non-active tab edit equal to its preset is clean

- **GIVEN** `activePreset` is `Anthropic`, preset `Proxy` stores `vision: proxy/gpt-6` and live `roles.vision` is `anthropic/sonnet-5`
- **WHEN** the user picks `proxy/gpt-6` for `@vision` on the "Proxy" tab
- **THEN** `@vision` SHALL NOT be counted as dirty on the "Proxy" tab
- **AND** a later live `roles` update SHALL NOT clear a pending entry on the "Proxy" tab

## MODIFIED Requirements

### Requirement: Deferred persistence via host Save/Reload
The section SHALL stage role picks locally and flush or discard them only through the host Settings panel's unified Save and Reload actions, never on individual selection.

#### Scenario: Registering with the host draft source
- **WHEN** the section mounts
- **THEN** it registers a settings draft source identified as `plugin:roles` exposing its dirty state, a commit handler, and a reset handler
- **AND** the host SHALL file that source under the plugin page key `plugins/roles` (whatever page the section declares), so the dirty dot and Save Bar label follow the page's rail entry — `Models › Model roles` while promoted

#### Scenario: Committing pending role picks
- **WHEN** the host Save is invoked and pending role changes exist
- **THEN** the section dispatches one `role_set` message per dirty role, each carrying the target role, provider, and model id, plus `preset` = its tab for edits from a preset tab (none from the "Live roles" tab)
- **AND** the local pending state is cleared

#### Scenario: Round-trip-clean pick
- **WHEN** a pending pick on a tab equals that tab's stored value for that role (the stored preset map for a non-active preset tab; the live `roles` map only for the in-use or "Live roles" tab)
- **THEN** the role is not counted as dirty and its pending entry is removed

#### Scenario: Reconciling server acknowledgements and external edits
- **WHEN** a fresh `roles` map or preset map arrives whose value for a role equals a pending entry on the tab that map belongs to (a preset's stored map for its non-active tab; the live `roles` map only for the in-use or "Live roles" tab)
- **THEN** that pending entry is auto-cleared while conflicting pending entries are preserved
- **AND** a live `roles` change SHALL NOT clear a pending entry on a non-active preset tab

#### Scenario: Discarding pending changes
- **WHEN** the host Reload/reset is invoked
- **THEN** all pending role picks are discarded and pills revert to the persisted server state

#### Scenario: No live session to persist
- **WHEN** commit runs and no non-ended pi session exists to route messages through
- **THEN** commit throws a "no live pi session" error and no `role_set` is dispatched

### Requirement: Global role→model assignment
The section SHALL list every role from the plugin config and let the user assign a model to each role via the shared model-selector primitive.

#### Scenario: Roles rendered from plugin config
- **WHEN** the plugin config supplies a `roles` map, `models` list, and `builtinRoleNames`
- **THEN** each role renders as a row (`data-testid="roles-row-<role>"`) showing `@<role>` and a model selector holding its currently effective model and thinking level
- **AND** roles present in `builtinRoleNames` render under a "Built-in" group and all other roles render under a "Custom" group
- **AND** when `builtinRoleNames` is empty every role renders in one flat grid

#### Scenario: Assigning a model to a role
- **WHEN** the user opens a role row's model selector and selects a model
- **THEN** the picker emits the full `"<provider>/<id>"` label and the row displays that value with an unsaved (dirty) marker
- **AND** no role-mutation message is sent to the server at selection time

#### Scenario: Unassigned role affordance
- **WHEN** a role has no assigned model
- **THEN** the row shows the role token and a warning-severity pill "No model assigned" instead of a model label, and activating it opens the model picker for that role

#### Scenario: Legacy bare-id value display
- **WHEN** a persisted role value has no `/` separator and a matching model id exists in the `models` list
- **THEN** the row displays the resolved `"<provider>/<id>"` label without mutating the stored value

#### Scenario: No level chip and no Own model pill
- **WHEN** a role is assigned `anthropic/claude-haiku-5-5:low`
- **THEN** its row SHALL show the level `low` only inside the model selector
- **AND** the row SHALL show no separate `:low` level chip and no "Own model" pill

### Requirement: Custom role management
The section SHALL let the user add named custom roles (validated) and remove them, with removal applied immediately and confirmed. Preset tabs SHALL NOT change either path: on any tab, including a non-active preset tab, removing a custom role SHALL dispatch today's `role_remove`, which purges the role from the schema and every preset as now (see `dashboard-roles-ownership`); adding a custom role SHALL follow today's path, its model pick being a staged edit of the viewed tab committed by the host Save like any other edit on that tab.

#### Scenario: Adding a custom role
- **WHEN** the user activates "+ Add custom role", types a name, and confirms
- **THEN** the name is validated with the shared role-name validation against the union of built-in, persisted, and pending role names
- **AND** on a valid name the model-selector opens scoped to the new role name
- **AND** on an invalid name a validation-reason hint is shown and confirmation is blocked

#### Scenario: Removing a custom role
- **WHEN** the user clicks the × on a custom role row and confirms the prompt
- **THEN** a `role_remove` message is dispatched for that role and any staged pending pick for it is dropped
- **AND** built-in role rows expose no remove control

#### Scenario: Removing a custom role on a non-active preset tab
- **GIVEN** `activePreset` is `Anthropic`, the "Proxy" tab is selected and presets `Anthropic` and `Proxy` both bind custom role `decision`
- **WHEN** the user removes `@decision` and confirms
- **THEN** the same `role_remove` message as today SHALL be dispatched, with no `preset` field
- **AND** `decision` SHALL be purged from the schema and from every preset, as today

### Requirement: Preset create, load, and delete
The section SHALL let the user create a preset with the `+` button (a copy of the viewed preset), view and edit any preset by selecting its tab, activate a preset only through "Use this preset" (the existing `role_preset_load`), and delete a preset. The former preset footer pills and "+ Save current as preset" SHALL NOT render; no element SHALL carry `data-testid="roles-preset-load-<name>"` or `data-testid="roles-preset-save-new"`. Tests using those ids SHALL move to `roles-preset-tab-<name>` and `roles-preset-new`.

#### Scenario: Saving current assignments as a preset
- **WHEN** the user activates `roles-preset-new` while tab "Proxy" is selected and no tab has staged edits, enters a new preset name and confirms
- **THEN** a `role_preset_save` message is dispatched with the new name and `fromPreset: "Proxy"` (no `fromPreset` from the "Live roles" tab)
- **AND** a tab for the new preset SHALL appear and be selected, while `activePreset` stays unchanged
- **AND** a name that already names a stored preset SHALL be refused with a visible error and nothing dispatched
- **AND** while any tab has staged edits, `roles-preset-new` SHALL be disabled with the tooltip "Save or discard first" and nothing SHALL be flushed or dispatched

#### Scenario: Loading a preset
- **WHEN** the user activates "Use this preset" on a non-active preset's tab while no tab has staged edits
- **THEN** a `role_preset_load` message is dispatched with the preset name
- **AND** while any tab has staged edits, "Use this preset" SHALL be disabled with the tooltip "Save or discard first"; no discard prompt SHALL be shown and no staged edit SHALL be dropped

#### Scenario: Deleting a preset
- **WHEN** the user activates `roles-preset-delete-<name>` on a preset's tab
- **THEN** a `role_preset_delete` message is dispatched with the preset name

#### Scenario: Active preset indication
- **WHEN** the config `activePreset` matches a preset name
- **THEN** that preset's tab (`roles-preset-tab-<name>`) shows the "In use" dot

### Requirement: Roles settings conform to the UI contract
Each role row SHALL render its role name and a model selector that shows the resolved model and its thinking level; the row SHALL NOT render a separate level chip or an "Own model" pill. The selected row SHALL be painted by the `--tint-blue-*` family and an unsaved row SHALL show a warning-severity "Unsaved" pill (text, not a colour-only dot; `data-testid="roles-row-<role>-dirty"` kept). The setup prompt (`roles-settings-setup-banner`; the warning callout is the banner `dashboard-roles-ownership` requires, keeping its copy "No roles have been set up — set up now…" pinned by `dashboard-roles-ownership`) and the level-drop notice (`roles-level-drop-notice`) SHALL be warning-severity callouts with an icon and no emoji; the level-drop text SHALL read "Thinking level <level> isn't supported by <model>, so the level was dropped.". The unsaved "dirty marker" required elsewhere SHALL be rendered as the "Unsaved" pill. In each "Used by" row the role SHALL render through the shared role-ref display while each entry keeps its "<owner> · <label>" text. Group headings ("Built-in", "Custom", "Used by") SHALL use the section-heading recipe (12 px semibold `--text-secondary`), and the subheading SHALL be 12 px help text. The section SHALL contain no Tailwind palette class, no hex or `rgba(` literal (including `var(--accent-warning, #…)` fallbacks — `--accent-warning` is not a defined token), no `--accent-*` text, and no `--text-muted` information text, and SHALL pass the contrast, size and focus probes in `{base,dark}`, `{base,light}` and `{nord,dark}` with rows (assigned, unsaved, unassigned), the preset tabs, the setup prompt, and the role editor with a dropped level.

#### Scenario: Unsaved role is stated in text
- **WHEN** a role's model is changed and not yet saved
- **THEN** its row shows the text "Unsaved" in a warning-severity pill

#### Scenario: Unassigned pill uses the shared wording
- **WHEN** a role has no model
- **THEN** its row shows "No model assigned"

#### Scenario: No undefined token fallback paints
- **WHEN** the setup prompt and an unsaved row render
- **THEN** neither element's class list references `--accent-warning`, and their colours equal the active theme's `--severity-warning-*` values
