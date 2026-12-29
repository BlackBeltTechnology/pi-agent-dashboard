# Spec Delta

## ADDED Requirements

### Requirement: Add-to-workspace item looks like the other menu rows

The add-to-workspace item SHALL have the same width, height, left edge, icon size, text size and text colour as the other neutral, non-emphasised items of the folder actions menu, in both the dropdown and the narrow-viewport sheet. It SHALL NOT draw a border of its own and SHALL NOT show a trailing icon.

#### Scenario: Row matches its neighbours in the dropdown

- **WHEN** the folder actions menu opens as a dropdown for a top-level folder
- **THEN** the add-to-workspace item SHALL have the same left edge, width and height as the "Folder settings" item
- **AND** it SHALL have no border

#### Scenario: Row matches its neighbours in the sheet

- **WHEN** the folder actions menu opens as a sheet on a narrow viewport
- **THEN** the add-to-workspace item SHALL have the same left edge, width and height as the "Folder settings" item

#### Scenario: The visible label names the action

- **WHEN** the folder actions menu opens for a top-level folder
- **THEN** the add-to-workspace item's accessible name SHALL be its visible label, "Add to workspace…"
- **AND** the item SHALL contain exactly one icon

#### Scenario: Keyboard focus is fully visible

- **WHEN** the add-to-workspace item receives keyboard focus
- **THEN** all four sides of its focus ring SHALL be visible inside the menu panel

### Requirement: Workspace list opens next to the item's label

The workspace list SHALL open aligned to the left edge of the add-to-workspace item whenever it fits there, in both the dropdown and the sheet.

#### Scenario: Wide sheet

- **WHEN** the folder actions menu is a sheet on a viewport 1280 px wide and 599 px high
- **AND** the user activates the add-to-workspace item
- **THEN** the workspace list's left edge SHALL be the item's left edge
