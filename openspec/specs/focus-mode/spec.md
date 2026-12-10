# focus-mode Specification

## Purpose
Gives users a one-click, minimalist Focus mode that hides distracting blocks and effects across the sidebar via a non-destructive overlay profile, synced to every browser.

## Requirements

### Requirement: Focus mode state and sync

The system SHALL persist, in the dashboard preferences file, a Focus state consisting of `enabled` (boolean, default off) and an optional focus profile. The state SHALL be broadcast to every connected browser on every change and sent on browser connect, as part of the card-section snapshot. Older clients that do not understand the Focus state SHALL keep working with their normal preferences.

#### Scenario: Toggle syncs to another browser
- **GIVEN** two browsers connected and Focus mode off
- **WHEN** browser A turns Focus mode on
- **THEN** browser B SHALL apply Focus mode without reload

#### Scenario: Survives restart
- **GIVEN** Focus mode on
- **WHEN** the server restarts and a browser reconnects
- **THEN** the browser SHALL receive Focus mode on and render accordingly

### Requirement: Focus profile overlay

The focus profile SHALL be a sparse map of section / effect id → visible (boolean) plus an optional `folderListMode`. While Focus mode is on, every id the profile sets SHALL take precedence over folder overrides and global defaults, and a profile `folderListMode` SHALL take precedence over the configured folder list mode. Ids the profile does not set SHALL resolve normally. Turning Focus mode on or off SHALL NOT modify global defaults, folder overrides, effect settings or the configured folder list mode.

#### Scenario: Off restores the normal setup
- **GIVEN** folder `/a` override `git = visible`, global `flows = visible`, and a profile hiding `git` and `flows`
- **WHEN** the user turns Focus mode on and then off
- **THEN** while on, GIT and FLOWS SHALL NOT render in `/a`
- **AND** after turning off, `/a`'s stored override and the global value SHALL be unchanged and GIT and FLOWS SHALL render again

#### Scenario: Unset id falls through
- **GIVEN** Focus mode on and a profile that does not mention `process`
- **WHEN** global `process = visible`
- **THEN** the PROCESS subcard SHALL render (subject to its empty rule)

#### Scenario: Profile switches folder list mode
- **GIVEN** configured folder list mode `classic` and a profile with `folderListMode = accordion`
- **WHEN** Focus mode is on
- **THEN** the sidebar SHALL behave in accordion mode
- **AND** the configured setting SHALL still read `classic`

### Requirement: Built-in default focus profile

When no focus profile is stored, Focus mode SHALL apply a built-in minimalist profile that hides every optional session-card block (`openspec`, `openspec-badge`, `git`, `tags`, `spawn`, `kb`, `status`, `memory`, every plugin-declared card section such as `flows`, and every per-plugin badge and action-bar entry), every directory-card block (`folder-git`, `folder-banner`, `folder-openspec`, `folder-create`, `folder-ended`, every per-plugin pill), both visual effects, and sets `folderListMode = accordion`. The PROCESS subcard SHALL remain governed by normal resolution. A `Reset to default` action SHALL delete the stored profile.

#### Scenario: Minimal sidebar out of the box
- **GIVEN** no stored focus profile
- **WHEN** the user turns Focus mode on
- **THEN** directory cards SHALL show only their header and session cards
- **AND** session cards SHALL show no subcards other than PROCESS when it has content
- **AND** card status gradients and the selected glow ring SHALL NOT animate

#### Scenario: Safety cues survive
- **GIVEN** Focus mode on with the built-in profile
- **WHEN** a folder requires re-trust and a session with `process` hidden has a background process
- **THEN** the PROCESS safety chip SHALL render
- **AND** the folder banner compact chip SHALL NOT render (Focus is an explicit opt-in to a minimal sidebar; see `session-card-section-visibility`)

#### Scenario: Plugin-declared section is hidden by the built-in profile
- **GIVEN** no stored focus profile and the flows plugin loaded with its declared section `flows`
- **WHEN** the user turns Focus mode on
- **THEN** the FLOWS subcard SHALL NOT render
- **AND** the core default profile constant SHALL NOT name `flows`

### Requirement: Save current as focus profile

The global Session cards page's Focus mode tab SHALL edit the focus profile with one on/off switch per offered section and effect id (on = Show, off = Hide, no Not set state; the same switch as the Normal tab), plus the folder list mode (Classic / Accordion). Each row SHALL show the value the id has while Focus is on; a row the profile does not set SHALL show the value it falls through to, marked as following Normal. Only rows the user changes SHALL be written; the first write while the built-in profile is in use SHALL first copy the built-in profile's explicit values. The tab SHALL offer `Copy from Normal` (every offered id set to its Focus-off, no-folder value, plus the configured folder list mode) and `Reset to default` (deletes the stored profile). Changes persist on Save. Editing or saving SHALL NOT turn Focus mode on or off.

#### Scenario: Capture current globals
- **GIVEN** global `git = hidden`, `flows = visible` and folder list mode `classic`
- **WHEN** the user chooses `Copy from Normal` on the Focus mode tab and saves
- **THEN** the stored profile SHALL contain `git = hidden`, `flows = visible` and `folderListMode = classic`

#### Scenario: Parent-derived value captured explicitly
- **GIVEN** global `openspec = hidden` and no global value for `openspec-badge`
- **WHEN** the user chooses `Copy from Normal` and saves
- **THEN** the stored profile SHALL contain `openspec-badge = hidden`

#### Scenario: Edit one profile row
- **GIVEN** a stored custom profile that does not set `process`
- **WHEN** the user sets the Focus tab row `badge-automation` to `Show` and saves
- **THEN** the stored profile SHALL contain `badge-automation = visible` and no other key SHALL change
- **AND** `process` SHALL still be unset in the profile

#### Scenario: First edit copies the built-in profile
- **GIVEN** no stored profile (built-in in use)
- **WHEN** the user sets the row `badge-goal` to `Show` and saves
- **THEN** a custom profile SHALL be stored that equals the built-in profile's explicit values for every offered id, with `badge-goal = visible`, and `folderListMode = accordion`
- **AND** `process` SHALL be unset in the stored profile

#### Scenario: Built-in values pre-fill the tab
- **GIVEN** no stored profile (built-in in use) and global `process` visible
- **WHEN** the Focus mode tab renders
- **THEN** every built-in-hidden row (e.g. `git`, `folder-banner`, a per-plugin pill) SHALL read `Hide`, the folder list mode SHALL read `Accordion`, and `process` SHALL read `Show` marked as following Normal
- **AND** no row SHALL offer a `Not set` choice

#### Scenario: Editing never toggles Focus
- **GIVEN** Focus mode off
- **WHEN** the user edits rows on the Focus mode tab and saves, then edits again and discards
- **THEN** Focus mode SHALL stay off and the sidebar SHALL NOT change

#### Scenario: Reset to default
- **GIVEN** a stored custom profile
- **WHEN** the user chooses `Reset to default` and saves
- **THEN** no profile SHALL be stored and the rows SHALL show the built-in values

### Requirement: Focus notice on settings pages

While Focus mode is on, the Normal tab of the global Session cards page and the directory Session cards page SHALL show, above the rows (not inside a collapsed section), a notice stating that Focus is on and overrides these rows, with a `Turn off Focus` action. On the global page the notice SHALL also link to the Focus mode tab.

#### Scenario: Notice explains a muted change
- **GIVEN** Focus mode on with the built-in profile
- **WHEN** the user opens the Normal tab of the global Session cards page
- **THEN** a notice stating Focus is on SHALL render above the rows, with a `Turn off Focus` action and an `Edit Focus profile` link
- **AND** activating `Turn off Focus` SHALL turn Focus mode off
- **AND** activating the link SHALL select the Focus mode tab

#### Scenario: No notice when off
- **GIVEN** Focus mode off
- **WHEN** any of those settings pages renders
- **THEN** no Focus notice SHALL render

#### Scenario: No notice on the Focus tab
- **GIVEN** Focus mode on
- **WHEN** the Focus mode tab renders
- **THEN** the override notice SHALL NOT render

### Requirement: Focus toggle entry points

Focus mode SHALL be toggleable from a control in the sidebar header and from Settings › Sessions › Session list. The sidebar control SHALL be a keyboard-operable toggle button exposing its pressed state to assistive technology, and SHALL be visibly marked while Focus mode is on. Settings › Sessions › Session list SHALL show, as its Focus controls, only the Focus mode switch and an `Edit Focus profile` link that opens the Focus mode tab of the global Session cards page; it SHALL NOT show a profile overflow menu or a per-row profile editor. Its other rows are unchanged.

#### Scenario: Sidebar toggle
- **WHEN** the user activates the sidebar Focus control with Enter or Space
- **THEN** Focus mode SHALL toggle
- **AND** the control SHALL report its pressed state

#### Scenario: Session list links to the Focus tab
- **WHEN** the user activates `Edit Focus profile` in Settings › Sessions › Session list
- **THEN** Settings SHALL show Workspace › Session cards with the Focus mode tab selected
- **AND** Focus mode SHALL NOT change

#### Scenario: Profile reachable while Focus is off
- **GIVEN** Focus mode off
- **WHEN** Settings › Sessions › Session list renders
- **THEN** the `Edit Focus profile` link SHALL be enabled

### Requirement: Focus state validation

The server SHALL reject a Focus message whose `enabled` is not a boolean, whose profile contains an id failing the section-id rule, a value other than boolean, a `folderListMode` other than `classic` / `accordion`, or more than 256 profile keys — without mutating state and without broadcasting.

#### Scenario: Malformed profile rejected
- **WHEN** a browser sends a focus profile containing id `../x`
- **THEN** the stored Focus state SHALL NOT change and no broadcast SHALL occur
