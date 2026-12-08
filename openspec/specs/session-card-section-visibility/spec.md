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

### Requirement: Directory Settings "Session cards" page

The directory settings page SHALL include a `Session cards` page (URL page id `cards`) listing each toggleable section with a tri-state control `Global (<inherited value>)` / `Show` / `Hide` (the inherited value is what the row resolves to without its own folder override), grouped as session-card built-in sections, session-card plugin sections, card lines, directory-card sections, and directory-card plugin pills. Overridden rows SHALL be marked. The override summary strip SHALL state that unset sections follow the global defaults and SHALL offer an `Edit global defaults` control that navigates to Settings › General and scrolls the global `Session card sections` block (`data-testid="card-sections-settings"`, a stable anchor) into view; the control SHALL push a history entry, so browser Back returns to the folder page. A `Reset to global` control SHALL be enabled only when the folder has at least one override. Plugin rows (including per-plugin badge, action-bar and pill rows) SHALL render only when an installed plugin contributes to that area. The OPENSPEC and `folder-openspec` rows SHALL state that hiding does not disable OpenSpec and link to the folder's OpenSpec opt-out. A child row whose value is inherited from its legacy parent SHALL show the inherited value in its `Global (…)` label.

#### Scenario: Tri-state writes sparse override
- **GIVEN** global `tags` visible
- **WHEN** the user selects `Hide` on the `tags` row for `/a`, then selects `Global`
- **THEN** after the first action `/a` SHALL store `tags = hidden`
- **AND** after the second action `/a` SHALL store no `tags` key

#### Scenario: Plugin row absent without plugin
- **GIVEN** no plugin contributes to the memory section
- **WHEN** the Session cards page renders
- **THEN** no MEMORY row SHALL render

#### Scenario: Directory-card rows listed
- **GIVEN** the automation plugin contributes a folder pill
- **WHEN** the Session cards page renders for `/a`
- **THEN** a Directory card group SHALL list git row, setup banner, OpenSpec pill, Create buttons, ended row and an Automations pill row

#### Scenario: Folder page points to the global defaults
- **GIVEN** the Session cards page for `/a`
- **WHEN** the user activates `Edit global defaults`
- **THEN** the app SHALL navigate to Settings › General with the `Session card sections` block scrolled into view
- **AND** browser Back SHALL return to `/a`'s Session cards page

#### Scenario: Inherit option names the global source
- **GIVEN** global `git` hidden and no `/a` override for `git`
- **WHEN** the Session cards page for `/a` renders
- **THEN** the GIT row's inherit option SHALL read `Global (Hide)`

### Requirement: Global defaults in Settings

Global settings SHALL include a `Session card sections` block (root `data-testid="card-sections-settings"`, the stable deep-link target of the folder page's `Edit global defaults` control) with one on/off switch per toggleable section — session-card sections, per-plugin entries, and directory-card sections, grouped the same way as the directory page — each showing the number of folders that override that section.

#### Scenario: Override count shown
- **GIVEN** folders `/a` and `/b` override `flows`
- **WHEN** the global block renders
- **THEN** the FLOWS row SHALL indicate 2 folder overrides

#### Scenario: Directory-card switch applies everywhere
- **GIVEN** no folder overrides `folder-create`
- **WHEN** the user switches `folder-create` off in the global block
- **THEN** no directory card SHALL render the CREATE divider or its spawn buttons

### Requirement: Inline legend menu

Subcard legend titles on the desktop session card SHALL NOT carry an options control. Section visibility SHALL instead be reachable from the session actions menu's VIEW group:
- **Card sections…** navigates to the Session cards page of the session's group folder (`gitWorktree.mainPath` for worktree sessions, per "Worktree sessions resolve against their group folder"). The per-folder Global/Show/Hide controls live there, and its `Edit global defaults` control leads to the global defaults, which replace the former legend action "Hide everywhere".

The item SHALL NOT trigger card selection. The per-folder and global controls keep their semantics; only the inherit option's label changes (`Global (…)`). The former legend menu's immediate hide with an Undo toast is retired; changes are made, and reverted, on those pages.

#### Scenario: Hide in folder with undo
- **GIVEN** a session card in `/a` showing the header git row
- **WHEN** the user activates **Card sections…** in that session's actions menu and sets GIT to Hide for `/a`
- **THEN** the git row SHALL disappear from every card in `/a`
- **AND** setting GIT back to Global on that page SHALL restore `/a`'s previous `git` value

#### Scenario: Menu reachable by keyboard
- **WHEN** a desktop session card has keyboard focus and the user presses Shift+F10
- **THEN** the session actions menu SHALL open
- **AND** **Card sections…** SHALL be reachable with the arrow keys and activatable with Enter

#### Scenario: Legend titles have no options control
- **WHEN** a desktop session card renders its OPENSPEC subcard
- **THEN** neither legend SHALL render an options button

#### Scenario: Hide everywhere is reachable through defaults
- **WHEN** the user activates **Card sections…** in a session's actions menu, then `Edit global defaults`, and hides GIT globally
- **THEN** the git row SHALL disappear from every session card that has no folder override showing it

#### Scenario: Card sections reachable from the menu
- **GIVEN** a session card in `/a`
- **WHEN** the user activates **Card sections…** in that session's actions menu
- **THEN** the app SHALL navigate to `/a`'s Session cards page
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
