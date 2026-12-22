# Spec Delta

## ADDED Requirements

### Requirement: Focus mode has its own sidebar design

While Focus mode is on, the sidebar SHALL render the Focus design: session rows (`focus-session-row`), folder sections (`focus-folder-section`), the filter row (`focus-sidebar-header`) and the "Waiting on you" list (`focus-waiting-list`), on desktop and phone. While Focus mode is off, the sidebar SHALL render the standard design, and nothing of the Focus design SHALL show.

Requirements of other capabilities that say how a part of the sidebar looks, where it sits, or in which element it renders describe the standard design. While Focus mode is on, the `focus-*` capability that describes the same part SHALL apply in their place. What a `focus-*` requirement says SHALL win over any other requirement about the sidebar that it contradicts. Everything it does not mention SHALL hold in both designs: what a control does, when it is offered or refused, what it sends, which sessions and folders are listed, and its `data-testid`, `data-card-part` and `data-tour` hooks.

#### Scenario: Focus off is the standard sidebar

- **GIVEN** Focus mode off
- **WHEN** the sidebar renders
- **THEN** session cards, folder cards, the filter row and the open-questions control SHALL be those of the standard design
- **AND** no "Waiting on you" list SHALL render

#### Scenario: Turning Focus on

- **GIVEN** Focus mode off
- **WHEN** the user activates the Focus control
- **THEN** rows, folders, the filter row and "Waiting on you" SHALL switch together, without a mix of both designs at any moment

#### Scenario: A control keeps its hook

- **WHEN** a control exists in both designs, such as Archive or the folder actions menu
- **THEN** it SHALL carry the same `data-testid` in both

### Requirement: Switching Focus keeps the user's place

Turning Focus mode on or off SHALL keep the selected session, the search texts, the active filters, and the folded state of folders, workspaces and lanes. The selected session SHALL be in view afterwards when it was in view before. The Focus control SHALL be at the same position of the header in both designs, and SHALL keep keyboard focus.

When another browser changes Focus mode or its profile while a dialog, popover or menu is open here or a field in the sidebar has focus, everything the Focus state controls SHALL stay as it is, so nothing closes: design, list mode, section visibility and effects. It SHALL change as soon as that has ended. The Focus control and Settings SHALL show the new state at once, and using either here SHALL always take effect immediately. The open-questions panel is no reason to wait, because "Waiting on you" shows the same entries.

#### Scenario: Toggle twice without moving the pointer

- **WHEN** the user clicks the Focus control twice without moving the pointer
- **THEN** Focus mode SHALL be on after the first click and off after the second

#### Scenario: Another browser toggles while the user types

- **GIVEN** the user is typing a new name for a listed session
- **WHEN** Focus mode is turned on from another browser
- **THEN** the rename SHALL stay open with the typed text and the sidebar SHALL NOT change
- **AND** once the rename ends, the Focus design SHALL show

#### Scenario: Another browser toggles while a plugin dialog is open

- **GIVEN** the Create goal dialog of a folder is open with text in it
- **WHEN** Focus mode is turned on from another browser
- **THEN** the dialog SHALL stay open with its text until the user closes it, also when a stored profile hides the Goals tile

#### Scenario: Save the Focus profile from a dialog

- **GIVEN** unsaved changes of the Focus mode tab and the dialog that asks about them when leaving Settings
- **WHEN** the user chooses to save and go
- **THEN** the save SHALL be confirmed and Settings SHALL close

#### Scenario: Search stays applied

- **GIVEN** a session search for `docs` and one selected tag
- **WHEN** Focus mode is turned on
- **THEN** both SHALL still apply, and the filter count SHALL include the tag

### Requirement: Focus design loads on demand

The code of the Focus design SHALL NOT be part of the entry chunk. While it loads after a switch, the design on screen SHALL stay, with its sections and effects. When the dashboard opens with Focus mode on, it SHALL NOT show a folder or session of the standard design first; a loading placeholder that is announced to assistive technology SHALL show until the Focus design is there. When loading fails, the standard design SHALL stay or render, with a message that offers to try again; the one automatic reload after an update of the dashboard MAY come first.

#### Scenario: Opened with Focus on

- **GIVEN** Focus mode is on
- **WHEN** the dashboard loads
- **THEN** no session card of the standard design SHALL show before the first Focus row, also in a browser that never opened the dashboard before

#### Scenario: Loading fails

- **GIVEN** Focus mode is off and the server cannot be reached for new files
- **WHEN** the user turns Focus mode on
- **THEN** the standard sidebar SHALL stay usable and a message SHALL offer to try again

### Requirement: Focus shows every part by default

When no focus profile is stored, Focus mode SHALL apply a built-in profile that turns both visual effects off, sets `folderListMode = accordion`, and sets no other id, so that every section, including those that plugins declare or contribute, resolves as it does in normal mode. A `Reset to default` action SHALL delete the stored profile. A stored profile SHALL be applied unchanged, and the Focus mode tab SHALL say when it hides parts of the design, next to `Reset to default`.

#### Scenario: Full design out of the box

- **GIVEN** no stored focus profile and no section hidden in Settings
- **WHEN** the user turns Focus mode on
- **THEN** the active folder SHALL show its branch, OpenSpec line, plugin tiles and start buttons, and its rows their change name and tags
- **AND** no status gradient and no glow ring SHALL animate

#### Scenario: A section hidden for a folder stays hidden

- **GIVEN** no stored focus profile and folder `/a` with `pill-goal = hidden`
- **WHEN** Focus mode is on
- **THEN** no Goals tile SHALL render in `/a`

#### Scenario: Saved profile is kept

- **GIVEN** a stored focus profile that hides `git` and `tags`
- **WHEN** the dashboard is updated to the Focus design
- **THEN** Focus rows SHALL show neither a branch line nor tags

#### Scenario: Safety cues survive

- **GIVEN** Focus mode on and a profile that hides `process`
- **WHEN** a session has a background process
- **THEN** the PROCESS safety chip SHALL render

## MODIFIED Requirements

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
- **WHEN** the user switches the row `badge-goal` off and saves
- **THEN** a custom profile SHALL be stored that equals the built-in profile's explicit values for every offered id, with `badge-goal = hidden`, and `folderListMode = accordion`
- **AND** `process` SHALL be unset in the stored profile

#### Scenario: Built-in values pre-fill the tab
- **GIVEN** no stored profile (built-in in use) and global `process` visible
- **WHEN** the Focus mode tab renders
- **THEN** both effect rows SHALL read `Hide`, the folder list mode SHALL read `Accordion`, and every other row (e.g. `git`, `folder-banner`, `process`, a per-plugin pill) SHALL read its Normal value, marked as following Normal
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

While Focus mode is on, the Normal tab of the global Session cards page and the directory Session cards page SHALL show, above the rows (not inside a collapsed section), a notice stating that Focus is on, so the sidebar shows the Focus design and rows set in the Focus profile win over these, with a `Turn off Focus` action. On the global page the notice SHALL also link to the Focus mode tab.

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

## REMOVED Requirements

### Requirement: Built-in default focus profile

**Reason**: Focus is no longer today's cards with most parts hidden. It has its own compact design, which would be mostly invisible under that profile.
**Migration**: See "Focus shows every part by default". A stored profile keeps applying; users who want the sparse view hide sections on the Focus mode tab.
