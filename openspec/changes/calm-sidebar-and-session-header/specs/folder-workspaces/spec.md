# Spec Delta

## ADDED Requirements

### Requirement: A workspace renders as one heading line

A workspace SHALL render as one heading line above its folders: its name, the number of folders, an add-folder control and its actions menu. Its folders SHALL look the same as folders outside a workspace. While the workspace is collapsed, the heading SHALL show the combined status counts of its sessions.

#### Scenario: Collapsed workspace with a waiting session

- **GIVEN** a collapsed workspace whose folders hold one session that needs the user
- **WHEN** it renders
- **THEN** its heading SHALL show that count

#### Scenario: Add a folder to a workspace

- **WHEN** the user activates the add-folder control of a workspace
- **THEN** the Add Folders dialog SHALL open with that workspace preselected, and committing SHALL pin every chosen folder and add it to the workspace

#### Scenario: Empty workspace

- **WHEN** an expanded workspace has no folder
- **THEN** it SHALL say so and still offer the add-folder control

#### Scenario: Existing gestures

- **WHEN** the user drags the heading, double-clicks the name, or opens the actions menu
- **THEN** reorder, rename and delete SHALL work as before
