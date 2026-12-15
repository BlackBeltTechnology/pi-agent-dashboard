# session-card-section-visibility Specification

## Purpose
Lets users hide session-card sections globally and per folder, with the preference persisted server-side and synced to every browser, so busy sidebars show only the sections a folder actually uses.

## Requirements

### Requirement: Toggleable section set

The system SHALL expose visibility control for these sections.

Session card:
- built-in subcards and lines: `openspec` (OPENSPEC subcard), `openspec-badge` (OpenSpec phase / change / task-progress line, and the mobile attached-proposal chip), `git` (the header git row: worktree pill, branch, PR status, dirty / drift pill; there is no GIT subcard), `process`, `tags` (tags strip), `spawn` (the New session / New worktree session items of the desktop session actions menu, formerly the `+Session` / `+Worktree` buttons);
- plugin subcards: `kb`, `memory`, and `status` (the STATUS subcard as a whole), plus every section a loaded plugin declares in its manifest `cardSections` (for example `flows`, declared by the flows plugin; see `plugin-manifest-registries`);
- per-plugin entries: `badge-<pluginId>` for each plugin contributing to the session-card badge area, and `actionbar-<pluginId>` for each plugin contributing to the `session-card-action-bar` slot (rendered in the session actions menu's PLUGINS group).

Directory (folder) card: `folder-git`, `folder-banner`, `folder-openspec`, `folder-create`, `folder-ended`, and `pill-<pluginId>` for each plugin contributing a folder pill.

Per-plugin ids SHALL be formed from the contributing plugin's id and SHALL satisfy the section-id validation rule; a plugin whose derived id would be invalid SHALL NOT get a switch and its contribution SHALL stay visible.

Core SHALL NOT list a plugin-declared section id in `CARD_SECTION_IDS` or the client section meta. A stored value for a declared id SHALL be kept while its plugin is absent.

The context usage bar SHALL NOT be part of this set; it remains governed by the existing display preference.

#### Scenario: Context usage bar is not duplicated
- **WHEN** the Session cards settings page renders
- **THEN** no Show/Hide control for the context usage bar SHALL render
- **AND** a link to the display preference that governs it SHALL render

#### Scenario: Per-plugin badge switch
- **GIVEN** the automation and goal plugins both contribute session-card badges
- **WHEN** the user hides `badge-automation` globally
- **THEN** automation badges SHALL NOT render on any session card
- **AND** goal badges SHALL still render

#### Scenario: Hide the automations folder pill
- **GIVEN** the automation plugin contributes a folder pill
- **WHEN** the user hides `pill-automation` for folder `/a`
- **THEN** the Automations pill SHALL NOT render on `/a`'s directory card
- **AND** the other folder pills on `/a` SHALL still render

#### Scenario: Hiding spawn removes the spawn menu items
- **GIVEN** `spawn` is hidden for folder `/a`
- **WHEN** the session actions menu opens for a session in `/a`
- **THEN** neither New session nor New worktree session SHALL render
- **AND** Fork and Resume SHALL be unaffected

#### Scenario: Hiding git removes the header git row
- **GIVEN** `git` is hidden for folder `/a`
- **AND** a worktree session in `/a` has `gitBranch` set and `cwdMissing: true`
- **WHEN** a desktop card renders that session
- **THEN** no `[data-testid="worktree-pill"]`, branch text, `[data-testid="worktree-pr-segment"]` or `[data-testid="git-dirty-pill"]` SHALL render on the card
- **AND** `[data-testid="cwd-gone-pill"]` SHALL still render in the title row

#### Scenario: Flows switch follows the flows plugin
- **GIVEN** the flows plugin is loaded and declares section `flows`
- **WHEN** the Session cards settings page renders
- **THEN** a `flows` switch SHALL render
- **AND** with the flows plugin absent no `flows` switch SHALL render and a stored `flows` value SHALL be unchanged

### Requirement: Visibility resolution order

The effective visibility of a section SHALL resolve as: focus profile value (only while Focus mode is on, and only if the profile sets it) → folder override (if set) → global default (if set) → legacy parent value (if the id has a parent and the parent resolves through folder override or global default) → visible.

Legacy parents: `openspec-badge` → `openspec`; every `badge-<pluginId>` → `status`. Session-card sections resolve against the session's group folder; directory-card sections resolve against the folder the card represents.

A section resolved as visible SHALL still auto-hide when it has no content, as it does today. A section resolved as hidden SHALL NOT render, regardless of content, except for the PROCESS safety chip and the folder banner safety chip.

#### Scenario: No preferences at all
- **GIVEN** no global defaults, no folder overrides and Focus mode off
- **WHEN** a session card or directory card renders
- **THEN** every section SHALL render exactly as before this change, except that the tags strip SHALL NOT repeat the OpenSpec phase

#### Scenario: Global hide applies to folders without override
- **GIVEN** global default `flows = hidden` and folder `/a` has no override for `flows`
- **WHEN** a session in `/a` with an active flow renders
- **THEN** the FLOWS subcard SHALL NOT render

#### Scenario: Folder override beats global
- **GIVEN** global default `git = hidden` and folder `/a` override `git = visible`
- **WHEN** a session in `/a` renders
- **THEN** the header git row SHALL render (subject to its own render gate)

#### Scenario: Visible but empty still hides
- **GIVEN** `memory` resolves visible and no plugin claims the memory slot
- **WHEN** a session card renders
- **THEN** no MEMORY subcard SHALL render

#### Scenario: Legacy parent preserved
- **GIVEN** a stored global `openspec = hidden` written before this change and no value for `openspec-badge`
- **WHEN** a session with an OpenSpec phase renders
- **THEN** neither the OPENSPEC subcard nor the OpenSpec badge line SHALL render

#### Scenario: Child overrides parent
- **GIVEN** global `openspec = hidden` and global `openspec-badge = visible`
- **WHEN** a session with an attached change renders
- **THEN** the OpenSpec badge line SHALL render
- **AND** the OPENSPEC subcard SHALL NOT render

#### Scenario: Focus profile beats folder override
- **GIVEN** Focus mode on with profile `git = hidden` and folder `/a` override `git = visible`
- **WHEN** a session in `/a` renders
- **THEN** the header git row SHALL NOT render

### Requirement: Worktree sessions resolve against their group folder

For a session in a git worktree, folder overrides SHALL be looked up by the folder the session is grouped under (the worktree's main checkout path), not the worktree's own cwd.

#### Scenario: Worktree follows main checkout
- **GIVEN** folder `/repo` override `openspec = hidden`
- **AND** a session whose cwd is `/repo/.worktrees/feat` with main path `/repo`
- **WHEN** that session's card renders
- **THEN** the OPENSPEC subcard SHALL NOT render

### Requirement: Server-side persistence and sync

Global defaults and folder overrides SHALL persist in the dashboard preferences file and survive server restarts. Folder keys SHALL be canonicalized with the same folder-key rule used for collapsed folders. Every change SHALL be broadcast as a full snapshot to all connected browsers, and a snapshot SHALL be sent on every browser connect, including when no preference exists (an empty snapshot), so a reconnecting browser replaces stale state. Setting a value to "inherit" SHALL remove the key; a folder with no remaining keys SHALL be removed. Unknown section ids already stored SHALL be preserved on write.

#### Scenario: Change syncs to another browser
- **GIVEN** two browsers connected
- **WHEN** browser A hides `git` for folder `/a`
- **THEN** browser B's cards in `/a` SHALL stop rendering the header git row without reload

#### Scenario: Survives restart
- **GIVEN** folder `/a` override `process = hidden`
- **WHEN** the server restarts and a browser reconnects
- **THEN** the browser SHALL receive the override and cards in `/a` SHALL hide PROCESS

#### Scenario: Reset folder
- **WHEN** the user resets folder `/a` to global
- **THEN** the stored preferences SHALL contain no entry for `/a`

### Requirement: Input validation

The server SHALL reject a visibility message whose section id is not 1–64 characters of `[a-z0-9-]`, whose value is not `true`, `false` or `null`, or whose path is empty. The server SHALL cap stored folder entries (at least 1000) and per-map keys (at least 64) and SHALL reject writes past the cap without mutating state.

#### Scenario: Malformed section id rejected
- **WHEN** a browser sends a visibility message with section id `../x`
- **THEN** preferences SHALL NOT change and no broadcast SHALL occur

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

### Requirement: PROCESS safety chip

When `process` resolves hidden and the session has at least one background process, the card SHALL render a compact warning chip stating the background process count. Activating it SHALL open the process list for that session.

#### Scenario: Hidden PROCESS with running background process
- **GIVEN** `process` hidden for `/a`
- **AND** a session in `/a` has 1 background process
- **WHEN** its card renders
- **THEN** no PROCESS subcard SHALL render
- **AND** a warning chip reading 1 background process SHALL render

#### Scenario: Hidden PROCESS, nothing running
- **GIVEN** `process` hidden and no background processes
- **WHEN** the card renders
- **THEN** no PROCESS subcard and no warning chip SHALL render

### Requirement: Directory card blocks honor visibility

Each expanded directory card SHALL omit every block whose section resolves hidden for that folder: `folder-git` (branch / dirty row; the group-by chip on that row SHALL still render), `folder-banner`, `folder-openspec`, each `pill-<pluginId>`, `folder-create` (the CREATE divider, the spawn buttons, and the SESSIONS divider), and `folder-ended`. The folder header (name, status, actions menu) and the session cards SHALL always render. Hidden blocks SHALL leave no empty grid cells or dividers.

#### Scenario: Minimal directory card
- **GIVEN** every directory-card section hidden for `/a`, and `/a` needs no setup
- **WHEN** `/a` is expanded
- **THEN** only the folder header and `/a`'s session cards SHALL render

#### Scenario: Ended row hidden
- **GIVEN** `folder-ended` hidden for `/a` and `/a` has ended sessions
- **WHEN** `/a` renders
- **THEN** no ended-sessions expander SHALL render for `/a`

### Requirement: Folder banner safety chip

When `folder-banner` resolves hidden and the folder is in a state that would show the setup / initialize / re-trust / failure banner, the directory card SHALL render a compact warning chip naming the state, EXCEPT while Focus mode is on, when the compact chip SHALL NOT render for any state. Outside Focus mode, activating a chip SHALL reveal the full banner for that folder until the folder leaves that state.

#### Scenario: Hidden banner, folder blocked
- **GIVEN** `folder-banner` hidden, Focus mode off, and folder `/a` requires re-trust
- **WHEN** `/a` renders
- **THEN** a compact warning chip SHALL render instead of the banner
- **AND** activating the chip SHALL show the full banner

#### Scenario: Hidden banner, folder healthy
- **GIVEN** `folder-banner` hidden and folder `/a` needs no action
- **WHEN** `/a` renders
- **THEN** neither banner nor chip SHALL render

#### Scenario: Focus mode hides every chip rung
- **GIVEN** Focus mode is on and folder `/a` is in the `init-needed`, `setup`, `retrust`, `failed` or `running` state
- **WHEN** `/a` renders, collapsed, compact or expanded with `folder-banner` hidden
- **THEN** no compact chip SHALL render for `/a`

#### Scenario: Outside Focus the chip is unchanged
- **GIVEN** Focus mode is off, `folder-banner` hidden, and folder `/a` has a trusted init hook that has not run
- **WHEN** `/a` renders
- **THEN** the compact chip naming the state SHALL render exactly as before

#### Scenario: Focus with the banner shown is unaffected
- **GIVEN** Focus mode is on, the focus profile shows `folder-banner`, and folder `/a` requires re-trust
- **WHEN** `/a` renders expanded
- **THEN** the full banner SHALL render for `/a`

### Requirement: OpenSpec phase shown once

The session card tags strip SHALL render only user tags; the OpenSpec phase SHALL be shown only by the `openspec-badge` line.

#### Scenario: Phase without tags
- **GIVEN** a session with an OpenSpec phase and no user tags, `openspec-badge` and `tags` visible
- **WHEN** its card renders
- **THEN** the phase SHALL appear once, in the OpenSpec badge line
- **AND** no tags strip SHALL render

#### Scenario: Hiding OpenSpec removes the phase entirely
- **GIVEN** `openspec` and `openspec-badge` hidden and `tags` visible
- **WHEN** a session with an OpenSpec phase and one user tag renders
- **THEN** the tags strip SHALL show the user tag only

### Requirement: Session cards page shows a live preview

The Session cards page SHALL show a "Live preview" in Settings and in Folder settings, laid out by the width the page itself gets (not by the window width):
- **wide page** (1000 px and wider): the preview SHALL sit beside the rows at full card scale;
- **medium page** (780 px up to but excluding 1000 px): the preview SHALL sit beside the rows at a smaller scale than a real card;
- **narrow page** (below 780 px): the preview SHALL sit above the rows in a collapsible "Live preview" section.

When the preview sits beside the rows, the rows column SHALL be at least as wide as the preview column, the preview SHALL never sit beside the rows while the page is narrower than 780 px, and the collapse control SHALL never show while the page is 780 px or wider. Beside the rows the preview SHALL stay in view while the rows scroll, SHALL have an opaque background, SHALL never be taller than the visible scroll area (its own content scrolls instead), and SHALL NOT cover any row, label, help icon or switch at any page width. It SHALL render the real folder card with one live session card plus ended sessions (so the folder's ended-sessions part shows), filled with example data, labelled "Global · example data" (Normal tab), "Focus mode · example data" (Focus mode tab) or "As in <folder> · example data" (Folder settings). The preview SHALL follow the visibility of the selected tab including unsaved draft changes: the Normal tab and the Folder settings page with Focus treated as off, the Focus mode tab with Focus treated as on using the tab's profile draft and the Normal tab's draft for rows that follow Normal. It SHALL update on every change and SHALL NOT be interactive.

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

#### Scenario: Wide folder page shows a full-size preview

- **GIVEN** a 1600 px window with Folder settings open on Session cards (page about 1072 px wide)
- **WHEN** the page renders
- **THEN** the preview SHALL sit beside the rows at full card scale
- **AND** the rows column SHALL be at least as wide as the preview column

#### Scenario: Preview sits beside the rows

- **GIVEN** the global Session cards page in the 880 px Settings column (page about 816 px wide)
- **WHEN** the page renders
- **THEN** the preview SHALL sit beside the rows at a smaller scale than a real card

#### Scenario: Narrow page stacks the preview whatever the window width

- **GIVEN** a window wider than 1024 px whose Session cards page is under 780 px wide
- **WHEN** the page renders
- **THEN** the preview SHALL sit above the rows in a collapsible "Live preview" section

#### Scenario: Settings at a 1024 px window stacks the preview

- **GIVEN** a 1024 px window with Settings › Session cards open (page about 702 px wide)
- **WHEN** the page renders
- **THEN** the preview SHALL sit above the rows in a collapsible "Live preview" section

#### Scenario: Collapsed preview reappears when the page widens

- **GIVEN** a narrow page with "Live preview" collapsed
- **WHEN** the page widens to 780 px or more
- **THEN** the preview SHALL be shown beside the rows with no collapse control

#### Scenario: Preview collapses on a narrow window

- **GIVEN** a narrow page (below 780 px, whatever the window width)
- **WHEN** the user collapses "Live preview"
- **THEN** the preview SHALL be hidden and the rows SHALL stay visible

#### Scenario: Preview never covers a row (#1326)

- **GIVEN** the Session cards page at a window width of 900, 1023, 1024, 1060 or 1600 px, in Settings or in Folder settings
- **WHEN** the user scrolls each row switch into view in turn, down to the last row
- **THEN** no row switch SHALL have the preview as the topmost element at its own centre point
- **AND** the preview SHALL be no taller than the visible scroll area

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

### Requirement: Every visibility row changes the preview

The core rows SHALL be the 16 ids of `CARD_SECTION_IDS` (`packages/shared/src/card-sections.ts`), plus an add-on row (e.g. `flows`) while its add-on is installed. The example data SHALL cover every row whose part is drawn on the card, so the preview with only that row off SHALL differ from the all-on preview. A row whose part is not drawn on the card (e.g. `spawn`, menu-only) is exempt.

#### Scenario: One render per row differs

- **GIVEN** the preview rendered with every row on
- **WHEN** it is rendered once per `CARD_SECTION_IDS` id (except menu-only rows such as `spawn`), and once per shown add-on row, with only that row off
- **THEN** each of those renders SHALL differ from the all-on render

#### Scenario: Installed add-on row changes the preview

- **GIVEN** the `flows` add-on is installed, so the page shows its row
- **WHEN** the user switches that row off
- **THEN** the preview SHALL stop showing the flows part

#### Scenario: Running processes row hides its part

- **WHEN** the user switches "Running processes" off
- **THEN** the preview's session card SHALL stop showing its processes part

### Requirement: Every visibility row has a help tip

Every visibility row on the Session cards page SHALL carry a "?" help tip describing what it controls, including rows exempt from changing the preview.

#### Scenario: Every row has a help tip

- **GIVEN** the Session cards page
- **WHEN** the user opens the "?" help tip of any visibility row, including `spawn`
- **THEN** the tip SHALL describe what the row controls

### Requirement: A child row changes the preview while its parent is on

A child row (e.g. `openspec-badge`, whose pref inherits from `openspec` via `parentOf` in `packages/shared/src/card-sections.ts`) SHALL change the preview when switched off while its parent row is on. While the parent is off, the child's part is already hidden.

#### Scenario: Child row off with parent on

- **GIVEN** the `openspec` row is on
- **WHEN** the user switches the `openspec-badge` row off
- **THEN** the preview SHALL stop showing the OpenSpec badge and SHALL differ from the all-on render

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
