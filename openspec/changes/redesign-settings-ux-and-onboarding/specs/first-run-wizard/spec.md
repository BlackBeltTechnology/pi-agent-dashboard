## MODIFIED Requirements

### Requirement: Remote-attach is reachable from Settings, not from a launch-time wizard
The "connect to a remote dashboard" workflow SHALL be reachable post-launch via Settings › System › Other dashboards (the merged server list, formerly "Remote Servers" / "Known Servers"; the old page id redirects there). There SHALL NOT be a launch-time wizard offering remote-attach as a one-shot path, and the `/setup` flow SHALL NOT add one.

#### Scenario: User wants to connect to a remote dashboard
- **WHEN** a user launches the Electron app for the first time AND wants to attach to a remote dashboard instead of the local one
- **THEN** the user SHALL allow the local dashboard to start normally (the splash runs through to `done`)
- **AND** SHALL navigate to Settings › System › Other dashboards
- **AND** SHALL configure the remote URL there

#### Scenario: Pre-configured remote via DASHBOARD_PREFER_SOURCE=attach
- **WHEN** the user pre-configures `DASHBOARD_PREFER_SOURCE=attach` (env var) AND a server is already running at the configured port
- **THEN** the startup machine SHALL take the `attach` arm of `selectLaunchSource` (already implemented) and SHALL NOT spawn a local server
- **AND** this env var continues to function as the power-user override (unchanged by this change)

#### Scenario: Old Remote Servers link redirects
- **WHEN** the user opens the old Remote Servers settings page id
- **THEN** Settings SHALL open System › Other dashboards

## ADDED Requirements

### Requirement: First-run guidance lives in the dashboard setup flow
The Electron app SHALL NOT show its own first-run steps. After the startup machine reaches `done`, first-run guidance (provider, Default model, project folder, phone pairing) SHALL come only from the dashboard's `/setup` flow loaded in the app window, the same flow a browser gets. Writing the `first-run-done` marker SHALL NOT mark setup as done.

#### Scenario: Electron shows the same setup flow
- **GIVEN** a fresh install with no provider connected
- **WHEN** the Electron app reaches `done` and the user starts setup
- **THEN** the window SHALL show the `/setup` flow with the same steps as in a browser

#### Scenario: Marker does not tick setup
- **GIVEN** `~/.pi/dashboard/first-run-done` exists and no provider has been tested
- **WHEN** the user opens Settings
- **THEN** Get started SHALL still show setup as unfinished
