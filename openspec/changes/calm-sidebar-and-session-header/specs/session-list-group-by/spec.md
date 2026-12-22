# Spec Delta

## ADDED Requirements

### Requirement: Lane headings show the grouping

No grouping chip SHALL render in a folder. While lanes render, their headings show that the folder is grouped. The mode SHALL be read and changed in Folder settings › Session cards, which the first item of the folder actions menu opens; the menu itself SHALL gain no grouping item.

#### Scenario: Grouped folder

- **WHEN** a folder in Status mode has sessions in two lanes
- **THEN** both lane headings SHALL render and no chip SHALL render

#### Scenario: Change the mode

- **WHEN** the user opens Folder settings from the folder actions menu and goes to Session cards
- **THEN** the "Group sessions by" control SHALL show the mode and whether it is the default

### Requirement: Lane heading is one plain line

A lane heading SHALL show the lane's shape, label, count and fold control on one line, without a rail or a box. Session rows in lanes SHALL line up with rows in an ungrouped list.

#### Scenario: Grouped and ungrouped rows align

- **WHEN** one folder is grouped and another is not
- **THEN** the session names of both SHALL start at the same horizontal position

## MODIFIED Requirements

### Requirement: Location lane assignment
In `location` mode each non-ended session SHALL be assigned to lane `main` when it does not run in a git worktree, and to lane `worktrees` when it runs in a git worktree. Lane `main` SHALL render first, labelled "Main checkout" followed by the folder's current branch when known; lane `worktrees` SHALL be labelled "Worktrees". Worktree session rows SHALL continue to carry their branch: as text, or in the tooltip of the branch icon when the row names a change.

#### Scenario: Mixed folder

- **WHEN** folder `/repo` in `location` mode has two main-checkout sessions on `develop` and one session in worktree `os/feat-x`
- **THEN** a "Main checkout" lane naming `develop` SHALL list the two sessions
- **AND** a "Worktrees" lane below it SHALL list the worktree session

## REMOVED Requirements

### Requirement: Folder header shows the active grouping
**Reason**: The chip takes room on every folder for a setting that rarely changes.
**Migration**: See "Lane headings show the grouping". The control in Folder settings is unchanged.
