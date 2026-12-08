## MODIFIED Requirements

### Requirement: Electron platform module for Electron-API concerns
Electron-API-bound platform branches for the tray icon and the app lifecycle SHALL live in `packages/electron/src/platform/` (`tray-icon.ts`, `app-lifecycle.ts`, `index.ts`). Each helper SHALL accept an injectable `platform` defaulting to `process.platform`. `main.ts` and `lib/tray.ts` SHALL delegate to it and SHALL NOT branch on `process.platform` for these concerns. Behaviour SHALL be preserved. The app menu and the bundled Node path are out of this module's scope.

#### Scenario: Tray icon selection is centralized
- **WHEN** the Electron main process creates the system tray
- **THEN** `lib/tray.ts:createTray()` SHALL obtain the `NativeImage` via `platform/tray-icon.ts:getTrayIcon({ resolvePath, platform? })`, passing its own `resourcePath()` (packaged → `process.resourcesPath`, dev → `packages/electron/resources/`)
- **AND** the asset SHALL be `trayTemplate.png` marked as a template image on darwin, `icon.ico` on win32 and `icon.png` elsewhere
- **AND** `lib/tray.ts` SHALL NOT branch on `process.platform` itself

#### Scenario: Linux ozone hint is applied before app ready
- **WHEN** the main process module loads on linux and `ELECTRON_OZONE_PLATFORM_HINT` is unset or empty
- **THEN** `platform/app-lifecycle.ts:configureAppSwitches(app)` SHALL append the `ozone-platform-hint=auto` command-line switch before the app is ready
- **AND** on other platforms, or when the env var holds a non-empty value, no switch SHALL be appended

#### Scenario: macOS close hides the main window
- **WHEN** the user closes the main window on darwin and no quit is in progress
- **THEN** the handler registered by `attachCloseToHide(win, { isQuitting, hideMainWindow })` SHALL prevent the close and call `hideMainWindow()`, which `main.ts` wires to `mainWindow?.hide()` read at event time, leaving the app reachable from the tray
- **AND** it SHALL NOT call `app.dock.hide()`
- **AND** when a quit is in progress, or on win32/linux, the close SHALL proceed unchanged

#### Scenario: Last window closed quits on Linux and Windows
- **WHEN** `window-all-closed` fires on win32 or linux, no main window exists and startup has finished
- **THEN** the handler registered by `registerWindowAllClosed(app, { hasMainWindow, isStartingUp, onQuit })` SHALL call `onQuit` once, which `main.ts` wires to `requestQuit`
- **AND** on darwin, while starting up, or while a main window exists, it SHALL NOT quit

#### Scenario: Menu and bundled Node path stay in lib
- **WHEN** a developer inspects `packages/electron/src/platform/`
- **THEN** it SHALL NOT contain a menu or bundled-Node module
- **AND** the app menu SHALL remain in `lib/app-menu.ts` (`setupAppMenu`, `buildWinLinuxMenuTemplate`)
- **AND** `lib/bundled-node.ts:getBundledNodePath()` SHALL keep its `string | null` existence-checked contract

#### Scenario: Platform-branch guard covers the migrated files
- **WHEN** `packages/shared/src/__tests__/no-direct-platform-branch.test.ts` runs
- **THEN** its allowlist SHALL NOT list `packages/electron/src/lib/tray.ts` or `packages/electron/src/main.ts`
- **AND** the test SHALL pass because neither file contains a `process.platform === "<os>"` or `!==` branch
