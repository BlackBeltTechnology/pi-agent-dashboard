## MODIFIED Requirements

### Requirement: useInstallPrompt detects standalone mode
The hook SHALL detect when the app is already running installed, using the shared `detectShell()` of `client-environment-detection`: `isInstalled` SHALL be `true` exactly when `detectShell().shell` is `pwa` (any installed display mode — `standalone`, `window-controls-overlay`, `minimal-ui` — or iOS `navigator.standalone === true`).

#### Scenario: App is installed and running standalone
- **WHEN** `display-mode: standalone` matches via `matchMedia` and `window.piDashboard` is undefined
- **THEN** `isInstalled` SHALL be `true`

#### Scenario: App is installed in window-controls-overlay
- **WHEN** `display-mode: window-controls-overlay` matches and `display-mode: standalone` does not
- **THEN** `isInstalled` SHALL be `true`

#### Scenario: iOS home-screen app without a display-mode match
- **WHEN** `navigator.standalone` is `true` and no installed display mode matches
- **THEN** `isInstalled` SHALL be `true`

#### Scenario: App is running in browser tab
- **WHEN** no installed display mode matches and `navigator.standalone` is not `true`
- **THEN** `isInstalled` SHALL be `false`

### Requirement: useInstallPrompt detects iOS
The hook SHALL detect iOS Safari where `beforeinstallprompt` is not available. "Not standalone" SHALL mean `detectShell().shell` is not `pwa`.

#### Scenario: Running on iOS Safari
- **WHEN** the user agent indicates iOS and `detectShell().shell` is not `pwa`
- **THEN** `isIOS` SHALL be `true`

#### Scenario: Installed iOS app is not offered the install banner
- **WHEN** the user agent indicates iOS and `navigator.standalone` is `true`
- **THEN** `isIOS` SHALL be `false` and the mobile install banner SHALL NOT render

#### Scenario: Running on non-iOS browser
- **WHEN** the user agent does not indicate iOS
- **THEN** `isIOS` SHALL be `false`
