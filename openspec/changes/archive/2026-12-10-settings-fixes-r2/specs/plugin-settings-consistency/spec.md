# Spec Delta

## MODIFIED Requirements

### Requirement: Add-ons Installed rows

The Installed tab SHALL show kind chips with counts (All, Dashboard plugin, pi extension, Skill, Package), a filter box, a Filter button (From, Status, Group by), and one row per add-on with one meta line, at most one status pill (Needs setup, Update available, Test fixture, Local source), an inline "Update" button while an update is available, an on/off switch ("Always on" for pi and the dashboard bridge) and a ⋮ menu (Settings, Show files, Uninstall). Update SHALL NOT be a ⋮ menu item. Uninstall SHALL ask first.

#### Scenario: Turn an add-on off from its row
- **WHEN** the user switches the Cost row off
- **THEN** the Cost row switch SHALL read off

#### Scenario: Kind chip filters the list
- **WHEN** the user selects the Skill chip
- **THEN** only Skill rows such as "doctor" SHALL be listed

#### Scenario: Update is inline, not in the menu
- **GIVEN** an add-on row with "Update available"
- **WHEN** the user opens its ⋮ menu
- **THEN** the menu SHALL NOT list an Update item
- **AND** the row SHALL show an inline "Update" button
