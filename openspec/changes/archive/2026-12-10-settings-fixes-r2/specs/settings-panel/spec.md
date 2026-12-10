# Spec Delta

## MODIFIED Requirements

### Requirement: Settings Save Bar

Provider credentials, custom provider endpoints, every entity action (see "Entity actions apply at once and confirm destructive ones"), every action on the Services pages, the Session cards switches in Folder settings, and the per-cwd OpenSpec Workflow Schema actions are NOT a Save Bar source: they commit on their own action and SHALL NOT contribute a draft, a baseline, or an unsaved-changes count.

The Save Bar SHALL sit at the bottom of the content column, present only while the draft is dirty or a save result is showing. Its states SHALL be: **dirty** ("<n> unsaved change(s)" · Discard · Save), **saving**, **saved** ("Saved" with a check, then hidden after about 2 s), **restart** ("Saved." + what the restart applies + "Restart now"), and **error** ("Couldn't save. <reason>" · Discard · Retry). Save SHALL be interactive in the dirty state except while a field or editor holds invalid input; then Save SHALL be disabled and the bar SHALL name the problem field. Pages with unsaved edits SHALL be shown by the rail dirty dots (see "Per-page dirty indicators"); saving remains a single global fan-out.

#### Scenario: Bar hidden when clean
- **WHEN** the user opens Settings and makes no edits
- **THEN** no Save Bar SHALL be shown
- **AND** no unsaved-changes prompt SHALL fire on navigation

#### Scenario: A provider write does not open the Save Bar
- **WHEN** the user adds, edits, or removes a provider credential or a custom endpoint
- **THEN** the write SHALL commit on its own action
- **AND** the Save Bar SHALL NOT appear on account of that write

#### Scenario: The Providers page keeps its dirty attribution for other sources
- **WHEN** the user adds a model alias on Models › Model proxy, whose `modelProxy` key is attributed to the Model proxy page
- **THEN** the Save Bar SHALL appear with "1 unsaved change" and the Model proxy rail item SHALL show the dirty dot
- **AND** the navigation guard SHALL still fire for that edit

#### Scenario: Bar appears on first edit
- **WHEN** the user changes any setting from its loaded value
- **THEN** the Save Bar SHALL appear showing "1 unsaved change", Discard, and Save

#### Scenario: Discard reverts to baseline
- **WHEN** the user clicks Discard in the Save Bar
- **THEN** every source's draft SHALL reset to its baseline
- **AND** the Save Bar SHALL disappear

#### Scenario: Saving and saved states
- **WHEN** the user clicks Save with dirty sources
- **THEN** the Save Bar SHALL show a saving state while requests are in flight
- **AND** on full success SHALL re-baseline all committed sources, show "Saved" with a check, then hide

#### Scenario: Error state offers retry
- **WHEN** Save completes with at least one failed source
- **THEN** the Save Bar SHALL remain visible reading "Couldn't save. <reason>" with Discard and Retry
- **AND** the unsaved-changes count SHALL reflect only the still-dirty sources

#### Scenario: Bar names every dirty page
- **WHEN** the user has unsaved edits on the Server page and then, without saving, opens `/settings/plugins/goal` and edits a control there
- **THEN** the Server and Goal rail items SHALL both show the dirty dot and the Save Bar count SHALL cover both edits
- **AND** activating the Server rail item SHALL navigate to `/settings/server`

#### Scenario: One Save commits every page
- **WHEN** two pages hold unsaved edits and the user clicks Save
- **THEN** a single fan-out SHALL commit the dirty sources of both pages
- **AND** both pages' dirty dots SHALL clear

#### Scenario: Service actions do not dirty the draft
- **WHEN** the user stops a service and saves a secret value on the Services pages
- **THEN** the Save Bar SHALL stay absent and the unsaved-changes count SHALL be unchanged

#### Scenario: Restart state after a port change
- **GIVEN** the Server page shows the configured port `:8300` and the user saved Web port `8400`
- **WHEN** the save answers `restartRequired: true`
- **THEN** the Save Bar SHALL read "Saved. Restart the server to apply port changes." with a "Restart now" button

#### Scenario: Invalid input disables Save
- **WHEN** the Chat page's Large-file limit holds `5000`
- **THEN** the Save Bar's Save SHALL be disabled and the bar SHALL name the invalid field

#### Scenario: Global Session cards edits join the Save Bar
- **WHEN** the user switches "Git row" off on the Normal tab and "Tags strip" to Show on the Focus mode tab of the global Session cards page
- **THEN** the Save Bar SHALL show "2 unsaved changes" and the Session cards rail item SHALL show the dirty dot
- **AND** Save SHALL write both, and Discard SHALL revert both

### Requirement: Settings panel displays configurable dashboard options
Extend › Add-ons SHALL manage globally installed pi packages together with plugins and pi extensions: its Installed tab SHALL list them, its Browse tab SHALL search and install packages in global scope, a row with an update available SHALL show the "Update available" pill and an inline "Update" button (not a ⋮ menu item) on every Add-ons tab, and Uninstall SHALL live in the row's ⋮ menu and confirm before acting.

#### Scenario: View global packages in settings
- **WHEN** the user opens Extend › Add-ons
- **THEN** the Installed tab SHALL list every globally installed pi package with the kind chip "Package"

#### Scenario: Browse packages from settings
- **WHEN** the user opens the Browse tab
- **THEN** packages SHALL be searchable and installable in global scope

#### Scenario: Uninstall from settings
- **WHEN** the user picks Uninstall in a package row's ⋮ menu and confirms
- **THEN** the package is removed via `POST /api/packages/remove` with `scope: "global"`

#### Scenario: Update from settings
- **WHEN** the user activates the inline "Update" button of a package row showing "Update available"
- **THEN** the package is updated via `POST /api/packages/update` with the package source and `scope: "global"`
- **AND** the row's ⋮ menu SHALL NOT contain an Update item

#### Scenario: Update button on the Updates tab
- **GIVEN** pi (core agent) has an update available
- **WHEN** the user opens the Updates tab
- **THEN** the pi row SHALL show an inline "Update" button next to its status
- **AND** while the update runs or waits the button SHALL read "Queued" or show a busy indicator and be disabled

#### Scenario: What's new is inline
- **GIVEN** a row with an update whose release notes are available
- **WHEN** the row renders
- **THEN** an inline "What's new" action SHALL render next to "Update" and SHALL NOT be a ⋮ menu item

### Requirement: Settings opens as a window over the dimmed dashboard
On desktop the Settings panel and Folder settings SHALL each render as a window centred over the dimmed dashboard, sized from the viewport and never smaller than the earlier 1040 × 760 window: its width SHALL be 85% of the viewport width, but at least 1040 px and at most 1360 px, and never wider than the viewport minus a 16 px gap on each side; its height SHALL be the smaller of 88% of the viewport height and 900 px. The window SHALL have rounded corners, a border and a shadow. The dashboard behind it SHALL stay visible through the scrim; neither window SHALL paint an opaque backdrop. The header SHALL NOT show an "Esc to close" hint (no `data-testid="settings-esc-hint"`); Esc and the back button still close the window. The header slot that held the hint SHALL hold the Dashboard restart pill while a restart is pending (see "Header shows a Dashboard restart pill while a restart is pending") and be empty otherwise. When the rail or the page scrolls, its bottom edge SHALL fade out instead of cutting a row.

#### Scenario: Wide screen keeps the window size
- **GIVEN** a 2560 × 1440 viewport
- **WHEN** the user opens `/settings/chat`
- **THEN** the Settings window SHALL be 1360 px wide and 900 px tall, centred
- **AND** the dashboard SHALL be visible, dimmed, around it

#### Scenario: Common desktop screen fills most of the viewport
- **GIVEN** a 1920 × 1080 viewport
- **WHEN** the user opens `/settings/chat`
- **THEN** the Settings window SHALL be 1360 px wide and 900 px tall, centred

#### Scenario: Mid-size screen follows the viewport
- **GIVEN** a 1440 × 900 viewport
- **WHEN** the user opens `/settings/chat`
- **THEN** the Settings window SHALL be 1224 px wide (85% of 1440) and 792 px tall (88% of 900), centred

#### Scenario: Window never shrinks below the earlier width
- **GIVEN** a 1100 × 800 viewport
- **WHEN** the user opens `/settings/chat`
- **THEN** the Settings window SHALL be 1040 px wide (the floor, not 85% of 1100) and 704 px tall (88% of 800), centred

#### Scenario: Small desktop screen keeps the earlier size
- **GIVEN** a 1024 × 768 viewport
- **WHEN** the user opens `/settings/chat`
- **THEN** the Settings window SHALL be 992 px wide (the viewport minus the 16 px side gaps) and about 676 px tall (88% of 768), centred

#### Scenario: Scrolling rail fades instead of cutting
- **GIVEN** the rail has more items than fit
- **WHEN** the rail renders
- **THEN** its bottom edge SHALL fade out and no row SHALL end in a hard cut

#### Scenario: No Esc hint in the header
- **WHEN** the user opens any Settings page on a desktop viewport
- **THEN** the overlay header SHALL NOT show the text "Esc to close"
- **AND** pressing Esc SHALL still close Settings

#### Scenario: Folder settings uses the same window
- **GIVEN** a 1920 × 1080 viewport
- **WHEN** the user opens Folder settings for `pi-agent-dashboard`
- **THEN** the Folder settings window SHALL be 1360 px wide and 900 px tall, centred, with the same corners, border and shadow as Settings
- **AND** the dashboard SHALL be visible, dimmed, around it, not blacked out

## ADDED Requirements

### Requirement: Add-on row menu fits its items
An Add-ons package row's ⋮ menu SHALL be only as tall as its items (up to the available space, then scrolling), with no empty area below the last item.

#### Scenario: Short menu has no empty space
- **GIVEN** a row whose ⋮ menu holds two items
- **WHEN** the user opens the menu with room below the row
- **THEN** the menu's bottom edge SHALL sit directly below its last item

### Requirement: Settings header title and breadcrumb share a baseline
The desktop Settings header SHALL align the "Settings" title and the breadcrumb on one text baseline, with equal spacing on both sides of every `›` separator, including the one after the title.

#### Scenario: Breadcrumb aligns with the title
- **WHEN** the user opens Security & access › Secrets on desktop
- **THEN** the baselines of "Settings", "Security & access" and "Secrets" SHALL match
- **AND** the gap between "Settings" and the first `›` SHALL equal the gap between "Security & access" and the next `›`

### Requirement: Settings scrollbars are themed
Scrollable areas inside the Settings and Folder settings windows (the rail and the page) SHALL use a thin scrollbar in theme colours, with no arrow buttons, in every theme.

#### Scenario: Rail scrollbar has no arrow buttons
- **GIVEN** a Settings rail taller than the window
- **WHEN** the rail renders in any theme
- **THEN** its scrollbar SHALL be thin, in theme colours, and SHALL show no arrow buttons

### Requirement: Dashboard-managed pi settings are readable
Pi settings' read-only "Managed by the dashboard" block SHALL show each key on its own line, never broken mid-word, with its value below it. An object value SHALL be listed one entry per row: the home folder shown as `~`, long paths shortened in the middle with the full value on hover, and keys that are JSON text shown parsed. An entry that only mirrors another listed entry SHALL be summarised as a count that expands.

#### Scenario: Long key stays on one line
- **WHEN** the block lists `dashboardPluginBridges` with a 12-entry map
- **THEN** the key SHALL render on one line and its 12 entries SHALL render as 12 rows below it

#### Scenario: JSON-text keys are parsed
- **GIVEN** `extensionChangelogVersions` has a key `{"source":"npm:@blackbelt-technology/pi-flows","scope":"user"}` with value `0.10.0`
- **WHEN** the block renders
- **THEN** the row SHALL read `npm:@blackbelt-technology/pi-flows (user)` → `0.10.0` with no escaped quotes

#### Scenario: Mirror summary expands
- **GIVEN** `_dashboardManagedPackages` holds the swapped pairs of `dashboardPluginBridges`
- **WHEN** the block renders
- **THEN** `_dashboardManagedPackages` SHALL read as a count of its entries
- **AND** activating the count SHALL list the entries

### Requirement: Managed pi settings can be copied raw

The "Managed by the dashboard" block SHALL offer `Copy raw JSON`, which copies the managed keys and their values as JSON with no shortening, parsing or summarising, and SHALL stay usable while the rest of the form is disabled.

#### Scenario: Copy raw JSON
- **WHEN** the user activates `Copy raw JSON`
- **THEN** the clipboard SHALL hold a JSON object of the managed keys and their values, with full paths and JSON-text keys left as they are
