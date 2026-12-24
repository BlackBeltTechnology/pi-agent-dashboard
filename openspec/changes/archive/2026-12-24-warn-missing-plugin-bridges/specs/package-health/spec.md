## ADDED Requirements

### Requirement: Missing plugin bridges are reported

The package health response, the Add-ons "Needs attention" tab with its count, and Doctor SHALL report every plugin bridge that is registered in `dashboardPluginBridges`, exists on disk and is absent from pi's global `packages[]`. The dashboard SHALL NOT restore such an entry on its own while running.

#### Scenario: Bridge missing from packages[]
- **GIVEN** the "flows" bridge is registered and its file exists, but `packages[]` does not list it
- **WHEN** package health is read
- **THEN** `missingBridges` SHALL contain "flows" with its path
- **AND** Doctor SHALL show a "Plugin bridges" warning that names it

#### Scenario: Nothing to report
- **GIVEN** every registered bridge is listed, or its file is gone, or the `packages[]` write is switched off
- **WHEN** package health is read
- **THEN** `missingBridges` SHALL be empty

### Requirement: Missing plugin bridges can be restored on request

`POST /api/packages/restore-bridges` SHALL add every missing bridge to `packages[]` with its ownership record, keep all other settings, and back up the file first. It SHALL write nothing when no bridge is missing or when the settings file is not valid JSON. It SHALL run in the package operation queue.

#### Scenario: Restore
- **GIVEN** one bridge is missing
- **WHEN** the user chooses Restore
- **THEN** the entry SHALL be back in `packages[]` and a backup of the previous file SHALL exist
- **AND** the UI SHALL refresh the count and show the restart notice

#### Scenario: Nothing missing
- **WHEN** restore is requested and no bridge is missing
- **THEN** the settings file SHALL be unchanged and no backup SHALL be created

#### Scenario: Unreadable settings
- **WHEN** restore is requested and the settings file is not valid JSON
- **THEN** the request SHALL fail and the file SHALL be unchanged
