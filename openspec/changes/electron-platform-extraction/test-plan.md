# Test Plan — electron-platform-extraction

Stage: design   Generated: 2026-12-07

Requirement under test: `platform-primitives` › "Electron platform module for Electron-API concerns" (MODIFIED).

Levels: L1 unit · L2 integration / repo guard · L3 system (packaged app).
Runners: electron rows → `cd packages/electron && npm test` (root vitest excludes `packages/electron/**`; the script sets a temp `HOME`). Guard row → `HOME=$(mktemp -d) npx vitest run packages/shared/src/__tests__/no-direct-platform-branch.test.ts` from the repo root.

---

## Scenarios

### Tray icon (`platform/tray-icon.ts`) — `src/__tests__/platform-tray-icon.test.ts`

| id | scenario | technique | level | disposition | input | trigger | expected observable |
|----|----------|-----------|-------|-------------|-------|---------|---------------------|
| U1 | Tray icon selection is centralized | EP | L1 | automated | `platform: "darwin"` | `trayIconSpec` | `{ file: "trayTemplate.png", template: true }` |
| U2 | Tray icon selection is centralized | EP | L1 | automated | `platform: "win32"` | `trayIconSpec` | `{ file: "icon.ico", template: false }` |
| U3 | Tray icon selection is centralized | EP | L1 | automated | `platform: "linux"` and `"freebsd"` | `trayIconSpec` | `{ file: "icon.png", template: false }` for both |
| U4 | Tray icon selection is centralized | EP | L1 | automated | mocked `nativeImage.createFromPath`; `resolvePath = f => "/res/" + f`; darwin | `getTrayIcon` | `createFromPath("/res/trayTemplate.png")` once; `setTemplateImage(true)` once; returns the mocked image |
| U5 | Tray icon selection is centralized | EP | L1 | automated | same mock; win32 | `getTrayIcon` | `createFromPath("/res/icon.ico")`; `setTemplateImage` never called |

### App lifecycle (`platform/app-lifecycle.ts`) — `src/__tests__/platform-app-lifecycle.test.ts`

| id | scenario | technique | level | disposition | input | trigger | expected observable |
|----|----------|-----------|-------|-------------|-------|---------|---------------------|
| U6 | Linux ozone hint is applied before app ready | decision-table | L1 | automated | fake `app.commandLine.appendSwitch` spy; linux; `env = {}` and, separately, `env = { ELECTRON_OZONE_PLATFORM_HINT: "" }` | `configureAppSwitches` | `appendSwitch("ozone-platform-hint", "auto")` once per case (empty = unset) |
| U7 | Linux ozone hint is applied before app ready | decision-table | L1 | automated | linux; `env = { ELECTRON_OZONE_PLATFORM_HINT: "x11" }` | `configureAppSwitches` | `appendSwitch` never called |
| U8 | Linux ozone hint is applied before app ready | decision-table | L1 | automated | darwin and win32; `env = {}` | `configureAppSwitches` | `appendSwitch` never called |
| U9 | macOS close hides the main window | decision-table | L1 | automated | fake `win` (EventEmitter + `hide` spy); darwin; `isQuitting = () => false`; `hideMainWindow` spy | emit `close` with `{ preventDefault }` spy | `preventDefault` once; `hideMainWindow` once; `win.hide` never |
| U10 | macOS close hides the main window | static | L1 | automated | source text of `platform/app-lifecycle.ts` | read file | contains no `dock.hide` |
| U11 | macOS close hides the main window | state-transition | L1 | automated | darwin; quitting flag starts `false`, set `true` after registration | emit `close` | `preventDefault` and `hideMainWindow` never called (getter read at event time) |
| U12 | macOS close hides the main window | decision-table | L1 | automated | win32 and linux; not quitting | emit `close` | `preventDefault` and `hideMainWindow` never called |
| U17 | macOS close hides the main window | state-transition | L1 | automated | darwin; fake `winA`, `winB` (`hide` spies); `let target = winA`; `hideMainWindow = () => target?.hide()`; register on `winA`, then `target = winB` | emit `close` on `winA` | `winB.hide` once; `winA.hide` never (event-time accessor, matches `mainWindow?.hide()`) |
| U13 | Last window closed quits on Linux and Windows | decision-table | L1 | automated | fake `app` (EventEmitter); win32 and linux; `hasMainWindow = false`, `isStartingUp = false`; `onQuit` spy | emit `window-all-closed` | `onQuit` called once per platform |
| U14 | Last window closed quits on Linux and Windows | decision-table | L1 | automated | darwin; no window; not starting up | emit `window-all-closed` | `onQuit` never called |
| U15 | Last window closed quits on Linux and Windows | decision-table | L1 | automated | linux; `hasMainWindow = true` | emit `window-all-closed` | `onQuit` never called |
| U16 | Last window closed quits on Linux and Windows | state-transition | L1 | automated | linux; no window; starting-up flag `true` at registration, flipped to `false` before second emit | emit twice | first emit: no call; second emit: `onQuit` once |

### Repo guard and regression

| id | scenario | technique | level | disposition | input | trigger | expected observable |
|----|----------|-----------|-------|-------------|-------|---------|---------------------|
| G1 | Platform-branch guard covers the migrated files | static | L2 | automated | `ALLOWLIST` without `lib/tray.ts` and `main.ts` | `no-direct-platform-branch.test.ts` | red before migration (offenders `main.ts:39/653/974`, `lib/tray.ts:98/101`); green after |
| G2 | Menu and bundled Node path stay in lib | regression | L2 | automated | unchanged `lib/app-menu.ts`, `lib/bundled-node.ts`, `lib/tray.ts` exports | electron vitest project (named files) | `src/lib/__tests__/tray-menu.test.ts`, `src/lib/__tests__/app-menu.test.ts`, `src/__tests__/app-menu.test.ts`, `src/__tests__/tray-icon-asset.test.ts`, `src/__tests__/no-dirname-chain-on-bundled-node-path.test.ts` all green; full electron suite has no failures beyond the recorded pre-change baseline (6 known: `server-lifecycle-spawn-options` ×5, `health-check` ×1) |
| G3 | (all) | static | L2 | automated | repo | `npm run lint` (tsc over `packages/*/src`) | zero new type errors |

### System / manual

| id | scenario | technique | level | disposition | input | trigger | expected observable |
|----|----------|-----------|-------|-------------|-------|---------|---------------------|
| S1 | (all — boot path) | smoke | L3 | automated (CI, dispatched) | packaged macOS `.app` from the PR branch | `CI Electron (on-demand)` dispatched with `legs=darwin` → `_electron-build.yml` step `Launch-smoke the .app` → `qa/tests/09-electron-mac-launch.sh` (not run by PR CI) | step passes for the reviewed head SHA; run URL recorded |
| M1 | Tray icon selection is centralized | exploratory | L3 | manual | packaged macOS app, light and dark menu bar | launch | tray icon visible and adapts (template image) |
| M2 | macOS close hides the main window | exploratory | L3 | manual | packaged macOS app | close main window (red button / ⌘W) | window hides; app keeps running; dock icon stays |
| M3 | macOS close hides the main window | exploratory | L3 | manual | after M2 (window hidden) | (a) tray "Show"; then close again and verify hidden; (b) dock-icon click | after (a) and after (b) independently: window visible and focused |
| M4 | macOS close hides the main window | exploratory | L3 | manual | packaged macOS app | tray "Quit" | app exits; close is not intercepted during quit |
| M5 | Last window closed quits on Linux and Windows | exploratory | L3 | manual (optional) | Linux or Windows build (`qa/Makefile`) | close the main window | app quits |

## Coverage

| Spec scenario | Rows |
|---|---|
| Tray icon selection is centralized | U1–U5, M1 |
| Linux ozone hint is applied before app ready | U6–U8 |
| macOS close hides the main window | U9–U12, U17, M2–M4 |
| Last window closed quits on Linux and Windows | U13–U16, M5 |
| Menu and bundled Node path stay in lib | G2 |
| Platform-branch guard covers the migrated files | G1 |
