## ADDED Requirements

### Requirement: Registering the dashboard extension keeps plugin bridge entries

Registering the dashboard's own extension in `packages[]` SHALL keep every entry whose path is an existing file, including plugin bridge files. It SHALL still remove dashboard paths that do not exist and dashboard directories without a `package.json`.

#### Scenario: Plugin bridges survive an extension registration
- **GIVEN** `packages[]` contains the bridge file of an installed plugin
- **WHEN** the dashboard extension is registered
- **THEN** the bridge entry SHALL remain in `packages[]`

#### Scenario: Missing bridge file is removed
- **GIVEN** `packages[]` contains a dashboard bridge path that no longer exists
- **WHEN** the dashboard extension is registered
- **THEN** that entry SHALL be removed
