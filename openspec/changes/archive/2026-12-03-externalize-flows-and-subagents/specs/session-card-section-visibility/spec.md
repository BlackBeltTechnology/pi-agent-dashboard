# Spec Delta

## MODIFIED Requirements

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
