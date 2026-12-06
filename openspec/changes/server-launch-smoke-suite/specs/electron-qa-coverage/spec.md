## ADDED Requirements

### Requirement: Windows ZIP bootstrap smoke asserts the immutable bundle

`qa/tests/07-electron-bootstrap-v2.ps1` SHALL assert the immutable bundled-server layout and SHALL NOT assert a managed install under `~/.pi-dashboard` or the removed `resources\offline-packages` tree. A healthy launch SHALL report `launchSource: "electron"` and `runtime.origin: "bundled"`, the bundle SHALL carry a stamped `runtime-manifest.json`, and the launch SHALL NOT install packages under `~/.pi-dashboard`.

#### Scenario: Bundle layout before launch

- **WHEN** 07 extracts the ZIP
- **THEN** it SHALL require `resources\server`, the bundled `cliPath`, `resources\node\node.exe`, `resources\server\runtime-manifest.json` and `resources\server\node_modules\@earendil-works\pi-coding-agent\package.json`
- **AND** it SHALL NOT require `resources\offline-packages\manifest.json`

#### Scenario: Stamped runtime manifest

- **WHEN** 07 reads `resources\server\runtime-manifest.json`
- **THEN** it SHALL fail unless the JSON parses with `origin` = `bundled`, `installMode` in {`floating`, `release-lock`} and a non-empty `piVersion`

#### Scenario: Healthy launch runs the bundled runtime

- **GIVEN** Stage 0 removed `~/.pi-dashboard` and `~/.pi/dashboard/runtime`
- **WHEN** `/api/health` answers after launching `pi-dashboard.exe`
- **THEN** 07 SHALL require `launchSource` = `electron` and `runtime.origin` = `bundled`
- **AND** SHALL require `~/.pi/dashboard/server.log` to exist and be non-empty, unconditionally

#### Scenario: No runtime install under the managed dir

- **WHEN** the launch is healthy
- **THEN** 07 SHALL fail if `~/.pi-dashboard\.version` or `~/.pi-dashboard\node_modules` exists
- **AND** SHALL NOT assert `.version`, `pi-coding-agent` or `cliPath` under `~/.pi-dashboard`
