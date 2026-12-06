## Why

The archived parent `2026-05-10-consolidate-platform-handlers` moved pure-Node cross-OS branches into `packages/shared/src/platform/` and synced a `platform-primitives` requirement ("Electron platform module for Electron-API concerns") prescribing a companion `packages/electron/src/platform/` module. That module was never built. The requirement also drifted from the code: it names signatures that do not exist, claims a darwin "dock-hide" that the code never did, and lists a menu and bundled-Node module that later changes reshaped.

Five Electron-API-bound `process.platform` branches are still inline (verified on `develop` 2026-12-07):

- `packages/electron/src/lib/tray.ts:97-105` — `createTray()` picks `trayTemplate.png` (+ `setTemplateImage(true)`) / `icon.ico` / `icon.png` via `nativeImage.createFromPath(resourcePath(...))`
- `packages/electron/src/main.ts:38-41` — linux `ozone-platform-hint=auto` switch at module top level (pre-ready)
- `packages/electron/src/main.ts:651-657` — darwin close handler in `createMainWindow()`: `event.preventDefault(); mainWindow?.hide()` unless `isQuitting`
- `packages/electron/src/main.ts:971-977` — `window-all-closed` → `requestQuit()` on non-darwin when no main window and not starting up

These are the cheap, behaviour-preserving cases. Two other items listed by the old requirement stay put:

- **App menu** — `lib/app-menu.ts:236` `setupAppMenu()` now holds a whole darwin template wired to about 8 module-local handlers. The Win/Linux path is already a pure, unit-tested `buildWinLinuxMenuTemplate()` (archived `electron-menu-submenus`). Moving the menu would be a large move, not an extraction.
- **Bundled Node path** — `lib/bundled-node.ts:35-44` (`getBundledNodePath()`) is pure Node (no `electron` import), returns `string | null` after an `existsSync` check, is called from `lib/doctor.ts`, `lib/runtime-overlay-main.ts` and `getBundledNodeDir()`, and is guarded by `no-dirname-chain-on-bundled-node-path.test.ts`.

## What Changes

- Add `packages/electron/src/platform/` (behaviour-preserving, injectable `platform`):
  - `tray-icon.ts` — pure `trayIconSpec(platform?)` → `{ file, template }` + `getTrayIcon({ resolvePath, platform? }): NativeImage` (calls `setTemplateImage(true)` when `template`)
  - `app-lifecycle.ts` — `configureAppSwitches(app, { platform?, env? })`, `attachCloseToHide(win, { isQuitting, hideMainWindow, platform? })`, `registerWindowAllClosed(app, { hasMainWindow, isStartingUp, onQuit, platform? })`. Type-only `electron` imports.
  - `index.ts` — barrel
- Migrate `lib/tray.ts` (keeps `resourcePath()` and all exports) and the three `main.ts` sites. macOS close keeps `mainWindow?.hide()` (injected as `hideMainWindow`, read at event time) — **no** `app.dock.hide()`.
- Tighten the repo guard: drop `packages/electron/src/lib/tray.ts` and `packages/electron/src/main.ts` from the `no-direct-platform-branch.test.ts` allowlist.
- MODIFY the `platform-primitives` requirement to match: correct signatures, hide-window semantics, menu and bundled Node marked out of scope.
- Verification: unit tests in the electron vitest project (full suite compared to a recorded baseline — 6 unrelated failures pre-exist on `develop`), `qa/tests/09-electron-mac-launch.sh` via a dispatched `CI Electron (on-demand)` `legs=darwin` run, and a short manual tray/close checklist.
- **Not breaking** — internal refactor; no REST/WebSocket/CLI/IPC surface changes.

## Capabilities

### New Capabilities
_(none)_

### Modified Capabilities
- `platform-primitives`: "Electron platform module for Electron-API concerns" is rescoped to tray icon + app lifecycle, its signatures are corrected, and the darwin close semantics are fixed to "hide main window".

## Discipline Skills

- `review-code` — non-trivial refactor of Electron main-process wiring; run before commit once tests pass.
- No other `eng-disciplines` checkpoint applies: no auth/untrusted input, no latency budget, no new endpoint/job, no irreversible step.

## Impact

- **Files added**: `packages/electron/src/platform/{tray-icon,app-lifecycle,index}.ts`, `packages/electron/src/platform/AGENTS.md`, `packages/electron/src/__tests__/AGENTS.md`, `packages/electron/src/__tests__/platform-tray-icon.test.ts`, `packages/electron/src/__tests__/platform-app-lifecycle.test.ts`
- **Files touched (production)**: `packages/electron/src/lib/tray.ts`, `packages/electron/src/main.ts`
- **Files touched (tests)**: `packages/shared/src/__tests__/no-direct-platform-branch.test.ts` (allowlist shrink)
- **Docs**: `packages/electron/src/AGENTS.md`, `lib/AGENTS.md`, `lib/tray.ts.AGENTS.md`, `packages/shared/src/AGENTS.md` (guard row) rows; `docs/architecture.md` "Cross-OS Platform Primitives" paragraph via DocScribe
- **Dependencies**: none added or removed
- **Contention**: `add-bundle-mode-marker` edits `main.ts` startup error arms (different region, lands after this change)
- **Rollback**: single revert; no data, config or API migration
- **Out of scope**: moving `lib/app-menu.ts` or `lib/bundled-node.ts`; the remaining allowlisted Electron files (`dependency-detector`, `doctor`, `server-lifecycle`, `app-menu`, `bundled-node`, `dependency-installer`); deleting `lib/tray.ts`
