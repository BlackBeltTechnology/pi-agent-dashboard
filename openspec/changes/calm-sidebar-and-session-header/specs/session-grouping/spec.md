# Spec Delta

## MODIFIED Requirements

### Requirement: Group header display
Group headers SHALL display the folder name, with the full absolute path in its tooltip (`directory-path-display`), and git context information on the branch line (`sidebar-folder-header`).

#### Scenario: Group with git branch and PR

- **WHEN** a group's sessions have git branch and PR information
- **THEN** the group header SHALL show the folder name, the branch name as a clickable link, and the PR number as a clickable link

#### Scenario: Group with branch only

- **WHEN** a group's sessions have git branch but no PR
- **THEN** the group header SHALL show the folder name and the branch name (as a link when its URL is known, otherwise opening the branch dialog)

#### Scenario: Group without git info

- **WHEN** a group's sessions have no git information
- **THEN** the group header SHALL show the folder name and offer to initialise git

### Requirement: Workspace container rendering
The sidebar SHALL render a workspace tier above the existing top-level folder list. Each workspace SHALL render as one heading line (`folder-workspaces`) that shows the workspace name, a collapse/expand toggle reflecting the persisted `collapsed` flag, and controls to rename, delete, and add a folder. Folders of the workspace SHALL render in the order given by the workspace's `folders[]` array.

#### Scenario: Workspace renders above top-level area

- **WHEN** at least one workspace exists
- **THEN** all workspaces SHALL render above the top-level area (which itself contains pinned-non-workspace folders followed by session-discovered groups)

#### Scenario: Expanded workspace shows folders

- **WHEN** a workspace has `collapsed: false`
- **THEN** the workspace SHALL show its heading and each folder in `folders[]` order, each looking the same as a top-level folder

#### Scenario: Collapsed workspace hides folders

- **WHEN** a workspace has `collapsed: true`
- **THEN** the workspace SHALL show only its heading; folder rows SHALL NOT be rendered

#### Scenario: Collapse toggle is independent per workspace

- **WHEN** the user toggles one workspace's collapse state
- **THEN** other workspaces' collapse state SHALL be unaffected (no accordion behavior at the workspace level)

#### Scenario: Empty workspace renders header only

- **WHEN** a workspace has zero folders in `folders[]`
- **THEN** the workspace SHALL still render its heading, name and controls so the user can rename, delete, or add folders to it

## REMOVED Requirements

### Requirement: Folder group visual container
**Reason**: Folders are flat sections told apart by a hairline.
**Migration**: See `directory-card-layout`, "A folder is a flat section".

### Requirement: Workspace container matches its header
**Reason**: A workspace has a heading line and no container.
**Migration**: See `folder-workspaces`, "A workspace renders as one heading line".

### Requirement: Inter-group spacing
**Reason**: A hairline separates folders instead of a gap.
**Migration**: See `directory-card-layout`, "A folder is a flat section".

### Requirement: Inline git info for single sessions
**Reason**: A folder shows its own branch line whatever the number of sessions.
**Migration**: See `sidebar-folder-header`, "Folder branch line keeps every git fact".
