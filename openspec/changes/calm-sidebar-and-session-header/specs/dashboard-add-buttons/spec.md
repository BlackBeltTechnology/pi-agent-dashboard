# Spec Delta

## ADDED Requirements

### Requirement: Add controls live in the header and on workspace headings

Adding a folder or a workspace SHALL start from the add button of the sidebar header, and adding a folder to a workspace from that workspace's heading. While no folder is listed, the list SHALL also offer Add folder as a full-width button.

#### Scenario: Folders are listed

- **WHEN** at least one folder is listed
- **THEN** the scroll list SHALL contain no add button of its own

#### Scenario: Empty sidebar

- **WHEN** no folder is listed
- **THEN** the list SHALL offer Add folder

## REMOVED Requirements

### Requirement: Elevated dashboard add-button pair
**Reason**: Two full-width buttons at the top of every list are used rarely.
**Migration**: See `sidebar-header`, "One add menu". Dialogs, handlers and test ids are kept.

### Requirement: Workspace-scoped Add Folder button
**Reason**: The control moves to the workspace heading.
**Migration**: See `folder-workspaces`, "A workspace renders as one heading line".

### Requirement: Legacy add affordances removed
**Reason**: It bans header add controls, which this change introduces.
**Migration**: None.
