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

The Session cards page SHALL show a "Live preview" beside the rows, at a smaller scale than a real card, in Settings and in Folder settings, staying in view while the rows scroll on wide screens. On a narrow window the preview SHALL sit above the rows in a collapsible "Live preview" section. It SHALL render the real folder card with one live session card plus ended sessions (so the folder's ended-sessions part shows), filled with example data, labelled "Global · example data" (Settings) or "As in <folder> · example data" (Folder settings). The preview SHALL follow the resolved visibility of the page's surface and update on every change, and SHALL NOT be interactive.

#### Scenario: Preview follows a switch

- **GIVEN** the global Session cards page
- **WHEN** the user switches "Git row" off in the Folder card group
- **THEN** the preview's folder card SHALL stop showing its branch

#### Scenario: Preview shows the folder's view

- **GIVEN** Folder settings for `pi-agent-dashboard` on Session cards
- **WHEN** the user sets "Git row" to Hide
- **THEN** the preview SHALL stop showing the branch, labelled "As in pi-agent-dashboard · example data"

#### Scenario: Preview sits beside the rows

- **GIVEN** a wide window
- **WHEN** the global Session cards page renders
- **THEN** the preview SHALL render beside the rows, not above them, narrower than the rows column

#### Scenario: Preview collapses on a narrow window

- **GIVEN** a narrow window
- **WHEN** the user collapses "Live preview"
- **THEN** the preview SHALL be hidden and the rows SHALL stay visible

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

Hovering a visibility row, or focusing it with the keyboard, SHALL outline in the preview the part that row controls; the outline SHALL clear when the pointer or focus leaves the row. Toggling a part off SHALL NOT by itself outline anything.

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
