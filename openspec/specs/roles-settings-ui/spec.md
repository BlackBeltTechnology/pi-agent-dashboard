# roles-settings-ui Specification

## Purpose
Provide a dashboard settings-panel section for editing the global role→model bindings that pi-flows consumes. Users assign models to built-in and custom roles, manage named presets, and defer persistence through the host Settings panel's unified Save/Reload contract.

## Requirements

### Requirement: Settings-section registration
The roles plugin SHALL register its editing UI as a `settings-section` contribution and SHALL declare `placement: { kind: "embed", page: "default-model", title: "Roles" }`, so the host renders it as the Roles section of Models › Default model & roles.

#### Scenario: Plugin claims the settings-section slot
- **WHEN** the dashboard loads plugin manifests
- **THEN** the `roles` plugin manifest declares a claim with `slot: "settings-section"`, `component: "BuiltInRolesSettings"` and `placement: { kind: "embed", page: "default-model", title: "Roles" }`
- **AND** the barrel entry exports `BuiltInRolesSettings` under a name matching the manifest `component` field

#### Scenario: Roles appears as Model roles at the top of Settings
- **WHEN** the roles plugin is installed and enabled and the user opens `/settings/default-model`
- **THEN** the page SHALL show a Roles section with the role editor
- **AND** the rail SHALL list no separate Model roles item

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

### Requirement: Deferred persistence via host Save/Reload
The section SHALL stage role picks locally and flush or discard them only through the host Settings panel's unified Save and Reload actions, never on individual selection. Commit SHALL submit ONE batch write per tab with staged edits to the roles plugin's batch write route and SHALL NOT require a live pi session. Each batch SHALL be applied atomically: when a batch call fails, nothing from that batch SHALL be written, the commit SHALL fail loudly, and every staged edit not yet acknowledged SHALL stay dirty.

#### Scenario: Registering with the host draft source
- **WHEN** the section mounts
- **THEN** it registers a settings draft source identified as `plugin:roles` exposing its dirty state, a commit handler, and a reset handler
- **AND** the host SHALL file that source under the plugin page key `plugins/roles` (whatever page the section declares), so the dirty dot and Save Bar label follow the page's rail entry — `Models › Model roles` while promoted

#### Scenario: Committing pending role picks
- **WHEN** the host Save is invoked and pending role changes exist
- **THEN** the section submits ONE batch write per tab with pending changes to the roles plugin's batch write route, carrying every dirty role of that tab (role, provider and model id) in its `set` map, plus `preset` = its tab for edits from a preset tab (none from the "Live roles" tab)
- **AND** it SHALL NOT make one call per dirty role
- **AND** a tab's local pending state is cleared once its batch succeeds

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
- **WHEN** commit runs and no non-ended pi session exists
- **THEN** commit SHALL still submit each tab's batch to the roles plugin's batch write route and succeed
- **AND** no "no live pi session" error SHALL be raised

#### Scenario: Failed route call keeps staged edits
- **WHEN** commit runs and a batch write call returns a non-2xx status or the roles plugin server is unreachable
- **THEN** commit SHALL throw an error naming the failure (the route and status or the network error)
- **AND** no change from the failed batch SHALL be written to `providers.json`
- **AND** every staged pending pick not yet acknowledged SHALL be kept, still marked dirty, so no edit is silently lost

### Requirement: Custom role management
The section SHALL let the user add named custom roles (validated) and remove them, with removal applied immediately and confirmed. Preset tabs SHALL NOT change either path: on any tab, including a non-active preset tab, removing a custom role SHALL submit the removal to the roles plugin's role-removal route, which purges the role from the schema and every preset as now (see `dashboard-roles-ownership`); adding a custom role SHALL follow today's path, its model pick being a staged edit of the viewed tab committed by the host Save like any other edit on that tab. Removal SHALL NOT require a live pi session; a failed route call SHALL surface an error and keep the role.

#### Scenario: Adding a custom role
- **WHEN** the user activates "+ Add custom role", types a name, and confirms
- **THEN** the name is validated with the shared role-name validation against the union of built-in, persisted, and pending role names
- **AND** on a valid name the model-selector opens scoped to the new role name
- **AND** on an invalid name a validation-reason hint is shown and confirmation is blocked

#### Scenario: Removing a custom role
- **WHEN** the user clicks the × on a custom role row and confirms the prompt
- **THEN** the removal of that role is submitted to the roles plugin's role-removal route and any staged pending pick for it is dropped
- **AND** built-in role rows expose no remove control

#### Scenario: Removing a custom role on a non-active preset tab
- **GIVEN** `activePreset` is `Anthropic`, the "Proxy" tab is selected and presets `Anthropic` and `Proxy` both bind custom role `decision`
- **WHEN** the user removes `@decision` and confirms
- **THEN** the same role-removal route call as on any other tab SHALL be made, with no `preset` field
- **AND** `decision` SHALL be purged from the schema and from every preset, as today

#### Scenario: Failed role removal is surfaced
- **WHEN** the user confirms removing a custom role and the role-removal route call returns a non-2xx status or the roles plugin server is unreachable
- **THEN** an error naming the failure SHALL be shown
- **AND** the role row SHALL remain, so the failure is not silent

### Requirement: Preset create, load, and delete
The section SHALL let the user create a preset with the `+` button (a copy of the viewed preset), view and edit any preset by selecting its tab, activate a preset only through "Use this preset" (a call to the roles plugin's preset-load route), and delete a preset. Preset actions SHALL NOT require a live pi session; a failed route call SHALL surface an error naming the failure and change nothing locally. The former preset footer pills and "+ Save current as preset" SHALL NOT render; no element SHALL carry `data-testid="roles-preset-load-<name>"` or `data-testid="roles-preset-save-new"`. Tests using those ids SHALL move to `roles-preset-tab-<name>` and `roles-preset-new`.

#### Scenario: Saving current assignments as a preset
- **WHEN** the user activates `roles-preset-new` while tab "Proxy" is selected and no tab has staged edits, enters a new preset name and confirms
- **THEN** the new preset is submitted to the roles plugin's preset-save route with the new name and `fromPreset: "Proxy"` (no `fromPreset` from the "Live roles" tab)
- **AND** a tab for the new preset SHALL appear and be selected, while `activePreset` stays unchanged
- **AND** a name that already names a stored preset SHALL be refused with a visible error and nothing submitted
- **AND** while any tab has staged edits, `roles-preset-new` SHALL be disabled with the tooltip "Save or discard first" and nothing SHALL be flushed or submitted

#### Scenario: Loading a preset
- **WHEN** the user activates "Use this preset" on a non-active preset's tab while no tab has staged edits
- **THEN** the preset name is submitted to the roles plugin's preset-load route
- **AND** while any tab has staged edits, "Use this preset" SHALL be disabled with the tooltip "Save or discard first"; no discard prompt SHALL be shown and no staged edit SHALL be dropped

#### Scenario: Deleting a preset
- **WHEN** the user activates `roles-preset-delete-<name>` on a preset's tab
- **THEN** the preset name is submitted to the roles plugin's preset-delete route

#### Scenario: Active preset indication
- **WHEN** the config `activePreset` matches a preset name
- **THEN** that preset's tab (`roles-preset-tab-<name>`) shows the "In use" dot

#### Scenario: Preset actions work without a live session
- **GIVEN** no non-ended pi session exists
- **WHEN** the user creates, loads or deletes a preset
- **THEN** the matching preset route call SHALL be made and the action SHALL succeed
- **AND** no "no live pi session" error SHALL be raised

#### Scenario: Failed preset route call is surfaced
- **WHEN** a preset-save, preset-load or preset-delete route call returns a non-2xx status or the roles plugin server is unreachable
- **THEN** an error naming the failure SHALL be shown
- **AND** the tabs and `activePreset` shown SHALL stay as they were, so the failure is not silent

### Requirement: Setup and back-compat states
The section SHALL surface a setup prompt when no role is assigned and remain functional against older bridges that omit the built-in role set.

#### Scenario: No roles configured
- **WHEN** no role in the config has an assigned model
- **THEN** a setup banner prompts the user to assign a model to a role

#### Scenario: Older bridge without built-in role names
- **WHEN** the config omits `builtinRoleNames` (empty)
- **THEN** all roles render as a single flat group and no pill shows a remove control

### Requirement: Thinking level paired with the role model

The role model-picker SHALL render a thinking-level control beside the
model-selector primitive, using the shared `ui:thinking-level-selector`
primitive. The control's selectable levels SHALL be derived from the picked
model's `supportedThinkingLevels` as supplied by the plugin config `models`
list; when the picked model advertises no level set, the primitive's fallback
set SHALL be used.

The chosen level SHALL be persisted as a `:<level>` suffix on the role's
existing ref string (`"<provider>/<id>:<level>"`) — the roles section SHALL NOT
introduce a second field or a parallel level map. Choosing the no-override
option SHALL strip the suffix, leaving a bare `"<provider>/<id>"` ref.

A ref that already carries a suffix SHALL display its base model in the model
selector and its level in the thinking control. Changing the model SHALL
preserve the chosen level when the newly picked model supports it, and SHALL
drop the suffix when it does not.

Level picks SHALL follow the same deferred-persistence contract as model picks:
staged in `pending` and flushed only by the host Settings panel's Save action,
never dispatched at selection time.

#### Scenario: Level control renders beside the model picker

- **WHEN** the user opens the model-picker for a role
- **THEN** a thinking-level control SHALL render beside the model selector
- **AND** its selectable levels SHALL be limited to the picked model's `supportedThinkingLevels`

#### Scenario: Level encoded as a ref suffix

- **WHEN** the user picks model `anthropic/claude-sonnet-4-5` and level `high` for `@planning`
- **THEN** the staged value for `@planning` SHALL be `"anthropic/claude-sonnet-4-5:high"`
- **AND** no separate level field SHALL be written

#### Scenario: No-override strips the suffix

- **WHEN** a role's staged ref is `"anthropic/claude-sonnet-4-5:high"` and the user selects the no-override option
- **THEN** the staged value SHALL become `"anthropic/claude-sonnet-4-5"` with no suffix

#### Scenario: Existing suffixed ref splits for display

- **WHEN** a persisted role value is `"anthropic/claude-sonnet-4-5:high"`
- **THEN** the model selector SHALL show `anthropic/claude-sonnet-4-5` as current
- **AND** the thinking control SHALL show `high` as current
- **AND** the pill SHALL NOT be marked dirty by rendering alone

#### Scenario: Level dropped when the new model does not support it

- **WHEN** a role holds `"<provider>/<a>:xhigh"` and the user picks model `<provider>/<b>` whose `supportedThinkingLevels` omits `xhigh`
- **THEN** the staged value SHALL be `"<provider>/<b>"` with no suffix

#### Scenario: Level pick is deferred like a model pick

- **WHEN** the user changes only the thinking level for a role
- **THEN** the pill SHALL show the unsaved (dirty) marker
- **AND** no role-mutation message SHALL be sent to the server until the host Save action runs

### Requirement: The naming model is configurable, and discoverable from the toggle

The model that names sessions SHALL be configurable through the `naming` role in the Roles
panel, and the settings surface carrying the "auto-name sessions" toggle SHALL point the
operator there, so the naming model is discoverable at the point of use.

The `naming` row SHALL be driven by the SAME roles read and write paths as every other role
(the roles plugin's roles list for read, its batch write route for assignment). It SHALL
NOT introduce a separate preference, a separate persisted field, or a separate source of
truth for the naming model.

When `naming` is unassigned, the surface SHALL indicate that the `fast` role is used as the
fallback, so an operator does not read "unassigned" as "auto-naming is off".

Role reads and writes travel over the roles plugin's server routes, not a pi session's
bridge, so the row SHALL stay editable when no pi session is connected. When a write fails,
the row SHALL surface the failure rather than appear editable-but-broken.

A preset load replaces the roles map wholesale and MAY drop a `naming` assignment. The row
SHALL reflect the post-preset assignment, so a naming model silently reverted to the `fast`
fallback is visible rather than hidden.

The `naming` role MAY be absent from the effective role schema entirely when a removal
marker is in effect. The surface SHALL handle that REMOVED state distinctly from the
unassigned state, rather than rendering a slot the Roles panel does not list.

> **Placement note.** An earlier draft required this row rendered INLINE beneath the
> auto-name toggle. That is not achievable: since `plugin-settings-pages`, `claim.tab` is
> inert and every `settings-section` claim renders on `/settings/plugins/<id>`
> (`SettingsPanel.tsx:298-301`), while `usePluginConfig` throws outside a plugin slot
> (`plugin-context.tsx:212-220`). Keeping the shared roles handlers was judged worth more
> than the placement, so the row lives in the Roles panel and the toggle carries a pointer.

#### Scenario: The naming row reflects the roles map

- **GIVEN** `roles.naming` is assigned a model
- **WHEN** the Roles panel renders
- **THEN** the `naming` row SHALL show that assigned model

#### Scenario: Assignment persists via roles

- **WHEN** the user assigns a model in the `naming` row
- **THEN** on Save the assignment SHALL be written through the roles plugin's batch write route with `naming` in the batch's `set` map
- **AND** no new preference field SHALL be written

#### Scenario: The auto-name toggle points to the naming model

- **WHEN** the settings surface carrying the auto-name toggle renders
- **THEN** it SHALL name where the naming model is configured
- **AND** SHALL indicate the `fast` fallback that applies when `naming` is unassigned

#### Scenario: Unassigned naming shows the fallback

- **GIVEN** `roles.naming` has no assigned model
- **WHEN** the Roles panel renders
- **THEN** the `naming` row SHALL render as an assignable slot rather than being absent
- **AND** the `fast` fallback SHALL be indicated on the auto-name settings surface, at the point of use — the Roles grid renders every role uniformly and carries no per-role fallback text

#### Scenario: A removed naming role is presented distinctly

- **GIVEN** a removal marker is in effect for the `naming` role
- **WHEN** the Roles panel renders
- **THEN** the removed state SHALL be presented
- **AND** an assignable `naming` slot SHALL NOT be rendered

#### Scenario: No connected session degrades the row

- **GIVEN** no pi session is connected
- **WHEN** the Roles panel renders
- **THEN** the `naming` row SHALL remain an editable control whose assignment is written through the roles plugin's batch write route
- **AND** SHALL NOT present as an editable control that silently fails on write: a failed route call SHALL surface an error naming the failure and keep the staged pick

#### Scenario: A preset load is reflected

- **GIVEN** `roles.naming` is assigned a model
- **WHEN** the operator loads a preset whose roles map has no `naming` entry
- **THEN** the `naming` row SHALL show as unassigned with the `fast` fallback indication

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

Each stored preset SHALL render as a tab (`roles-preset-tab-<name>`) in a "Presets" tablist (roving tabindex) on top of the roles card, followed by a `+` button outside it (`roles-preset-new`, "New preset"). The in-use preset (`activePreset`) SHALL show an "In use" dot and be selected on open. With no preset in use, a first "Live roles" tab SHALL show the live `roles` map, selected. Selecting a tab SHALL show that preset for editing without calling the roles plugin's preset-load route.

#### Scenario: Tabs mark the preset in use

- **GIVEN** presets `Anthropic` and `Proxy`, with `activePreset` `Anthropic`
- **WHEN** the Roles section renders
- **THEN** tabs "Anthropic" and "Proxy" SHALL render, followed by the "New preset" button
- **AND** only "Anthropic" SHALL show the "In use" dot, be selected and show "In use. Changes apply to new sessions."

#### Scenario: Viewing another preset changes nothing live

- **GIVEN** `activePreset` is `Anthropic` and preset `Proxy` assigns `planning` to `proxy/opus-5-5`
- **WHEN** the user selects the "Proxy" tab
- **THEN** `roles-row-planning` SHALL show `proxy/opus-5-5` and the card SHALL show "Not in use. Edits stay in Proxy." with "Use this preset"
- **AND** no preset-load route call SHALL be made and `activePreset` SHALL remain `Anthropic`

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

Role edits SHALL be staged per tab under the host Save; switching tabs SHALL keep each tab's staged edits, and host Discard SHALL drop all of them. On Save each tab's edits SHALL be submitted as one batch to the roles plugin's batch write route; a preset tab's batch SHALL carry `preset: "<tab name>"` (the in-use tab included); the "Live roles" tab's batch SHALL carry no `preset`. An edit on a non-active preset SHALL change that preset only; the live `roles` map and `activePreset` SHALL be unchanged (see `dashboard-roles-ownership`).

#### Scenario: Saving an edit to a non-active preset

- **GIVEN** `activePreset` is `Anthropic` and the "Proxy" tab is selected
- **WHEN** the user assigns `@vision` a new model and activates the host Save
- **THEN** one batch write call with `preset: "Proxy"` and `vision` in its `set` map SHALL be made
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
- **AND** no batch write, preset-save or preset-load route call SHALL be made until the host Save or Reload is activated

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
