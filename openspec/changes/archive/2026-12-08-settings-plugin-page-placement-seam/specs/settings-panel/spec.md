## ADDED Requirements

### Requirement: Settings opens as a window over the dimmed dashboard
On desktop the Settings panel SHALL render as a window centred over the dimmed dashboard: at most 1040 px wide and 760 px tall, about 88% of the viewport height on smaller screens, with rounded corners, a border and a shadow. The dashboard behind it SHALL stay visible through the scrim. The header SHALL show "Esc to close". When the rail or the page scrolls, its bottom edge SHALL fade out instead of cutting a row.

#### Scenario: Wide screen keeps the window size
- **GIVEN** a 2560 × 1440 viewport
- **WHEN** the user opens `/settings/chat`
- **THEN** the Settings window SHALL be at most 1040 px wide and 760 px tall, centred
- **AND** the dashboard SHALL be visible, dimmed, around it

#### Scenario: Scrolling rail fades instead of cutting
- **GIVEN** the rail has more items than fit
- **WHEN** the rail renders
- **THEN** its bottom edge SHALL fade out and no row SHALL end in a hard cut

### Requirement: Every Settings page fits the window
Every built-in Settings page SHALL fit the Settings window width: no element SHALL extend past the window's right edge and no page SHALL scroll sideways. Long names and paths SHALL wrap or truncate within their row.

#### Scenario: No page overflows sideways
- **WHEN** each built-in Settings page renders in a 1040 px window
- **THEN** no element SHALL extend past the window's right edge

### Requirement: Add-ons attention is a worded tab, not a banner
The Add-ons page SHALL show add-ons needing attention as a tab labelled "Needs attention" followed by the count (for example "Needs attention 6"). The page SHALL NOT show a warning banner for the same condition, and the tab SHALL NOT be an icon alone.

#### Scenario: Six add-ons need attention
- **GIVEN** six installed add-ons need attention
- **WHEN** the user opens `/settings/add-ons`
- **THEN** the tabs SHALL read Installed, Browse, "Needs attention 6"
- **AND** no warning banner SHALL render

## MODIFIED Requirements

### Requirement: Models nav group

The rail SHALL render a **Models** group as its FIRST group, holding the built-in pages Providers, Default model & roles and Model proxy, followed by every plugin page whose placement is `rail` into `models`, ordered by the promotion's `order` (ascending, default 1000), then `nav.label`, then plugin id. A plugin whose placement is `embed` SHALL render as a section of its host page (see dashboard-plugin-loader "Settings placement"), not as a rail item. The rail SHALL NOT name any plugin.

A plugin page is PROMOTED into a group when ALL hold: the plugin declares a `settings-section` claim whose placement is `rail` naming that group (a `nav` hint is read as `rail`); the group id is on the promotion allowlist, which SHALL contain exactly `models` and `resources`; the plugin's npm package is in the `@blackbelt-technology/` scope, exposed by the server as the `GET /api/plugins` boolean `firstParty` (the client SHALL NOT re-derive it; NOT manifest `priority`); and `nav.label` does not collide, after NFKC normalisation, trimming and case-folding, with any RESERVED label — every built-in page and group label in English and every shipped locale. Among promoted hints labels SHALL be unique; the one sorting first (by `order`, then plugin id) wins. A hint failing any condition SHALL be ignored and the plugin SHALL stay an ordinary Add-on settings item. With several `nav`-bearing claims, the first that satisfies every condition SHALL be honoured.

A promoted entry SHALL use `nav.label` as its label, the generic plugin icon and the same health status as an Add-on settings item, and SHALL link to `/settings/plugins/<pluginId>` — promotion changes placement, never the URL — except that `/settings/plugins/roles` SHALL `replace`-navigate to `/settings/default-model`. On a promoted URL the promoted entry SHALL be the single active rail item. An installed but DISABLED promoted plugin SHALL stay in the Models group with an "off" marker and its page SHALL show the disabled notice with a re-enable action; its Add-ons row SHALL say it is shown in the Models group. A promoted plugin that is not installed SHALL NOT appear. The promoted entry SHALL carry its own dirty dot.

#### Scenario: Models group is first and holds Providers
- **WHEN** the user opens `/settings`
- **THEN** the first rail group SHALL be `Models`
- **AND** it SHALL start with Providers, Default model & roles, Model proxy, and no other group SHALL contain Providers

#### Scenario: Trusted plugin is promoted
- **WHEN** first-party plugin `budget` (package `@blackbelt-technology/pi-dashboard-budget-plugin`) is enabled and claims `{ slot: "settings-section", nav: { group: "models", label: "Budget" } }`
- **THEN** the Models group SHALL contain a `Budget` entry after Model proxy, linking to `/settings/plugins/budget`

#### Scenario: Untrusted plugin hint is ignored
- **WHEN** plugin `x` from package `acme-dashboard-x` declares `priority: 100` and claims `settings-section` with `nav: { group: "models", label: "Budget" }`
- **THEN** the Models group SHALL NOT contain an entry for `x`
- **AND** `x` SHALL be listed in Add-on settings

#### Scenario: Non-allowlisted group is ignored
- **WHEN** a first-party plugin claims `settings-section` with `nav: { group: "dashboard", label: "Foo" }`
- **THEN** no entry SHALL be added outside Add-on settings for it
- **AND** it SHALL be listed in Add-on settings

#### Scenario: Label colliding with a built-in page is ignored
- **WHEN** a first-party plugin claims `settings-section` with `nav: { group: "models", label: " providers " }` or `label: "Devices"`
- **THEN** the Models group SHALL NOT gain an entry with that label
- **AND** the plugin SHALL be listed in Add-on settings

#### Scenario: Group label and locale label are reserved
- **WHEN** a first-party plugin claims `nav: { group: "models", label: "Workspace" }` or the Hungarian label of a built-in page
- **THEN** the hint SHALL be ignored regardless of the active locale

#### Scenario: Duplicate promoted labels
- **WHEN** first-party plugins `a` and `b` both claim `nav: { group: "models", label: "Budget" }` with equal `order`
- **THEN** the Models group SHALL contain one `Budget` entry, for plugin `a`
- **AND** `b` SHALL be listed in Add-on settings

#### Scenario: Failed promoted plugin shows an error dot
- **WHEN** promoted plugin `budget` is enabled and its status is `{ loaded: false, error: "..." }`
- **THEN** its Models entry SHALL show an error status

#### Scenario: First eligible hint wins
- **WHEN** a first-party plugin declares two `settings-section` claims, the first with `nav.group: "dashboard"` and the second with `nav: { group: "models", label: "Budget" }`
- **THEN** the plugin SHALL be promoted into Models as `Budget`

#### Scenario: Promoted entry is the active entry
- **WHEN** the user is on `/settings/plugins/budget` and `budget` is promoted
- **THEN** exactly one rail item SHALL be marked active: `Models › Budget`

#### Scenario: Disabled promoted plugin stays reachable
- **WHEN** promoted plugin `budget` is disabled in config
- **THEN** the Models group SHALL still list `Budget` with an "off" marker
- **AND** `/settings/plugins/budget` SHALL render the disabled notice and a re-enable action, without mounting the plugin body
- **AND** its Extend › Add-ons row SHALL state it is shown in the Models group

#### Scenario: Save Bar names the promoted page
- **WHEN** the user edits a control on a promoted page without saving
- **THEN** the promoted entry SHALL show the dirty dot and the Save Bar count SHALL include the edit

#### Scenario: Roles plugin lives in Default model & roles
- **WHEN** first-party plugin `budget` claims `settings-section` with `placement: { kind: "embed", page: "default-model", title: "Budget" }`
- **THEN** Default model & roles SHALL render a "Budget" section holding the plugin's settings
- **AND** the rail SHALL list no separate Budget item
- **AND** `/settings/plugins/budget` SHALL `replace`-navigate to `/settings/default-model`

#### Scenario: Trusted plugin is promoted into Resources
- **WHEN** plugin `skill-atlas` (package `@blackbelt-technology/pi-dashboard-skill-atlas-plugin`) is enabled and declares `placement: { kind: "embed", page: "library", title: "Skill Atlas" }`
- **THEN** Extend › Library's Skills tab SHALL show the plugin's "Skill Atlas" section
- **AND** the rail SHALL list no separate Skill Atlas item

#### Scenario: Resources label colliding with a built-in page is ignored
- **WHEN** a first-party plugin declares `placement: { kind: "rail", group: "resources", label: "Skills" }`
- **THEN** no rail entry labelled `Skills` SHALL be added for it
- **AND** the plugin SHALL be listed in Add-on settings

#### Scenario: Old nav hint keeps working
- **WHEN** a first-party plugin claims `settings-section` with `nav: { group: "models", label: "Budget" }` and no `placement`
- **THEN** the Models group SHALL contain a `Budget` entry after Model proxy

### Requirement: Plugins nav group lists enabled plugins with settings

The rail's **Add-on settings** group (see `plugin-settings-consistency` "Add-on settings rail group") SHALL list exactly those plugins that are **enabled in config** AND CONTRIBUTE SETTINGS AND whose placement is `addons` (the default when the plugin declares none), sorted A–Z by display name. "Contributes settings" SHALL mean the plugin registers at least one `settings-section` refs claim OR has a `settings-section` intent in the intent store — the predicate that governs route eligibility. Each item SHALL link to `/settings/plugins/<pluginId>` and SHALL show a status pill only for a state the row cannot otherwise show (Needs setup, error). A plugin whose placement is `rail` or `embed` SHALL NOT be listed here.

The group SHALL be **collapsed by default**, SHALL show its page count, and SHALL expose its expanded state to assistive technology. It SHALL expand automatically while a child page is active, without overwriting the persisted choice; an explicit expand or collapse SHALL persist across reloads on this browser. On a phone the group SHALL show its first five pages and a "Show all <n>" row.

Membership SHALL key on the plugin's `enabled` flag, NOT on `loaded`; an enabled plugin that failed to load or has unmet requirements SHALL stay listed. A disabled plugin SHALL NOT be listed; it stays reachable from Extend › Add-ons, whose row SHALL show it is off.

#### Scenario: Subtree starts collapsed
- **GIVEN** the user never toggled the Add-on settings group on this browser
- **WHEN** the user opens `/settings/chat`
- **THEN** the Add-on settings group SHALL render collapsed with its page count
- **AND** no add-on page rows SHALL render

#### Scenario: Active child expands the subtree
- **WHEN** the user opens `/settings/plugins/flows` with the group collapsed
- **THEN** the group SHALL render expanded with "Flows" marked active
- **AND** the persisted collapsed choice SHALL remain unchanged

#### Scenario: Mobile list follows the same rule
- **GIVEN** a 375px-wide viewport and 20 add-on settings pages
- **WHEN** the user opens the settings list
- **THEN** the Add-on settings section SHALL show its first five pages and a "Show all 20" row
- **AND** tapping "Show all 20" SHALL list every page in place without navigating

#### Scenario: User choice persists
- **WHEN** the user expands the group and reloads `/settings/chat`
- **THEN** the group SHALL render expanded

#### Scenario: Enabled plugin with settings is listed
- **WHEN** plugin `flows` is enabled, claims `settings-section`, and declares no placement
- **THEN** the expanded Add-on settings group SHALL contain "Flows" linking to `/settings/plugins/flows`

#### Scenario: Promoted plugin is a pointer, not a child
- **WHEN** plugin `roles` is enabled and its `settings-section` claim declares `placement: { kind: "embed", page: "default-model" }`
- **THEN** the Add-on settings group SHALL NOT list it
- **AND** its roles SHALL be edited in the Roles section of Models › Default model & roles

#### Scenario: Intent-only plugin is listed and routable
- **WHEN** plugin `x` is enabled, registers NO `settings-section` refs claim, and a `settings-section` intent for `x` is present in the intent store
- **THEN** the expanded Add-on settings group SHALL contain an `x` item linking to `/settings/plugins/x`
- **AND** `/settings/plugins/x` SHALL render the plugin page rather than falling back to Add-ons

#### Scenario: Enabled but failed plugin stays listed
- **WHEN** plugin `automation` is enabled, claims `settings-section`, and its status is `{ loaded: false, error: "..." }`
- **THEN** the expanded Add-on settings group SHALL contain "Automations" with an error status pill

#### Scenario: Disabled plugin is omitted from the rail
- **WHEN** plugin `subagents` claims `settings-section` and is disabled in config
- **THEN** the Add-on settings group SHALL NOT contain "Subagent inspector"
- **AND** its Extend › Add-ons row SHALL show its switch off

#### Scenario: Plugin without settings is omitted from the rail
- **WHEN** plugin `demo` is enabled and registers no `settings-section` claim
- **THEN** the Add-on settings group SHALL NOT contain a `Demo` item

#### Scenario: Toggling a plugin updates the rail
- **WHEN** the user turns plugin `flows` off on Extend › Add-ons
- **THEN** the "Flows" item SHALL be removed from the rail without a page reload

#### Scenario: The open plugin child is the active nav entry
- **WHEN** the user is on `/settings/plugins/flows`
- **THEN** exactly one rail item SHALL be marked active: "Flows"
- **AND** the Add-on settings group header SHALL NOT be marked active

#### Scenario: The parent entry is active only on the index
- **WHEN** the user is on `/settings/add-ons` (also reached from `/settings/plugins`)
- **THEN** the Add-ons item in Extend SHALL be marked active
- **AND** no Add-on settings item SHALL be marked active

### Requirement: Rail warnings show only a sign and a count
A rail item that needs attention SHALL show its warning in words on a second line under the item label, in the warning colour (for example Add-ons "6 need attention", Default model & roles "Not set", Services "1 need attention"). It SHALL NOT be an icon or a sign alone and SHALL NOT show the word "problem". Its accessible text SHALL say what the count means (for example "6 add-ons need attention"). The item label SHALL NOT be truncated by the warning.

#### Scenario: Add-ons needing attention

- **GIVEN** six installed add-ons need attention
- **WHEN** the rail renders
- **THEN** the Add-ons item SHALL show "6 need attention" under its label, with no ⚠ icon
- **AND** a screen reader SHALL announce "6 add-ons need attention"
- **AND** the rail SHALL NOT show the word "problem"

#### Scenario: Services needing attention

- **GIVEN** one service needs attention
- **WHEN** the rail renders
- **THEN** the Services item SHALL show "1 need attention" under its label and no icon-only marker

### Requirement: Missing Default model is flagged in one sweep
While no Default model is saved, the Default model & roles rail item SHALL show "Not set" (see "Rail warnings show only a sign and a count") and Get started SHALL count the step as not done. The page itself SHALL NOT show a warning notice or a "Not set" pill, and SHALL NOT offer a recommended model: the user picks one from the Default model picker, which lists the models of the connected providers. Saving a Default model SHALL clear both.

#### Scenario: Unset default is flagged

- **GIVEN** no `defaultModel` is saved
- **WHEN** the user opens `/settings/default-model`
- **THEN** the Default model & roles rail item SHALL show "Not set"
- **AND** the page SHALL show no warning notice, no "Not set" pill and no "Use <model>" action

#### Scenario: One fix clears all three

- **WHEN** the user picks a model in the Default model picker and saves
- **THEN** the rail "Not set" SHALL disappear
- **AND** the Get started count SHALL go up by one

### Requirement: Library page holds global resources as tabs

Extend › Library (`library`) SHALL show the global skills, agents, prompt templates and pi terminal themes as the tabs Skills, Agents, Prompts and Terminal themes of one page. Plugin sections placed on Library (placement `embed` on `library`, for example Skill Atlas) SHALL render on the Skills tab, not as a separate list or rail item. pi extensions SHALL be listed on Extend › Add-ons, not on Library. The Terminal themes tab SHALL say it does not change the dashboard theme. The tab SHALL be in the URL, `/settings/library/<tab>` (`skills`, `agents`, `prompts`, `themes`).

#### Scenario: One Library page with tabs

- **WHEN** the user opens `/settings/library`
- **THEN** the page SHALL show the tabs Skills, Agents, Prompts and Terminal themes
- **AND** the rail SHALL list no separate Skills, Agents, Prompts, Themes or Skill Atlas item

#### Scenario: Tab survives a reload

- **WHEN** the user selects the Agents tab and reloads
- **THEN** the URL SHALL read `/settings/library/agents` and the Agents tab SHALL be selected

#### Scenario: Terminal themes are labelled terminal-only

- **WHEN** the user opens the Terminal themes tab
- **THEN** it SHALL state that a terminal theme sets pi's colours in a terminal and does not change this dashboard
