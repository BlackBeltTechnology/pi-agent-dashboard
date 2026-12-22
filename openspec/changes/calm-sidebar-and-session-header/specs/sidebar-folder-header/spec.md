# Spec Delta

## ADDED Requirements

### Requirement: Folder header shows one line per fact

An expanded folder SHALL show, each on its own line: the name line (collapse chevron, folder name, an inert pin mark when pinned, status counts, folder actions menu as its single trailing control), the call-to-action notice when one is warranted, the branch line, the OpenSpec line, the plugin tiles, and the start buttons. The name line SHALL NOT carry a pin button.

#### Scenario: Name line carries the menu trigger, not a pin button

- **WHEN** an expanded folder header renders
- **THEN** the name line SHALL carry the name, the status counts and the folder actions menu trigger
- **AND** it SHALL NOT carry a pin button

#### Scenario: A quiet folder renders no notice

- **WHEN** an expanded folder header renders for a configured folder with no pending init and no blocking state
- **THEN** no notice SHALL render between the name line and the branch line

#### Scenario: Gutter holds the chevron and the drag handle

- **WHEN** a folder header renders
- **THEN** the collapse chevron SHALL live in the left gutter, and dragging the gutter SHALL reorder the folder as before
- **AND** a grip drawn inside the gutter SHALL appear on hover

### Requirement: Folder branch line keeps every git fact

The folder branch line SHALL offer what the git row offers today: the branch icon opens the branch dialog; the branch name links to its page when known and opens the dialog otherwise; a known pull request is linked, with its state and check summary when known; and one action names the uncommitted count and the commits ahead and behind and opens the commit dialog. A folder that is not a git repository SHALL offer "Init git" instead. The counts SHALL be those of the folder's own checkout, never those of a worktree session listed under it.

#### Scenario: Uncommitted files and drift

- **WHEN** a folder on branch `develop` has 2 uncommitted files and is 1 commit behind
- **THEN** the line SHALL show `develop`, "Commit 2" and 1 behind

#### Scenario: Branch with a known page and a pull request

- **WHEN** the branch URL and pull request 88 are known
- **THEN** the branch name SHALL link to the branch and #88, with its state and checks, to the pull request
- **AND** the branch icon SHALL still open the branch dialog

#### Scenario: Only a worktree session under the folder

- **GIVEN** a clean folder whose only session runs in a worktree with 6 uncommitted files
- **WHEN** the folder renders, before and after its own status is known
- **THEN** its branch line SHALL offer no commit action

#### Scenario: Not a git repository

- **WHEN** the folder has no git repository
- **THEN** the line SHALL offer "Init git"

## MODIFIED Requirements

### Requirement: Header icon cluster stays in the top-right at any width

The folder header's trailing action cluster SHALL remain on a single line anchored to the top-right of the header
at every sidebar width, and SHALL NOT wrap to a second row or be pushed out of the card. The cluster SHALL be
non-shrinking (`flex: none`) with non-wrapping content (`white-space: nowrap`); the horizontal squeeze SHALL be
absorbed by the folder-name region, which SHALL be shrinkable (`min-width: 0`) and clipped with an ellipsis.

The status capsule SHALL sit between the folder-name region and the trailing cluster, SHALL itself be
non-shrinking (`flex: none`) with non-wrapping content, and SHALL NOT wrap to a second row. Like the cluster, it
sheds no content under width pressure: the horizontal squeeze is absorbed entirely by the shrinkable folder-name
region, which is the only shrinkable child of the row. This preserves the behaviour of the pill and rollup it
replaces.

Name truncation SHALL be prioritised so the folder's own name survives longest: a parent segment shown to
tell two folders apart (see `directory-path-display`) SHALL shrink first, while the folder name SHALL retain a
legible minimum before it ellipses.

#### Scenario: The cluster control remains visible when the sidebar is narrow

- **GIVEN** a folder header rendering the trailing cluster
- **WHEN** the sidebar is narrowed to 220 px
- **THEN** the folder actions trigger SHALL remain rendered on one line in the top-right
- **AND** the cluster SHALL NOT wrap to a second row

#### Scenario: Capsule survives narrowing intact; the name absorbs the squeeze

- **GIVEN** a folder header rendering a capsule with needs-you, error, working and idle segments
- **WHEN** the sidebar is narrowed to 220 px
- **THEN** every rendered segment SHALL remain rendered
- **AND** the capsule SHALL NOT wrap to a second row
- **AND** the folder-name region SHALL absorb the reduction by truncating

#### Scenario: Parent path collapses before the folder name

- **GIVEN** two listed folders named `general`, one of them under `Documents`
- **WHEN** available width is insufficient for parent and name
- **THEN** the `Documents` parent segment SHALL be truncated first
- **AND** the `general` segment SHALL remain at least partially legible

#### Scenario: Long folder name does not displace the cluster

- **GIVEN** a folder whose final path segment is very long
- **WHEN** the header renders
- **THEN** the name SHALL be clipped with an ellipsis
- **AND** the cluster SHALL stay fully within the header's right edge

## REMOVED Requirements

### Requirement: Folder header uses gutter + content two-column layout
**Reason**: The content column now holds one line per fact, and the notice moves above the branch.
**Migration**: See "Folder header shows one line per fact" and "Folder branch line keeps every git fact".
