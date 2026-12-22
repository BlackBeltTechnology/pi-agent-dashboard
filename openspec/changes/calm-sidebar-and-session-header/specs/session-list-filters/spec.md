# Spec Delta

## ADDED Requirements

### Requirement: Filter row adds through one button

The sidebar header's filter row SHALL offer adding a folder or a workspace only through the add button (`sidebar-header`, "One add menu"). It SHALL render no separate pin-folder button.

#### Scenario: One way to add in the filter row

- **WHEN** the sidebar header renders with every add handler wired
- **THEN** the filter row SHALL contain exactly one add button and no element with `data-testid="pin-dir-dialog-btn"`

## REMOVED Requirements

### Requirement: Filter row carries no pin-folder button
**Reason**: The filter row now holds the add button.
**Migration**: See "Filter row adds through one button".
