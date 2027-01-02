# electron-auto-update Specification

## Purpose
TBD - created by archiving change fix-electron-auto-update-pipeline. Update Purpose after archive.

## Requirements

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

### Requirement: Update-available dialog and download consent

When `electron-updater` reports `update-available`, the app SHALL surface a native dialog asking the user to consent to the download. The dialog SHALL include the new version string. Only after user consent SHALL the app call `autoUpdater.downloadUpdate()`. The app SHALL NOT enable `autoDownload`.

#### Scenario: Update-available dialog shows version and offers Download / Later

- **GIVEN** `electron-updater` emits `update-available` with `info.version = "1.2.3"`
- **WHEN** the app receives the event
- **THEN** the app SHALL display a native message-box dialog containing the string `1.2.3`
- **AND** the dialog SHALL offer two buttons: a Download/Restart confirmation and a defer button
- **AND** the dialog SHALL NOT initiate the download until the user clicks the confirmation button

#### Scenario: User defers update

- **GIVEN** the update-available dialog is displayed
- **WHEN** the user clicks the defer button
- **THEN** the app SHALL NOT call `autoUpdater.downloadUpdate()`
- **AND** the next scheduled check SHALL still run as normal 24 hours later

#### Scenario: User consents to download

- **GIVEN** the update-available dialog is displayed
- **WHEN** the user clicks the Download/Restart confirmation button
- **THEN** the app SHALL call `autoUpdater.downloadUpdate()`
- **AND** the app SHALL NOT call `autoUpdater.quitAndInstall()` until the `update-downloaded` event has fired

### Requirement: Update-downloaded dialog and apply

When `electron-updater` emits `update-downloaded`, the app SHALL surface a second native dialog offering to restart and apply the update. `autoInstallOnAppQuit` SHALL remain enabled so a deferred update applies on the next normal quit.

#### Scenario: Update-downloaded dialog offers Restart Now / Later

- **GIVEN** the user has consented to download AND `electron-updater` emits `update-downloaded` with `info.version = "1.2.3"`
- **WHEN** the app receives the event
- **THEN** the app SHALL display a native message-box dialog containing the string `1.2.3`
- **AND** the dialog SHALL offer Restart Now and Later buttons

#### Scenario: Restart Now applies the update immediately

- **GIVEN** the update-downloaded dialog is displayed
- **WHEN** the user clicks Restart Now
- **THEN** the app SHALL call `autoUpdater.quitAndInstall()`

#### Scenario: Later defers update to next quit

- **GIVEN** the update-downloaded dialog is displayed
- **WHEN** the user clicks Later
- **THEN** the app SHALL NOT call `autoUpdater.quitAndInstall()` immediately
- **AND** `autoInstallOnAppQuit` SHALL remain `true` so the update applies the next time the user quits the app normally

### Requirement: Update errors logged, never silently swallowed

The app SHALL register an `error` listener on `autoUpdater` that writes every error to the Electron main-process log file (resolved via `app.getPath('logs')`). Errors SHALL be classified by severity: `update-not-available` is debug, network errors are warn, signature/parse errors are error.

Errors from a check SHALL NOT show a dialog unless the check was manual (per the "Manual 'Check for updates…' menu item" requirement).

A **consented update attempt** begins when the user chooses **Download** in the update-available dialog, for the version that dialog offered. On macOS it includes staging, which lasts until Squirrel.Mac has fetched and validated the update, and at most 30 minutes. The attempt ends when it fails, when a new **Download** replaces it, or when the process exits. Every updater error while the download or staging is in flight SHALL be attributed to the attempt. After that, an error is attributed to the attempt only if it is not part of a check. The first such error SHALL show one error dialog with:

- a platform-appropriate, human-readable cause,
- the log file path,
- an action that opens the GitHub Releases page.

If the user had chosen "Restart Now" and the app is still running when the failure is reported, the app SHALL return to normal (non-quitting) behaviour.

#### Scenario: Network error logged at warn

- **WHEN** `autoUpdater` emits an `error` event whose message indicates a network failure (ECONNREFUSED, ETIMEDOUT, getaddrinfo, 502/503/504) during a scheduled check
- **THEN** the app SHALL write the error message + stack to the log file at level `warn`
- **AND** the app SHALL NOT display a dialog

#### Scenario: Signature or parse error logged at error

- **WHEN** `autoUpdater` emits an `error` event whose message indicates a signature failure, sha512 mismatch, or YAML parse error during a scheduled check
- **THEN** the app SHALL write the error message + stack to the log file at level `error`
- **AND** the app SHALL NOT display a dialog

#### Scenario: update-not-available is not surfaced as an error

- **WHEN** `autoUpdater` reports that no update is available
- **THEN** the app SHALL log this at level `debug` (or omit entirely)
- **AND** the app SHALL NOT display a dialog

#### Scenario: Consented download failure is shown to the user

- **GIVEN** the user chose **Download** in the update-available dialog
- **WHEN** the download fails for any reason
- **THEN** the app SHALL log the error with its severity
- **AND** the app SHALL show one error dialog with a cause, the log file path, and an "Open Releases Page" action

#### Scenario: macOS install-stage failure after download is shown

- **GIVEN** a consented attempt on macOS reached `update-downloaded`
- **WHEN** Squirrel.Mac rejects or fails to stage the update while the app is still running (including after the user chose "Restart Now")
- **THEN** the app SHALL show the error dialog for that attempt, stating that macOS rejected the update and the DMG must be installed manually
- **AND** closing a window SHALL afterwards behave as it did before "Restart Now" was chosen

#### Scenario: macOS staging that never finishes is reported

- **GIVEN** a consented attempt on macOS is in staging
- **WHEN** 30 minutes pass without Squirrel.Mac reporting either completion or an error
- **THEN** the app SHALL treat the attempt as failed and show its error dialog, stating that macOS did not finish preparing the update and the DMG must be installed manually
- **AND** scheduled and manual checks SHALL resume

#### Scenario: Missing macOS update package has a specific message

- **GIVEN** the user chose **Download** on macOS
- **WHEN** the download fails with `ERR_UPDATER_ZIP_FILE_NOT_FOUND`
- **THEN** the dialog's cause SHALL state that the release contains no macOS update package and the user should install the DMG manually

#### Scenario: One dialog per attempt

- **GIVEN** a consented attempt failed and its dialog was shown
- **WHEN** `autoUpdater` emits further `error` events for the same failure
- **THEN** the app SHALL NOT show a second dialog for that attempt

#### Scenario: Check errors are not attributed to a downloaded attempt

- **GIVEN** a consented attempt reached `update-downloaded` and the user chose "Later"
- **WHEN** a later scheduled check fails with a network error
- **THEN** the app SHALL log it as a check error and SHALL NOT show the attempt's error dialog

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

### Requirement: Update channel binds to GitHub release stream

The packaged app SHALL embed a `publish` configuration declaring `provider: github`, `owner: blackbelt-technology`, `repo: pi-agent-dashboard`. `electron-updater` SHALL read this configuration from the auto-generated `app-update.yml` resource included in the packaged app. The runtime configuration SHALL match the build-time publish configuration so a release uploaded by CI is the same release the runtime queries.

#### Scenario: Packaged app contains app-update.yml with GitHub provider

- **WHEN** the production build runs
- **THEN** the packaged app SHALL include `app-update.yml` in its resources directory
- **AND** the file SHALL declare `provider: github`, `owner: blackbelt-technology`, `repo: pi-agent-dashboard`

#### Scenario: Pre-release tags do not appear as updates to stable users

- **GIVEN** a pre-release tag (`v1.2.3-alpha.1`, `v1.2.3-beta.1`, `v1.2.3-rc.1`) has been pushed
- **WHEN** a stable user's app performs an update check
- **THEN** the user SHALL NOT receive an update prompt for the pre-release version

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
