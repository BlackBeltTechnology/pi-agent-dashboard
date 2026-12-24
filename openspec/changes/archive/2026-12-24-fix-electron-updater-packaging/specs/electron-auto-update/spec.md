# Spec Delta

## MODIFIED Requirements

### Requirement: Auto-update check schedule

The packaged Electron app SHALL initialise `electron-updater` on startup, perform an initial update check 60 seconds after launch, and SHALL repeat the check every 24 hours while the app remains running. A scheduled check (initial or periodic) that comes due while a consented update download, or its macOS staging, is in progress SHALL be skipped; the following interval still runs. The check SHALL be disabled in development mode (when `process.env.ELECTRON_DEV` is set or `process.resourcesPath` is unavailable). When the updater cannot be obtained at initialisation, the app SHALL register no update timers or listeners (see Requirement: Updater initialisation outcome is logged).

#### Scenario: Initial check runs 60 seconds after launch

- **GIVEN** the packaged Electron app starts in production mode
- **WHEN** 60 seconds have elapsed since `app.whenReady()` resolved and no consented download or staging is in progress
- **THEN** the app SHALL invoke `autoUpdater.checkForUpdates()` exactly once

#### Scenario: Periodic check runs every 24 hours

- **GIVEN** the app has been running for at least 60 seconds
- **WHEN** 24 hours elapse since the previous check
- **THEN** the app SHALL invoke `autoUpdater.checkForUpdates()` again, unless a consented download or staging is in progress
- **AND** failure of any individual check SHALL NOT stop the next scheduled check

#### Scenario: Scheduled check skipped during a consented download

- **GIVEN** the user chose **Download** and the download (and, on macOS, Squirrel.Mac's staging of it) has not yet completed or failed
- **WHEN** the initial or a periodic check comes due
- **THEN** the app SHALL NOT invoke `autoUpdater.checkForUpdates()` for that occurrence
- **AND** the next periodic occurrence SHALL still be scheduled

#### Scenario: Dev mode skips updater initialisation

- **GIVEN** `process.env.ELECTRON_DEV` is set OR `process.resourcesPath` is unavailable
- **WHEN** the app starts
- **THEN** `initAutoUpdater` SHALL return a no-op cleanup function and SHALL NOT register any timers, listeners, or perform any network calls

#### Scenario: Unobtainable updater schedules nothing

- **GIVEN** a packaged app whose updater cannot be obtained
- **WHEN** the app starts
- **THEN** `initAutoUpdater` SHALL return a no-op cleanup function and SHALL register no timers or listeners

## ADDED Requirements

### Requirement: Updater initialisation outcome is logged

In a packaged production app, the app SHALL write one `info` line naming the app version to the update log when the updater initialises. When the updater cannot be obtained, it SHALL write the error once per process at level `error`, show no dialog, and make a manual check report "Update check failed" stating the updater is unavailable in this build, with the update log path.

#### Scenario: Successful initialisation is logged

- **GIVEN** a packaged production app
- **WHEN** auto-update initialises successfully
- **THEN** the update log SHALL contain one `info` line stating the updater is ready, with the app version

#### Scenario: Unobtainable updater logged once

- **GIVEN** a packaged app whose updater cannot be obtained
- **WHEN** initialisation and then two manual checks run in the same process
- **THEN** the update log SHALL contain exactly one `error` line with the failure message
- **AND** no dialog SHALL be shown at initialisation

#### Scenario: Manual check names the log

- **GIVEN** a packaged app whose updater cannot be obtained
- **WHEN** the user clicks "Check for updates…"
- **THEN** the dialog SHALL read "Update check failed" with a reason stating the updater is unavailable in this build
- **AND** the reason SHALL include the update log file path, or state that no log is available when the path cannot be resolved
