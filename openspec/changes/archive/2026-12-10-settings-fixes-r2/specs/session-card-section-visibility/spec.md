# Spec Delta

## MODIFIED Requirements

### Requirement: Global defaults in Settings

Settings › Workspace › Session cards (`/settings/session-cards`) SHALL hold the global defaults on its Normal tab: one on/off switch per toggleable section, under plain names, in the groups Card rows, Plugin rows, Lines, Folder card and Effects. The page SHALL show no folder scope switch and no "Inherited" / "Set in this folder" chips; a row that folders set differently SHALL show the chip "Differs in N folders" ("Differs in 1 folder"). Switch changes SHALL buffer into the Settings draft and persist only on Save, like other Settings pages (see settings-panel "Settings Save Bar"). The old ALL-CAPS name SHALL appear only in the row's `?` help ("Was \"GIT\"."). Old links to the General block (`/settings/general?scroll=card-sections-settings`) SHALL open this page.

#### Scenario: Override count shown

- **GIVEN** folders `/a` and `/b` override `flows`
- **WHEN** the global Session cards page renders
- **THEN** the "Flows" row SHALL show the chip "Differs in 2 folders"
- **AND** activating the chip SHALL list `/a` and `/b` with their values

#### Scenario: Directory-card switch applies everywhere

- **GIVEN** no folder overrides `folder-create`
- **WHEN** the user switches "Create buttons" off in the Folder card group
- **THEN** directory cards in the sidebar SHALL still render the CREATE divider and its spawn buttons
- **AND** after the user saves, no directory card SHALL render them

#### Scenario: Plain names replace ALL-CAPS labels

- **WHEN** the global Session cards page renders
- **THEN** the Card rows group SHALL list "OpenSpec change", "Git status" and "Running processes"
- **AND** no row label SHALL read `OPENSPEC`, `GIT` or `PROCESS`

#### Scenario: Old General link opens the page

- **WHEN** the user opens `/settings/general?scroll=card-sections-settings`
- **THEN** Settings SHALL show Workspace › Session cards

### Requirement: Session cards page shows a live preview

The Session cards page SHALL show a "Live preview" beside the rows, at a smaller scale than a real card, in Settings and in Folder settings, staying in view while the rows scroll on wide screens. On a narrow window the preview SHALL sit above the rows in a collapsible "Live preview" section. It SHALL render the real folder card with one live session card plus ended sessions (so the folder's ended-sessions part shows), filled with example data, labelled "Global · example data" (Normal tab), "Focus mode · example data" (Focus mode tab) or "As in <folder> · example data" (Folder settings). The preview SHALL follow the visibility of the selected tab including unsaved draft changes: the Normal tab and the Folder settings page with Focus treated as off, the Focus mode tab with Focus treated as on using the tab's profile draft and the Normal tab's draft for rows that follow Normal. It SHALL update on every change and SHALL NOT be interactive.

#### Scenario: Preview follows a switch

- **GIVEN** the global Session cards page on the Normal tab
- **WHEN** the user switches "Git row" off in the Folder card group, without saving
- **THEN** the preview's folder card SHALL stop showing its branch

#### Scenario: Preview shows the folder's view

- **GIVEN** Folder settings for `pi-agent-dashboard` on Session cards
- **WHEN** the user sets "Git row" to Hide
- **THEN** the preview SHALL stop showing the branch, labelled "As in pi-agent-dashboard · example data"

#### Scenario: Normal preview ignores Focus

- **GIVEN** Focus mode on with the built-in profile and global `git` visible
- **WHEN** the Normal tab renders
- **THEN** the preview's session card SHALL show its git part

#### Scenario: Focus tab previews the profile

- **GIVEN** Focus mode off
- **WHEN** the user selects the Focus mode tab and sets "Tags strip" to Show, without saving
- **THEN** the preview SHALL render the built-in-minimal card with the tags strip, labelled "Focus mode · example data"
- **AND** the sidebar SHALL NOT change

#### Scenario: Preview sits beside the rows

- **GIVEN** a wide window
- **WHEN** the global Session cards page renders
- **THEN** the preview SHALL render beside the rows, not above them, narrower than the rows column

#### Scenario: Preview collapses on a narrow window

- **GIVEN** a narrow window
- **WHEN** the user collapses "Live preview"
- **THEN** the preview SHALL be hidden and the rows SHALL stay visible

### Requirement: Hovered or focused row outlines its part in the preview

Hovering a visibility row, or focusing it with the keyboard, SHALL outline in the preview the part that row controls, on the Normal tab, the Focus mode tab and the folder page. The outline SHALL clear when the pointer or focus leaves the row. Every row whose part is drawn on the card SHALL outline that part, including the session-card git part, every directory-card row (`folder-git`, `folder-banner`, `folder-openspec`, `folder-create`, `folder-ended`) and every per-plugin badge, action-bar and folder-pill row. A row whose part is hidden, or not drawn on the card (e.g. `spawn`, or an effect), outlines nothing. Toggling a part off SHALL NOT by itself outline anything.

#### Scenario: Hover outlines the part

- **WHEN** the user hovers the "Tags" row
- **THEN** the preview SHALL outline the session card's tags

#### Scenario: Keyboard focus outlines the part

- **WHEN** the user moves keyboard focus to the "Tags" row
- **THEN** the preview SHALL outline the session card's tags

#### Scenario: Outline clears on leave

- **GIVEN** the "Tags" row is hovered
- **WHEN** the pointer leaves the row
- **THEN** no part of the preview SHALL be outlined

#### Scenario: Outline keeps working after a change

- **GIVEN** the user switched "Git status" off and its row still holds focus
- **WHEN** the user hovers the "Tags" row
- **THEN** the preview SHALL outline the session card's tags and nothing else
- **AND** after the pointer and focus leave the rows, no part SHALL be outlined

#### Scenario: Setup banner row outlines the setup chip

- **GIVEN** the example folder is not set up yet
- **WHEN** the user hovers the "Setup banner" row
- **THEN** the preview SHALL outline the folder card's setup banner / "Setup needed" chip

#### Scenario: Plugin pill row outlines its pill

- **GIVEN** the automation add-on contributes a folder pill
- **WHEN** the user hovers the "Automations pill" row
- **THEN** the preview SHALL outline that pill on the folder card

#### Scenario: Every drawn row has an outline target

- **GIVEN** every offered row on with the example data
- **WHEN** each row except `spawn` and the effect rows is hovered in turn
- **THEN** the preview SHALL outline at least one element for that row

### Requirement: Session cards Effects are global only

The Effects group ("Animated status colours", "Glow on the selected card") SHALL show only on Settings › Workspace › Session cards (on both tabs) and SHALL be hidden in Folder settings.

#### Scenario: Effects hidden in Folder settings

- **WHEN** the Session cards page renders in Folder settings
- **THEN** no Effects group SHALL render

### Requirement: Session cards page in Folder settings

In Folder settings each row SHALL be the same on/off switch as the global Normal tab, showing the folder's effective visibility (the folder value when set, else the global value). Flipping it SHALL store a folder value at once. A row without a folder value SHALL show the chip "Inherited"; a row with one SHALL show "Overridden" and a "Use global" button that removes that row's folder value. Its `?` help SHALL name the global value ("Global is currently Hide."). A line SHALL say "Nothing set in this folder." or "N rows set in this folder." next to "Reset all to global", enabled only when at least one row is set; activating it SHALL ask "Reset N rows to global?" first, and only Confirm SHALL remove every folder value of the folder (Cancel sends nothing). The page SHALL keep no tabs and no Save bar. Every change SHALL apply at once.

#### Scenario: Effective value and origin

- **GIVEN** global `tags` visible, global `git` hidden, and `/a` sets `git` visible
- **WHEN** Folder settings for `/a` renders
- **THEN** every row SHALL be one switch (no Global / Show / Hide choice)
- **AND** "Tags" SHALL be on with the chip "Inherited"
- **AND** "Git status" SHALL be on with the chip "Overridden" and a "Use global" button

#### Scenario: Tri-state writes sparse override

- **GIVEN** global `tags` visible and no `/a` override
- **WHEN** the user switches "Tags" off for `/a`
- **THEN** `/a` SHALL store `tags = hidden` at once, with no Save bar
- **AND** the row SHALL show "Overridden" and "Use global"

#### Scenario: Use global clears the override (the old Global choice)

- **GIVEN** `/a` sets `tags` hidden
- **WHEN** the user activates "Use global" on "Tags"
- **THEN** `/a` SHALL store no `tags` key and the row SHALL show "Inherited" and follow global

#### Scenario: Reset to global

- **GIVEN** `/a` sets two rows
- **WHEN** the user activates "Reset all to global"
- **THEN** a dialog SHALL ask "Reset 2 rows to global?"
- **AND** Cancel SHALL send nothing
- **AND** Confirm SHALL leave the stored preferences with no entry for `/a`, and the line SHALL read "Nothing set in this folder."

#### Scenario: Reset all disabled with nothing set

- **GIVEN** `/a` sets no rows
- **WHEN** Folder settings for `/a` renders
- **THEN** "Reset all to global" SHALL be disabled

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
- **THEN** the "Git status" row SHALL be off with the chip "Inherited"
- **AND** its `?` help SHALL say "Global is currently Hide."

## ADDED Requirements

### Requirement: Session cards Normal and Focus mode tabs

The global Session cards page SHALL show two tabs, `Normal` (selected by default) and `Focus mode`, above the rows. Both tabs SHALL list the same rows in the same groups. The Focus mode tab SHALL also show whether Focus mode is currently on. Folder settings › Session cards SHALL show no tabs. The URL SHALL select the Focus mode tab with `/settings/session-cards?view=focus`; an absent or unknown `view` value SHALL select Normal, and Folder settings SHALL ignore `view`.

#### Scenario: Default tab

- **WHEN** the user opens Settings › Workspace › Session cards
- **THEN** the Normal tab SHALL be selected

#### Scenario: Deep link selects the Focus tab

- **WHEN** the user opens `/settings/session-cards?view=focus`
- **THEN** the Focus mode tab SHALL be selected

#### Scenario: Folder page has no tabs

- **WHEN** Folder settings › Session cards renders for `/a`
- **THEN** no Normal / Focus mode tabs SHALL render

### Requirement: Session cards tabs buffer into the Settings draft

Edits on both tabs of the global Session cards page SHALL be Settings draft changes attributed to the Session cards page. They SHALL survive switching tabs and Settings pages, count in the Save Bar, mark the Session cards rail item dirty, and be written by Save and reverted by Discard with any other unsaved Settings change.

#### Scenario: Edits survive a page switch

- **GIVEN** the user switched "Git row" off on the Normal tab and set "Tags strip" to Show on the Focus mode tab, without saving
- **WHEN** the user opens another Settings page and comes back
- **THEN** both changes SHALL still be shown and counted in the Save Bar

#### Scenario: Save writes both tabs

- **GIVEN** unsaved changes on both tabs
- **WHEN** the user activates Save in the Save Bar
- **THEN** the global visibility change and the focus profile change SHALL both be written and the Session cards dirty dot SHALL clear

#### Scenario: Discard reverts both tabs

- **GIVEN** unsaved changes on both tabs
- **WHEN** the user activates Discard in the Save Bar
- **THEN** both tabs' rows and the preview SHALL show the stored values again

### Requirement: Session cards drafts follow the stored state

A row another browser changes SHALL update on both tabs when the draft has not changed that row. A Session cards write the server does not confirm SHALL leave the change unsaved and put the Save Bar in its error state.

#### Scenario: Remote change reaches untouched rows

- **GIVEN** an unsaved change to "Git row" on the Normal tab
- **WHEN** another browser hides "Tags strip" globally
- **THEN** the Normal tab SHALL show "Tags strip" off and keep "Git row" as edited

#### Scenario: Unconfirmed write stays unsaved

- **GIVEN** an unsaved focus profile change the server will reject
- **WHEN** the user activates Save
- **THEN** the Save Bar SHALL show its error state and the change SHALL remain unsaved
