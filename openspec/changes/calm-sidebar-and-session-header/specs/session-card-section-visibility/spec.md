# Spec Delta

## MODIFIED Requirements

### Requirement: OpenSpec phase shown once

The tags line SHALL render only user tags. The OpenSpec phase SHALL be shown only on the change line. The `openspec` section SHALL gate the change line of desktop rows and the documents and tasks lines. The `openspec-badge` section SHALL keep gating the phase: on the change line, or on a line of its own that names phase, change and task count when the change line is hidden or names another change.

#### Scenario: Phase without tags

- **GIVEN** a session with an OpenSpec phase and no user tags, `openspec-badge` and `tags` visible
- **WHEN** the session is selected
- **THEN** the phase SHALL appear once, on the line that names the change
- **AND** no tags line SHALL render

#### Scenario: Hiding OpenSpec removes the phase entirely

- **GIVEN** `openspec` and `openspec-badge` hidden and `tags` visible
- **WHEN** a session with an OpenSpec phase and one user tag renders
- **THEN** no change line SHALL render and the tags line SHALL show the user tag only

### Requirement: Toggleable section set

The system SHALL expose visibility control for these sections.

Session card:
- built-in subcards and lines: `openspec` (the change line of desktop rows, and the documents and tasks lines of the selected row), `openspec-badge` (the phase, the line of a detected change, and the change line of phone rows), `git` (branch and pull request lines, and the branch of a worktree row), `process`, `tags` (tags line), `spawn` (the New session / New worktree session items of the desktop session actions menu, formerly the `+Session` / `+Worktree` buttons);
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
- **WHEN** that session renders, selected or not
- **THEN** no branch, pull request or commit action SHALL render on its row
- **AND** `[data-testid="cwd-gone-pill"]` SHALL still render as a warning line

#### Scenario: Flows switch follows the flows plugin

- **GIVEN** the flows plugin is loaded and declares section `flows`
- **WHEN** the Session cards settings page renders
- **THEN** a `flows` switch SHALL render
- **AND** with the flows plugin absent no `flows` switch SHALL render and a stored `flows` value SHALL be unchanged

### Requirement: Directory card blocks honor visibility

Each expanded directory card SHALL omit every block whose section resolves hidden for that folder: `folder-git` (the branch line), `folder-banner`, `folder-openspec`, each `pill-<pluginId>`, `folder-create` (the start buttons), and `folder-ended` (the ended toggle). The folder header (name, status, actions menu) and the session cards SHALL always render. Hidden blocks SHALL leave no empty grid cells or dividers.

#### Scenario: Minimal directory card

- **GIVEN** every directory-card section hidden for `/a`, and `/a` needs no setup
- **WHEN** `/a` is expanded
- **THEN** only the folder header and `/a`'s session cards SHALL render

#### Scenario: Ended row hidden

- **GIVEN** `folder-ended` hidden for `/a` and `/a` has ended sessions
- **WHEN** `/a` renders
- **THEN** no ended-sessions expander SHALL render for `/a`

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
- **THEN** directory cards in the sidebar SHALL still render the start buttons
- **AND** after the user saves, no directory card SHALL render them

#### Scenario: Plain names replace ALL-CAPS labels

- **WHEN** the global Session cards page renders
- **THEN** the Card rows group SHALL list "OpenSpec change", "Git status" and "Running processes"
- **AND** no row label SHALL read `OPENSPEC`, `GIT` or `PROCESS`

#### Scenario: Old General link opens the page

- **WHEN** the user opens `/settings/general?scroll=card-sections-settings`
- **THEN** Settings SHALL show Workspace › Session cards

### Requirement: Visibility resolution order

The effective visibility of a section SHALL resolve as: focus profile value (only while Focus mode is on, and only if the profile sets it) → folder override (if set) → global default (if set) → legacy parent value (if the id has a parent and the parent resolves through folder override or global default) → visible, except the two effects (`fx-status-animation`, `fx-selected-glow`), which resolve to off (`card-visual-effects`).

Legacy parents: `openspec-badge` → `openspec`; every `badge-<pluginId>` → `status`. Session-card sections resolve against the session's group folder; directory-card sections resolve against the folder the card represents.

A section resolved as visible SHALL still auto-hide when it has no content, as it does today. A section resolved as hidden SHALL NOT render, regardless of content, except for the PROCESS safety chip and the folder banner safety chip.

#### Scenario: No preferences at all

- **GIVEN** no global defaults, no folder overrides and Focus mode off
- **WHEN** a session card or directory card renders
- **THEN** every section SHALL render and neither effect SHALL run

#### Scenario: Global hide applies to folders without override

- **GIVEN** global default `flows = hidden` and folder `/a` has no override for `flows`
- **WHEN** a session in `/a` with an active flow renders
- **THEN** the FLOWS subcard SHALL NOT render

#### Scenario: Folder override beats global

- **GIVEN** global default `git = hidden` and folder `/a` override `git = visible`
- **WHEN** a session in `/a` renders
- **THEN** its branch lines SHALL render (subject to their own render gate)

#### Scenario: Visible but empty still hides

- **GIVEN** `memory` resolves visible and no plugin claims the memory slot
- **WHEN** a session card renders
- **THEN** no MEMORY subcard SHALL render

#### Scenario: Legacy parent preserved

- **GIVEN** a stored global `openspec = hidden` written before this change and no value for `openspec-badge`
- **WHEN** a session with an OpenSpec phase renders
- **THEN** no OpenSpec line SHALL render

#### Scenario: Child overrides parent

- **GIVEN** global `openspec = hidden` and global `openspec-badge = visible`
- **WHEN** a session with an attached change renders
- **THEN** the phase line SHALL render with phase, change name and task count, whether or not the session is selected
- **AND** the documents and tasks lines SHALL NOT render

#### Scenario: Focus profile beats folder override

- **GIVEN** Focus mode on with profile `git = hidden` and folder `/a` override `git = visible`
- **WHEN** a session in `/a` renders
- **THEN** its branch lines SHALL NOT render

### Requirement: Session cards page shows a live preview

The Session cards page SHALL show a "Live preview" in Settings and in Folder settings, laid out by the width the page itself gets (not by the window width):
- **wide page** (1000 px and wider): the preview SHALL sit beside the rows at full card scale;
- **medium page** (780 px up to but excluding 1000 px): the preview SHALL sit beside the rows at a smaller scale than a real card;
- **narrow page** (below 780 px): the preview SHALL sit above the rows in a collapsible "Live preview" section.

When the preview sits beside the rows, the rows column SHALL be at least as wide as the preview column, the preview SHALL never sit beside the rows while the page is narrower than 780 px, and the collapse control SHALL never show while the page is 780 px or wider. Beside the rows the preview SHALL stay in view while the rows scroll, SHALL have an opaque background, SHALL never be taller than the visible scroll area (its own content scrolls instead), and SHALL NOT cover any row, label, help icon or switch at any page width. It SHALL render the real folder card with one selected live session, one live session with a change that is not selected, plus ended sessions (so the folder's ended-sessions part shows), filled with example data, labelled "Global · example data" (Normal tab), "Focus mode · example data" (Focus mode tab) or "As in <folder> · example data" (Folder settings). The preview SHALL follow the visibility of the selected tab including unsaved draft changes: the Normal tab and the Folder settings page with Focus treated as off, the Focus mode tab with Focus treated as on using the tab's profile draft and the Normal tab's draft for rows that follow Normal. It SHALL update on every change and SHALL NOT be interactive. It SHALL show example data only: neither the sidebar header nor "Waiting on you" SHALL render in it.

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
