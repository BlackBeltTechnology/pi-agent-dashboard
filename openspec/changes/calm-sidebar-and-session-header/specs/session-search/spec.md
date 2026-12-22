# Spec Delta

## MODIFIED Requirements

### Requirement: Sidebar-level Folder filter and Session search inputs

The sidebar header SHALL render one search box that holds two queries: a `Folder…` filter and a `Session…` search. The scope, chosen in the filter panel (`sidebar-header`), SHALL select which query the box edits; both queries stay applied. They SHALL compose with AND logic as before. A non-empty inactive query SHALL show in the box as a chip of two sibling buttons: one switches to that scope, one clears that query. Queries and scope reset on unmount, and on opening a session from the "Waiting on you" section (which also clears tag filters).

#### Scenario: Both inputs rendered in the sidebar header
- **WHEN** the sidebar renders
- **THEN** the header SHALL contain one search box, and the filter panel SHALL offer the scopes Sessions and Folders, with Sessions selected by default
- **AND** with scope Sessions the box SHALL edit the `Session…` query, and with scope Folders it SHALL edit the `Folder…` query
- **AND** no search input SHALL appear inside individual folder bodies

#### Scenario: Inputs survive folder collapse
- **WHEN** the user types into the box under either scope and then collapses or expands a folder
- **THEN** both query values SHALL be retained

#### Scenario: AND composition
- **WHEN** the user types `dashboard` with scope Folders, switches to scope Sessions and types `auth`
- **THEN** the sidebar SHALL show only folders whose `cwd` includes `dashboard` AND whose sessions include at least one matching `auth`
- **AND** the box SHALL show `auth` as its editable value and `dashboard` as a folder chip

#### Scenario: Switching scope keeps the other query
- **GIVEN** the `Folder…` query is `dashboard` and the `Session…` query is empty
- **WHEN** the user switches scope from Folders to Sessions
- **THEN** the `Folder…` query SHALL remain `dashboard` and still filter folders
- **AND** the box SHALL be empty and editable for the `Session…` query

#### Scenario: Clearing the inactive query from its chip
- **GIVEN** scope Sessions with the `Folder…` query `dashboard` shown as a chip
- **WHEN** the user activates the chip's clear control
- **THEN** the `Folder…` query SHALL become empty, the chip SHALL disappear, and the `Session…` query SHALL be unchanged

#### Scenario: Chip switches scope
- **GIVEN** scope Sessions with the `Folder…` query `dashboard` shown as a chip
- **WHEN** the user activates the chip's label button
- **THEN** the scope SHALL become Folders and the box SHALL show `dashboard` as its editable value, with no chip

#### Scenario: Opening a question session resets search
- **GIVEN** scope Folders with both queries non-empty
- **WHEN** the user opens a session from the "Waiting on you" section
- **THEN** both queries SHALL be empty, tag filters SHALL be cleared and the scope SHALL be Sessions
