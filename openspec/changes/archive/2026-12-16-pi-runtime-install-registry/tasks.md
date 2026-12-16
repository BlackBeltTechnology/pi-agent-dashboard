# Tasks

## 1. Path derivation and validation (shared)

Blocked by: none

- [x] 1.1 Add `derivePiInstall(path)` in `packages/shared/src/pi-installs/derive.ts`: expand `~/`, reject relative paths, accept a package folder, `dist/cli.js`, `dist/index.js` or a `pi` executable, return `{ pkgDir, spawnEntry, moduleEntry, version }` or a short reason. Verify with tasks 1.3-1.7. Seam: `derivePiInstall`.
- [x] 1.2 Make `validatePiOverridePath` accept a package folder and map a wrong-lane entry file to the right entry, keeping the missing-path and no-version rejections. Verify with the existing `validate` cases plus 1.3-1.4. Seam: `validatePiOverridePath`.
- [x] 1.3 Unit test, folder input: exemplar `packages/shared/src/pi-installs/__tests__/candidates.test.ts`, file `packages/shared/src/pi-installs/__tests__/derive.test.ts`. Triple: folder with package.json + dist/cli.js + dist/index.js · derivePiInstall · spawnEntry, moduleEntry and version returned. (test-plan #E1)
- [x] 1.4 Unit test, `dist/index.js` input in the same file: `dist/index.js` path · derivePiInstall · same package dir and spawnEntry = dist/cli.js. (test-plan #E2)
- [x] 1.5 Unit test, tilde in the same file: `~/x/pi` · derivePiInstall · `~` expanded to the home directory before the exists check. (test-plan #E3)
- [x] 1.6 Unit test, relative path in the same file: `./rel/pi` · derivePiInstall · rejected, message names an absolute path or `~/`. (test-plan #E4)
- [x] 1.7 Unit test, folder with no pi in the same file: folder without a pi package · derivePiInstall · rejected with "No pi found there". (test-plan #E5)

## 2. Registry store and endpoints (server)

Blocked by: 1

- [x] 2.1 Add a registry store for `~/.pi/dashboard/pi-installs.json` (atomic tmp + rename, re-read per GET) holding `{ id, path, spawnEntry, moduleEntry, addedAt }`. Verify a store test that add, list and remove survive a new store instance. Seam: `POST /api/pi/installs`.
- [x] 2.2 Add `POST /api/pi/installs`, `DELETE /api/pi/installs/:id`, and include added installs (`removable`, `tooOld`, `missing` flags) in `GET /api/pi/installs`, behind `networkGuard`, one audit log line per add and remove. Verify with tasks 2.4-2.7. Seam: `POST /api/pi/installs`, `DELETE /api/pi/installs/:id`.
- [x] 2.3 Make `POST /api/pi/runtime` take a registry id or path, derive both entries, refuse a below-floor install, and clear both overrides for Built-in. Verify with tasks 2.4-2.6. Seam: `POST /api/pi/runtime`.
- [x] 2.4 Route test, below floor: exemplar `packages/server/src/__tests__/pi-runtime-routes.test.ts` (same file). Triple: version 1.6.2 with floor 1.8.0 · add then select · listed with `tooOld`, select returns 400 and no override is written. (test-plan #E6)
- [x] 2.5 Route test, atomic write in the same file: persist throws · POST /api/pi/runtime · 500 envelope and neither override changed. (test-plan #X1)
- [x] 2.6 Route test, guard in the same file: request from a non-allowed network · POST /api/pi/installs · rejected the same way as /api/pi/runtime. (test-plan #X2)
- [x] 2.7 Route test, missing path in the same file: an added path removed from disk · GET /api/pi/installs · row has `missing` and cannot be selected. (test-plan #X3)

## 3. Picker UI (client)

Blocked by: 2

- [x] 3.1 Extract the picker rules into a pure `resolvePickerState(saved, installs)` in `packages/client/src/components/settings/pi-runtime-state.ts`: match the saved pin to a row by package directory, show an unmatched pin as "Current", open Advanced when the lanes differ. Verify with tasks 3.3-3.4. Seam: `resolvePickerState`.
- [x] 3.2 Rebuild `PiRuntimeSection.tsx` as the accepted mock: kit `ItemRow` list with a radio, "Add a pi" field with Browse, ⋮ Remove on added rows, one-line hints, "Too old" rows disabled, collapsed Advanced for the server-imports lane. Register `useSettingsDraftSource({ id: "pi-runtime", page: "pi", … })` so the shell Save bar commits; remove the Apply button, `window.confirm` and "Keep both in sync". Verify against `mockups/2026-12-15-pi-runtime-simple` in the mock site and with tasks 3.3-3.4 and 4.1-4.3. Seam: `PiRuntimeSection` with mocked `/api/pi/*`.
- [x] 3.3 Unit test, saved pin: exemplar `packages/shared/src/pi-installs/__tests__/installs.test.ts`, file `packages/client/src/components/settings/__tests__/pi-runtime-state.test.ts`. Triple: saved pin matches an added install / matches none / absent · resolvePickerState · that row selected / "Current" row selected / Built-in selected. (test-plan #E7)
- [x] 3.4 Unit test, split lanes in the same file: saved spawn and import in different package dirs · resolvePickerState · Advanced expanded and the difference reported. (test-plan #F3)
- [x] 3.5 Update `PiRuntimeSection.tsx.AGENTS.md`, the settings `AGENTS.md` rows and any `docs/` page that describes the picker (delegate `docs/` prose to DocScribe, caveman style). Verify `rg "Keep both in sync" docs packages/client/src` finds no stale description.

## 4. End to end

Blocked by: 3

- [x] 4.1 Playwright test, discard: exemplar `tests/e2e/pi-runtime-picker.spec.ts` (same file). Triple: saved = Built-in, another row selected · press Discard · saved row selected again and zero POSTs. (test-plan #F1)
- [x] 4.2 Playwright test, no local Apply in the same file: any row selected · render then press Save · no Apply button or confirm dialog, exactly one POST /api/pi/runtime. (test-plan #F2)
- [x] 4.3 Playwright test, reload in the same file: add a fixture pi folder, select, Save · reload the page · the row is still selected and `tool-overrides.json` holds both entries. (test-plan #F4)
- [x] 4.4 Manual: compare the picker with the accepted mock in light and dark themes and at 375px width. (test-plan #F5, manual-only)
- [x] 4.5 Windows L2 smoke: exemplar `qa/tests/windows-nsis-launch.ps1`, file `qa/tests/pi-runtime-registry.ps1`. Triple: real `npm i -g @earendil-works/pi-coding-agent` on Windows, POST /api/pi/installs with the npm `pi.cmd` shim path and with the package folder · select and Save via POST /api/pi/runtime · both entries derived, `tool-overrides.json` holds `dist\cli.js` and `dist\index.js`, a spawned session reports that pi version. (test-plan #X4)
- [x] 4.6 Linux and macOS L2 smoke: exemplar `qa/tests/01-install.sh`, file `qa/tests/pi-runtime-registry.sh`. Triple: real npm global, nvm and symlinked-bin installs · add each by folder and by bin path, select, restart the server · each resolves both entries and survives the restart; a folder with no pi is rejected. (test-plan #X5)
- [x] 4.7 Electron launch check: exemplar `qa/tests/09-electron-mac-launch.sh`, file `qa/tests/pi-runtime-electron.sh`. Triple: packaged app with the bundled pi, plus a user-added npm global pi · select the added pi and Save · the bundled-app server resolves the added pi; selecting Built-in returns to the bundled pi inside `Resources`. (test-plan #X6)
- [x] 4.8 Run tasks 4.1-4.3 on a freshly started docker harness (`docker/test-up.sh` with `PI_E2E_SEED=1`) and record the pass count in the PR. (test-plan #F4)
