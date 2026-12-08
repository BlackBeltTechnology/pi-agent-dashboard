## 1. Tests first (red)

- [ ] 1.0 Record the pre-change electron baseline before any edit: `cd packages/electron && npm test 2>&1 | tee /tmp/electron-baseline.log`. Known pre-existing failures on `develop` (unrelated, not repaired here): 5 in `src/__tests__/server-lifecycle-spawn-options.test.ts`, 1 in `src/__tests__/health-check.test.ts` (`timedOut: true`). Note the failing test names; 4.1 compares against them.
- [ ] 1.1 Add `packages/electron/src/__tests__/platform-tray-icon.test.ts` covering test-plan rows U1–U5. Mock `electron` (`vi.mock("electron", …)` with a `nativeImage.createFromPath` spy returning `{ setTemplateImage: vi.fn() }`, same pattern as `src/__tests__/app-menu.test.ts`). Import from `../platform/tray-icon.js`.
- [ ] 1.2 Add `packages/electron/src/__tests__/platform-app-lifecycle.test.ts` covering U6–U16 with fake `app` / `win` objects (`node:events` `EventEmitter` + spies, cast to the electron types). U10 reads `../platform/app-lifecycle.ts` source and asserts no `dock.hide`. U11/U16 flip the getter-backed flag after registration. U17 retargets the `hideMainWindow` accessor after registration. Covers U6–U17.
- [ ] 1.3 G1: in `packages/shared/src/__tests__/no-direct-platform-branch.test.ts` remove the `"packages/electron/src/lib/tray.ts"` and `"packages/electron/src/main.ts"` `ALLOWLIST` entries (and their comments).
- [ ] 1.4 Confirm red on the new files only: `cd packages/electron && npm test -- src/__tests__/platform-tray-icon.test.ts src/__tests__/platform-app-lifecycle.test.ts` fails on the missing `platform/` imports; `HOME=$(mktemp -d) npx vitest run packages/shared/src/__tests__/no-direct-platform-branch.test.ts` (repo root) lists `main.ts:39/653/974` and `lib/tray.ts:98/101`.

## 2. Create `packages/electron/src/platform/`

- [ ] 2.1 `platform/tray-icon.ts`: export `type TrayIconSpec`, pure `trayIconSpec(platform = process.platform)` (darwin → `{ file: "trayTemplate.png", template: true }`, win32 → `{ file: "icon.ico", template: false }`, else → `{ file: "icon.png", template: false }`) and `getTrayIcon({ resolvePath, platform? }): Electron.NativeImage` (`nativeImage.createFromPath(resolvePath(file))`, `setTemplateImage(true)` when `template`). U1–U5 green.
- [ ] 2.2 `platform/app-lifecycle.ts` (type-only `electron` imports): `configureAppSwitches(app, { platform?, env? } = {})` (unset or empty env var → switch), `attachCloseToHide(win, { isQuitting, hideMainWindow, platform? })` (handler calls `hideMainWindow()`, never a captured `win.hide()`), `registerWindowAllClosed(app, { hasMainWindow, isStartingUp, onQuit, platform? })` exactly per design D4. No `app.dock` access. U6–U17 green.
- [ ] 2.3 `platform/index.ts`: re-export `trayIconSpec`, `getTrayIcon`, `TrayIconSpec`, `configureAppSwitches`, `attachCloseToHide`, `registerWindowAllClosed`.

## 3. Migrate callers (behaviour-preserving)

- [ ] 3.1 `packages/electron/src/lib/tray.ts:97-105` (`createTray()`): replace the `process.platform` if/else with `const icon = getTrayIcon({ resolvePath: resourcePath });`. Keep `resourcePath()` (`:36`, `app.isPackaged` dev fallback) and every export unchanged; drop `nativeImage` from the `electron` import only if now unused.
- [ ] 3.2 `packages/electron/src/main.ts:38-41`: replace the ozone block with `configureAppSwitches(app);` at the same top-level position (after the CDP switch, pre-ready).
- [ ] 3.3 `packages/electron/src/main.ts:651-657` (inside `createMainWindow()`): replace the `close` handler with `attachCloseToHide(mainWindow, { isQuitting: () => isQuitting, hideMainWindow: () => mainWindow?.hide() });`. Keep the macOS comment; hide target stays the event-time global `mainWindow` — no `app.dock.hide()`.
- [ ] 3.4 `packages/electron/src/main.ts:971-977`: replace the `window-all-closed` handler with `registerWindowAllClosed(app, { hasMainWindow: () => mainWindow !== null, isStartingUp: () => isStartingUp, onQuit: requestQuit });`.
- [ ] 3.5 G1 green: `HOME=$(mktemp -d) npx vitest run packages/shared/src/__tests__/no-direct-platform-branch.test.ts`. `rg -n 'process\.platform' packages/electron/src/main.ts packages/electron/src/lib/tray.ts` returns only `main.ts` `log("platform=…")` (`:74`) and the `createAttachEvaluator({ platform: process.platform })` injection (`:311`).

## 4. Verify

- [ ] 4.1 G2 + all U rows: `cd packages/electron && npm test -- src/__tests__/platform-tray-icon.test.ts src/__tests__/platform-app-lifecycle.test.ts src/lib/__tests__/tray-menu.test.ts src/lib/__tests__/app-menu.test.ts src/__tests__/app-menu.test.ts src/__tests__/tray-icon-asset.test.ts src/__tests__/no-dirname-chain-on-bundled-node-path.test.ts` all green. Then full `cd packages/electron && npm test`: failing set ⊆ the 1.0 baseline (no new failures).
- [ ] 4.2 G3: `npm run lint` (repo root) — zero new type errors.
- [ ] 4.3 Root suite: `set -o pipefail; npm test 2>&1 | tee /tmp/pi-test.log` then grep the summary; no new failures.
- [ ] 4.4 Run the `review-code` skill on the diff; resolve findings.

## 5. Documentation

- [ ] 5.1 Scaffold `packages/electron/src/platform/AGENTS.md` (caveman rows for `tray-icon.ts`, `app-lifecycle.ts`, `index.ts`; `See change: electron-platform-extraction`).
- [ ] 5.1a Scaffold `packages/electron/src/__tests__/AGENTS.md` with rows for `platform-tray-icon.test.ts` (U1–U5) and `platform-app-lifecycle.test.ts` (U6–U17). Add a `__tests__/no-direct-platform-branch.test.ts` row to `packages/shared/src/AGENTS.md` (path-alphabetical; existing `__tests__/` row convention) recording the allowlist shrink (no `lib/tray.ts`, no `main.ts`). See change: electron-platform-extraction.
- [ ] 5.2 Update rows: `packages/electron/src/AGENTS.md` (`main.ts` row: lifecycle via `platform/app-lifecycle.ts`), `packages/electron/src/lib/tray.ts.AGENTS.md` + its `lib/AGENTS.md` summary (icon via `platform/tray-icon.ts:getTrayIcon`).
- [ ] 5.3 Delegate to DocScribe (caveman rule verbatim): in `docs/architecture.md` "Cross-OS Platform Primitives" replace the paragraph saying Electron-bound concerns remain in `lib/` with: tray icon + lifecycle in `packages/electron/src/platform/`; app menu stays in `lib/app-menu.ts`; bundled Node path stays in `lib/bundled-node.ts` (pure Node).
- [ ] 5.4 `CHANGELOG.md` `## [Unreleased]` one-line internal entry: Electron tray-icon and lifecycle platform branches extracted into `packages/electron/src/platform/`.

## 6. Smoke

- [ ] 6.1 S1: PR CI does not run the launch smoke (`ci.yml` never calls `_electron-build.yml`). Dispatch `CI Electron (on-demand)` on the pushed PR branch: `gh workflow run ci-electron.yml --ref <branch> -f legs=darwin`. Record the run URL with a passing `Launch-smoke the .app` step (`_electron-build.yml:930`, runs `qa/tests/09-electron-mac-launch.sh`) for the reviewed head SHA before merge. No workflow changes.
- [ ] 6.2 Manual on a packaged macOS app: M1 (tray icon visible, light/dark), M2 (close hides window, dock icon stays), M3 (hide → tray "Show" → visible+focused; hide again → dock click → visible+focused), M4 (tray "Quit" exits).
- [ ] 6.3 Optional M5: Linux or Windows VM via `qa/Makefile` — closing the main window quits the app.

## 7. Close-out

- [ ] 7.1 `npx openspec validate electron-platform-extraction --strict` green.
- [ ] 7.2 All tasks checked; hand off to the archive flow (not part of this list).
