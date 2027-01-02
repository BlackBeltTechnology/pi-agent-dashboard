# Spec Delta

## MODIFIED Requirements

### Requirement: Manual "Check for updates…" menu item

The Electron app menu (`packages/electron/src/lib/app-menu.ts`) SHALL provide a "Check for updates…" menu item. Unless a consented update download or its macOS staging is in progress, or the install cannot update itself, it triggers an immediate `autoUpdater.checkForUpdates()` regardless of the 24-hour timer. The result SHALL be surfaced to the user via one of five native dialogs.

#### Scenario: Manual check shows up-to-date dialog when no update available

- **GIVEN** the user clicks "Check for updates…"
- **WHEN** `electron-updater` reports no newer version exists
- **THEN** the app SHALL display a native dialog with the message "You're up to date" including the current version string

#### Scenario: Manual check transitions into the update-available flow when update found

- **GIVEN** the user clicks "Check for updates…"
- **WHEN** `electron-updater` emits `update-available`
- **THEN** the app SHALL display the standard update-available dialog (Requirement: Update-available dialog and download consent)

#### Scenario: Manual check shows error dialog on check failure

- **GIVEN** the user clicks "Check for updates…"
- **WHEN** `electron-updater` emits an `error` event before reporting available/not-available
- **THEN** the app SHALL display a native dialog with the message "Update check failed" and a short reason (network unreachable, signature error, etc.)
- **AND** the error SHALL also be logged per the error-logging requirement

#### Scenario: Manual check during a consented download

- **GIVEN** a consented update download, or its macOS staging, is in progress
- **WHEN** the user clicks "Check for updates…"
- **THEN** the app SHALL NOT call `autoUpdater.checkForUpdates()`
- **AND** the app SHALL display a native dialog stating that an update to the pending version is already downloading

#### Scenario: Manual check item hidden in development mode

- **GIVEN** `process.env.ELECTRON_DEV` is set
- **WHEN** the app menu is built
- **THEN** the "Check for updates…" item SHALL NOT appear

#### Scenario: Manual check on a Linux install without self-update

- **GIVEN** a packaged Linux app that did not start from an AppImage
- **WHEN** the user clicks "Check for updates…"
- **THEN** the app SHALL NOT claim to be up to date
- **AND** SHALL display a native dialog stating that this install is updated by installing the new package, with an action that opens the GitHub Releases page

#### Scenario: Scheduled check on a Linux install without self-update

- **GIVEN** a packaged Linux app that did not start from an AppImage
- **WHEN** a scheduled check runs
- **THEN** no dialog SHALL be shown and nothing SHALL be downloaded
