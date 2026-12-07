## MODIFIED Requirements

### Requirement: Global defaults in Settings

Settings › Workspace › Session cards (`/settings/session-cards`) SHALL hold the global defaults: one on/off switch per toggleable section, under plain names, in the groups Card rows, Plugin rows, Lines, Folder card and Effects. The page SHALL show no scope switch and no "Inherited" / "Set in this folder" chips; a row that folders set differently SHALL show the chip "Differs in N folders" ("Differs in 1 folder"). Each switch SHALL apply at once, without the Save bar. The old ALL-CAPS name SHALL appear only in the row's `?` help ("Was \"GIT\"."). Old links to the General block (`/settings/general?scroll=card-sections-settings`) SHALL open this page.

#### Scenario: Override count shown

- **GIVEN** folders `/a` and `/b` override `flows`
- **WHEN** the global Session cards page renders
- **THEN** the "Flows" row SHALL show the chip "Differs in 2 folders"
- **AND** activating the chip SHALL list `/a` and `/b` with their values

#### Scenario: Directory-card switch applies everywhere

- **GIVEN** no folder overrides `folder-create`
- **WHEN** the user switches "Create buttons" off in the Folder card group
- **THEN** no directory card SHALL render the CREATE divider or its spawn buttons
- **AND** the change SHALL apply at once without opening the Save bar

#### Scenario: Plain names replace ALL-CAPS labels

- **WHEN** the global Session cards page renders
- **THEN** the Card rows group SHALL list "OpenSpec change", "Git status" and "Running processes"
- **AND** no row label SHALL read `OPENSPEC`, `GIT` or `PROCESS`

#### Scenario: Old General link opens the page

- **WHEN** the user opens `/settings/general?scroll=card-sections-settings`
- **THEN** Settings SHALL show Workspace › Session cards

### Requirement: Inline legend menu

Subcard legend titles on the desktop session card SHALL NOT carry an options control. Section visibility SHALL instead be reachable from the session actions menu's VIEW group: **Card sections…** (label and place in the menu unchanged; a card-menu redesign is deferred) opens the GLOBAL Settings › Workspace › Session cards (`/settings/session-cards`). The global defaults there replace the former legend action "Hide everywhere"; the per-folder Global / Show / Hide controls stay on Folder settings › Session cards (`directory-settings-page`).

The item SHALL NOT trigger card selection. The former legend menu's immediate hide with an Undo toast stays retired; changes are made, and reverted, on that page.

#### Scenario: Hide in folder with undo

- **GIVEN** a session card in `/a` showing the header git row
- **WHEN** the user activates **Card sections…** in that session's actions menu and turns "Git status" off on the global Session cards page
- **THEN** the git row SHALL disappear from every card in `/a` (no folder override shows it)
- **AND** turning "Git status" back on on that page SHALL restore it

#### Scenario: Menu reachable by keyboard

- **WHEN** a desktop session card has keyboard focus and the user presses Shift+F10
- **THEN** the session actions menu SHALL open
- **AND** **Card sections…** SHALL be reachable with the arrow keys and activatable with Enter

#### Scenario: Legend titles have no options control

- **WHEN** a desktop session card renders its OPENSPEC subcard
- **THEN** neither legend SHALL render an options button

#### Scenario: Hide everywhere is reachable through defaults

- **WHEN** the user opens Settings › Workspace › Session cards (`/settings/session-cards`) and turns "Git status" off
- **THEN** the git row SHALL disappear from every session card that has no folder override showing it

#### Scenario: Card sections reachable from the menu

- **GIVEN** a session card in `/a`
- **WHEN** the user activates **Card sections…** in that session's actions menu
- **THEN** the app SHALL open Settings › Workspace › Session cards (`/settings/session-cards`), not Folder settings
- **AND** the session SHALL NOT become selected as a side effect

## REMOVED Requirements

### Requirement: Directory Settings "Session cards" page

**Reason**: Directory Settings becomes Folder settings, a separate surface that reuses the Settings page parts but edits only that folder (mocks `settings-session-cards`, `2026-12-03-folder-scope-question`).

**Migration**: See "Session cards page in Folder settings". The legacy folder page id `cards` redirects to `session-cards` (see `directory-settings-page`).

## ADDED Requirements

### Requirement: Session cards page shows a live preview

The Session cards page SHALL show a "Live preview" above the rows, in Settings and in Folder settings, sticky at the top on wide screens. It SHALL render the real folder card with one session card, filled with example data, labelled "Global · example data" (Settings) or "As in <folder> · example data" (Folder settings). The preview SHALL follow the resolved visibility of the page's surface and update on every change, and SHALL NOT be interactive.

#### Scenario: Preview follows a switch

- **GIVEN** the global Session cards page
- **WHEN** the user switches "Git row" off in the Folder card group
- **THEN** the preview's folder card SHALL stop showing its branch

#### Scenario: Preview shows the folder's view

- **GIVEN** Folder settings for `pi-agent-dashboard` on Session cards
- **WHEN** the user sets "Git row" to Hide
- **THEN** the preview SHALL stop showing the branch, labelled "As in pi-agent-dashboard · example data"

### Requirement: Session cards page groups and plain names

The rows SHALL use plain names: Card rows (OpenSpec change, Git status, Running processes); Lines (OpenSpec phase line, Tags, New session / New worktree buttons, plus a "Context usage bar" row whose only control is "Open Chat"); Folder card (Git row, Setup banner, OpenSpec pill, Create buttons, Ended sessions row, one "<add-on> pill" row per contributing add-on).

#### Scenario: Context usage bar links to Chat

- **WHEN** the Session cards page renders
- **THEN** the "Context usage bar" row SHALL offer "Open Chat" and no Show/Hide control

#### Scenario: OpenSpec row explains hiding

- **WHEN** the user opens the `?` help of "OpenSpec change"
- **THEN** it SHALL say hiding does not turn OpenSpec off
- **AND** the row SHALL offer "Manage OpenSpec opt-outs"

### Requirement: Session cards Plugin rows

The Plugin rows group SHALL list only sections contributed by an installed add-on, under plain names (for example Knowledge base row, Goal and automation badges, Flows, Memory, Goal badge, Flows actions).

#### Scenario: Plugin rows use plain names
- **GIVEN** the Goal add-on contributes a session-card badge
- **WHEN** the Session cards page renders
- **THEN** the Plugin rows group SHALL list "Goal badge"

### Requirement: Session cards Effects are global only

The Effects group ("Animated status colours", "Glow on the selected card") SHALL show only on Settings › Workspace › Session cards and SHALL be hidden in Folder settings. A Focus mode note SHALL sit in a collapsed Advanced disclosure on Settings › Workspace › Session cards, pointing to Workspace › Sessions › Session list.

#### Scenario: Effects hidden in Folder settings

- **WHEN** the Session cards page renders in Folder settings
- **THEN** no Effects group SHALL render

### Requirement: Session cards page in Folder settings

In Folder settings each row SHALL offer Global / Show / Hide. Its `?` help SHALL name the Global value ("Global is currently Hide."). A row with a folder value SHALL show "Set in this folder". A line SHALL say "Nothing set in this folder." or "N rows set in this folder." next to "Reset to global", enabled only when at least one row is set. Choosing Global SHALL remove the folder value. Every change SHALL apply at once, without the Save bar.

#### Scenario: Tri-state writes sparse override

- **GIVEN** global `tags` visible
- **WHEN** the user selects Hide on the "Tags" row for `/a`, then selects Global
- **THEN** after the first action `/a` SHALL store `tags = hidden`
- **AND** after the second action `/a` SHALL store no `tags` key

#### Scenario: Plugin row absent without plugin

- **GIVEN** no add-on contributes to the memory section
- **WHEN** the Session cards page renders
- **THEN** no "Memory" row SHALL render

#### Scenario: Directory-card rows listed

- **GIVEN** the automation add-on contributes a folder pill
- **WHEN** the Session cards page renders for `/a`
- **THEN** the Folder card group SHALL list Git row, Setup banner, OpenSpec pill, Create buttons, Ended sessions row and an Automations pill row

#### Scenario: Help names the Global value

- **GIVEN** global `git` hidden and no `/a` override for `git`
- **WHEN** the Session cards page for `/a` renders
- **THEN** the "Git status" row SHALL have Global selected
- **AND** its `?` help SHALL say "Global is currently Hide."

#### Scenario: Reset to global

- **GIVEN** `/a` sets "Git row" to Hide
- **WHEN** the user activates "Reset to global"
- **THEN** the stored preferences SHALL contain no entry for `/a`
- **AND** the line SHALL read "Nothing set in this folder."
