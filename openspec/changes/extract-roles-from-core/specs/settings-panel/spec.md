## MODIFIED Requirements

### Requirement: Default model saves mirror into pi's global settings
When a Settings save carries a non-empty dashboard `defaultModel`, the dashboard SHALL derive a concrete
`provider/id`: the value itself, or — for a role ref `@<role>[:<level>]` — the model the server alias
service (`model.aliases`, see `model-ref-aliases`) expands it to at that moment. The dashboard SHALL NOT
read the role map itself. The dashboard SHALL then write pi's global `~/.pi/agent/settings.json`
`defaultProvider` (text before the first `/`) and `defaultModel` (text after it). The thinking level to
mirror SHALL be, for a concrete model, the saved `defaultThinkingLevel`; for a role ref, the saved
`defaultThinkingLevel` when non-empty, else the ref suffix, else the role-assigned level carried by the
expansion (none when no tier exists). While the persisted `defaultModel` is a role ref, a save carrying
either `defaultModel` or `defaultThinkingLevel` SHALL derive both pi keys. When that level is a
non-empty valid thinking level (`off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`), the dashboard
SHALL also write pi's `defaultThinkingLevel`. Clearing either dashboard value SHALL leave the
corresponding pi keys untouched; for a role-ref default an empty `defaultThinkingLevel` is not a clear
when a suffix or role level supplies the level. A concrete value with no `/`, or a role ref that does not resolve, SHALL
skip the model mirror; the save response SHALL report the skip as non-failing and the Settings panel SHALL
show it as a non-blocking notice in the Default Model callout. An unparseable pi settings file SHALL NOT be
overwritten; that and any other mirror failure SHALL NOT fail the dashboard config save, and the save
response SHALL report it. The Settings panel SHALL show a reported mirror failure as a non-blocking
warning inside the Default Model callout while the save itself counts as saved. A save that carries
neither key SHALL NOT touch pi's file, and pi keys already equal to the derived values SHALL NOT be
rewritten.

While the roles plugin is installed and the persisted `defaultModel` is a role ref, the dashboard SHALL
re-run the mirror with the same rules whenever the roles plugin reports that the effective role map changed
(a preset Load, a role edit, or an external edit of the role file) AND the role default's resolved model or
effective level, expanded through the alias service, differs from its resolution when last observed, so pi's
default follows the role without a Settings save. A role-map change that leaves the role default's resolution
equal to the one last mirrored or observed, a dashboard restart, or a role-map change while `defaultModel` is
a concrete value SHALL NOT touch pi's file. The last-observed resolution SHALL be seeded when the alias provider registers (not at server start, before plugins load), and a re-mirror that runs before any seed SHALL only seed; so a dashboard restart, including the first re-mirror after plugins load, SHALL NOT write pi's file. A role-ref value that does not resolve to a `provider/id`,
including when no alias provider is registered, SHALL be reported as skipped with reason `unresolved-role`.

The mirror SHALL NOT reload running sessions. Mirror writes SHALL use the same lock and atomic
replacement as the pi settings editor, and SHALL read the dashboard values to mirror from the persisted
dashboard config while holding that lock (not from the request), so overlapping config saves leave pi
matching the final dashboard value.

#### Scenario: Changing the default model updates pi's default
- **GIVEN** pi's settings contain `defaultProvider: "anthropic"`, `defaultModel: "claude-opus-5"`
- **WHEN** the user saves Default model `anthropic/claude-opus-5-5`
- **THEN** pi's settings SHALL contain `defaultProvider: "anthropic"` and `defaultModel: "claude-opus-5-5"`
- **AND** every other key in pi's settings SHALL be unchanged

#### Scenario: Model id containing a slash splits on the first slash
- **WHEN** the user saves Default model `openrouter/deepseek/deepseek-v4.1-flash`
- **THEN** pi's settings SHALL contain `defaultProvider: "openrouter"` and `defaultModel: "deepseek/deepseek-v4.1-flash"`

#### Scenario: Clearing the dashboard default leaves pi untouched
- **GIVEN** pi's settings contain `defaultModel: "claude-opus-5-5"`
- **WHEN** the user clears Default model and saves
- **THEN** pi's `defaultModel` SHALL still be `"claude-opus-5-5"`

#### Scenario: Thinking level mirrors
- **WHEN** the user saves default thinking level `high`
- **THEN** pi's settings SHALL contain `defaultThinkingLevel: "high"`

#### Scenario: Mirror failure does not fail the config save
- **GIVEN** pi's settings file cannot be written
- **WHEN** the user saves a new Default model
- **THEN** `~/.pi/dashboard/config.json` SHALL contain the new value
- **AND** the save response SHALL report the mirror failure
- **AND** the Default Model callout SHALL show a warning while the Save Bar shows the saved state

#### Scenario: Unparseable pi file is never overwritten by the mirror
- **GIVEN** `~/.pi/agent/settings.json` contains truncated JSON
- **WHEN** the user saves a new Default model
- **THEN** `~/.pi/agent/settings.json` SHALL be byte-identical to before
- **AND** the save response SHALL report a parse failure

#### Scenario: Model without a provider separator is skipped, not failed
- **WHEN** a config save sets `defaultModel` to `claude-opus-5-5` (no `/`)
- **THEN** pi's settings SHALL be unchanged
- **AND** the save response SHALL report the mirror as skipped, not failed
- **AND** the Default Model callout SHALL show a non-blocking notice

#### Scenario: Overlapping config saves converge on the final value
- **WHEN** two config saves setting Default model to `anthropic/a` and then `anthropic/b` overlap
- **THEN** after both complete, pi's `defaultModel` SHALL equal the model id in the dashboard's persisted `defaultModel`

#### Scenario: Unrelated config save does not touch pi's file
- **WHEN** the user saves a change to an unrelated setting only
- **THEN** `~/.pi/agent/settings.json` SHALL be byte-identical to before

#### Scenario: Role ref mirrors its resolved model and level
- **GIVEN** role `planning` is assigned `anthropic/claude-sonnet-5-5:high`
- **WHEN** the user picks `@planning` on the Roles tab and saves
- **THEN** pi's settings SHALL contain `defaultProvider: "anthropic"`, `defaultModel: "claude-sonnet-5-5"`, and `defaultThinkingLevel: "high"`

#### Scenario: Unresolved role ref is skipped, not failed
- **GIVEN** role `validate` has no model in the current role map
- **WHEN** the user saves Default model `@validate`
- **THEN** pi's settings SHALL be unchanged
- **AND** the save response SHALL report the mirror as skipped, not failed

#### Scenario: Preset load re-mirrors a role default
- **GIVEN** the roles plugin is installed, `defaultModel` is `@planning`, and pi's `defaultModel` is `claude-sonnet-5-5`
- **WHEN** the user loads preset `Proxy`, where `planning` is `proxy/cc/claude-sonnet-5-5`
- **THEN** pi's settings SHALL contain `defaultProvider: "proxy"` and `defaultModel: "cc/claude-sonnet-5-5"` with no Settings save

#### Scenario: Unrelated role edit does not rewrite pi's default
- **GIVEN** the roles plugin is installed, the user saved Default model `@planning` (mirrored), and has since picked another model interactively in pi
- **WHEN** the user changes the model assigned to role `review` only
- **THEN** `~/.pi/agent/settings.json` SHALL be byte-identical to before

#### Scenario: Role-map change leaves a concrete default alone
- **GIVEN** `defaultModel` is `anthropic/claude-opus-5-5`
- **WHEN** the effective role map changes
- **THEN** `~/.pi/agent/settings.json` SHALL be byte-identical to before

#### Scenario: Restart does not rewrite pi's default after plugins load
- **GIVEN** `defaultModel` is `@planning`, the user has since picked another model interactively in pi, and the role map is unchanged
- **WHEN** the dashboard restarts, the roles plugin registers the alias provider, and it then requests a re-mirror
- **THEN** the last resolution SHALL be seeded when the provider registers
- **AND** `~/.pi/agent/settings.json` SHALL be byte-identical to before

#### Scenario: Alias default without a provider is skipped
- **GIVEN** the roles plugin is not enabled, so no alias provider is registered
- **WHEN** the user saves Default model `@planning`
- **THEN** pi's settings SHALL be unchanged
- **AND** the save response SHALL report the mirror as skipped with reason `unresolved-role`

### Requirement: Default model may follow a model role

The Default Model control on Models › Default model & roles SHALL offer the model-selector Role tab. Picking a role SHALL set `defaultModel` to the bare role ref `@<role>` (not the role's current model) and `defaultThinkingLevel` to `""`, and include both in the partial sent to `PUT /api/config`. When `defaultModel` is a role ref (`@<role>` or a hand-written `@<role>:<level>`), the control SHALL display it through the shared role-ref display: the role token with the model the ref resolves to in the browser alias registry (see `model-ref-aliases`). When the alias provider reports a change (role edit, preset switch), the display SHALL update without a remount, page reload or reopening the picker. Picking a concrete model on the Models tab SHALL replace a role ref with that `provider/id`.

#### Scenario: Picking a role persists the ref
- **GIVEN** role `planning` resolves to `anthropic/claude-sonnet-5-5`
- **WHEN** the user opens the Default Model picker, switches to the Roles tab, and picks `@planning`
- **THEN** the partial sent to `PUT /api/config` SHALL contain `defaultModel: "@planning"` and `defaultThinkingLevel: ""`
- **AND** the control SHALL display `@planning` with `claude-sonnet-5-5`

#### Scenario: Re-picking the role drops a hand-written suffix
- **GIVEN** `defaultModel` is `@planning:low`
- **WHEN** the user picks `@planning` on the Roles tab
- **THEN** the partial sent to `PUT /api/config` SHALL contain `defaultModel: "@planning"`

#### Scenario: Concrete pick replaces a role ref
- **GIVEN** `defaultModel` is `@planning`
- **WHEN** the user picks `anthropic/claude-opus-5-5` on the Models tab
- **THEN** the partial sent to `PUT /api/config` SHALL contain `defaultModel: "anthropic/claude-opus-5-5"`

#### Scenario: Roles API absent
- **GIVEN** `defaultModel` is `@planning` and no alias provider is registered in the browser alias registry
- **WHEN** the Default model & roles page renders and the user opens the picker
- **THEN** the control SHALL display the `@planning` token
- **AND** the picker SHALL NOT offer a Roles tab

#### Scenario: Preset switch on the same page updates the row
- **GIVEN** `defaultModel` is `@planning`, which resolves to `anthropic/claude-sonnet-5-5`
- **WHEN** the user switches the preset in the embedded Roles section of the same page so `planning` resolves to `proxy/cc/claude-sonnet-5-5`
- **THEN** the Default model control SHALL display `@planning` with `cc/claude-sonnet-5-5` without a remount, reload or reopening the picker
- **AND** the persisted `defaultModel` SHALL still be `@planning`

### Requirement: Unresolved role Default model shows a warning

While `defaultModel` is a role ref that does not resolve to a `provider/id` (unknown, unassigned, without `provider/`, or no alias provider registered), the Default model section SHALL show a warning-tone notice naming the role ref and the active preset (omitted with no named preset), stating that new sessions use pi's own default model until the role is assigned. The notice SHALL read the resolution from the browser alias registry and SHALL appear or clear without a remount or reload when the alias provider reports a change. While a registered provider has not yet loaded its aliases, the notice SHALL NOT render. It SHALL replace the pi-mirror skip notice.

#### Scenario: Unassigned role shows the fallback notice
- **GIVEN** `defaultModel` is `@validate` and `validate` has no model in the active preset `Free`
- **WHEN** the Default model & roles page renders
- **THEN** the Default model section SHALL show a warning-tone notice naming `@validate` and `Free` and stating that new sessions use pi's own default model

#### Scenario: No notice without the roles API
- **GIVEN** `defaultModel` is `@validate` and the registered alias provider has not loaded its aliases (its roles API did not answer 2xx)
- **WHEN** the Default model & roles page renders
- **THEN** the fallback notice SHALL NOT render

#### Scenario: Assigning the role clears the notice live
- **GIVEN** the notice for `@validate` is shown
- **WHEN** the user assigns `validate` a model in the embedded Roles section and saves
- **THEN** the notice SHALL disappear and the selector SHALL show `@validate` with that model, without a reload

#### Scenario: No alias provider shows the fallback notice
- **GIVEN** `defaultModel` is `@validate` and no alias provider is registered (roles plugin disabled)
- **WHEN** the Default model & roles page renders
- **THEN** the Default model section SHALL show the warning-tone notice naming `@validate` with no preset
