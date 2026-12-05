# Tasks

Test tasks are folded from `test-plan.md`, one per scenario row. Within each group, write the tests first, see them fail, then implement.

## 1. Emit the per-arch macOS ZIP

- [ ] 1.1 Test: mac target list contains zip (test-plan #E1). Exemplar: `packages/electron/src/__tests__/build-config-parity.test.ts`. Triple: `electron-builder.yml` · parity test parses `mac.target` · equals `["dmg","zip"]`.
- [ ] 1.2 Test: RELEASES_URL matches publish owner/repo, case-insensitive (test-plan #E18). Exemplar: `packages/electron/src/__tests__/build-config-parity.test.ts`. Triple: `RELEASES_URL` export + `electron-builder.yml` `publish` · parity compare, lowercased · URL equals `https://github.com/<owner>/<repo>/releases`.
- [ ] 1.3 Test: darwin invocations name no mac target and keep the arch `artifactName` override (test-plan #E2). Exemplar: `packages/shared/src/__tests__/publish-workflow-contract.test.ts`. Triple: `_electron-build.yml` darwin step + `build-installer.sh` darwin path · contract test reads both · `electron-builder --mac --prepackaged` with no `dmg`/`zip` token, and the `-c.mac.artifactName='PI-Dashboard-${version}-<arch>.${ext}'` override present.
- [ ] 1.4 Test: ZIP manifest diff detects corruption (test-plan #E16). Exemplar: `packages/electron/src/__tests__/scan-packaged-symlinks.test.ts`. Triple: a source `.app` fixture vs a copy with (a) one flipped byte, (b) a symlink replaced by a regular file, (c) a changed mode bit · run `packages/electron/scripts/zip-roundtrip-check.sh` · each case exits ≠0 naming the path; an identical copy exits 0.
- [ ] 1.5 Implement:
  - `packages/electron/electron-builder.yml`: `mac.target: [dmg, zip]`.
  - `_electron-build.yml` darwin step and `build-installer.sh`: change `--mac dmg` to `--mac`, keeping `--prepackaged`, the arch `artifactName` override and `--publish never`.
  - Update the stale comments (`_electron-build.yml` l.544, 563-568; `build-installer.sh` l.15, 363, 383, output listing ~l.492; `tests/e2e-electron/dmg-build-launch.electron.spec.ts:6`).
  - Add `packages/electron/scripts/zip-roundtrip-check.sh <src.app> <zip>`. It extracts the ZIP with `ditto -x -k` into `$RUNNER_TEMP`/`mktemp -d` (never under `out/`) and diffs the sorted manifests: files as path · mode · sha256, symlinks as path · readlink. It then runs `codesign-strict-check.sh` on the extracted `.app` and requires equal `codesign --verify --deep --strict` exit statuses for source and extracted.
  - Add a darwin step in `_electron-build.yml` after the min-system-version injection that runs the script.
  - Update the `packages/electron/AGENTS.md` and `packages/electron/scripts/AGENTS.md` rows.

  Verify: tasks 1.1–1.4 pass, and `grep -rn -- '--mac dmg' packages/electron .github tests` is empty.
- [ ] 1.6 CI: ZIP round-trip on real artifacts (test-plan #E15). Exemplar: the existing darwin steps in `.github/workflows/_electron-build.yml` (`codesign-strict-check.sh` step). Triple: both darwin legs of a pre-merge `ci-electron.yml` dispatch (unsigned; skill `validate-ci-workflow-pre-merge`) · the ZIP integrity step runs · it is green on arm64 and x64, the artifacts per arch are `.dmg`, `.zip`, `.zip.blockmap` and `latest-mac.yml`, and nothing is extracted under `out/`. Record the measured ZIP sizes in the PR.
- [ ] 1.7 Manual: local single-arch build emits the ZIP (test-plan: manual-only, #E17). On a darwin host, run `npm run electron:build`. `out/` holds `PI-Dashboard-<v>-<arch>.zip`, listed in `latest-mac.yml` with a matching sha512 (`shasum -a 512 <zip> | xxd -r -p | base64`).

## 2. Merge + verify gate in publish

- [ ] 2.1 Test: merge keeps ZIPs and is deterministic (test-plan #E5). Exemplar: `scripts/__tests__/merge-latest-yml.test.mjs`. Triple: arm64 + x64 fixtures with DMG+ZIP each · merge on sorted args twice, and on reversed args passed through `LC_ALL=C sort` · 4 entries, byte-identical output, root `path`/`sha512` equal to the arm64 leg's first entry.
- [ ] 2.2 Test: mac verify passes a consistent set (test-plan #E6). Exemplar: `scripts/__tests__/merge-latest-yml.test.mjs`. Triple: merged yml + 2 darwin dirs with matching files · `--verify <yml> --version 0.13.0 --platform mac <dirs>` · exit 0, no `::error::`.
- [ ] 2.3 Test: exactly one ZIP per arch, BVA 0/1/2 (test-plan #E7). Exemplar: `scripts/__tests__/merge-latest-yml.test.mjs`. Triple: arm64 dir with 0, 1 or 2 listed ZIPs · mac verify · 0 → exit ≠0 naming the missing ZIP; 1 → pass; 2 → exit ≠0 naming the duplicate.
- [ ] 2.4 Test: every entry's hash and size are checked (test-plan #E8). Exemplar: `scripts/__tests__/merge-latest-yml.test.mjs`. Triple: {ZIP, DMG} × {sha512 wrong, size wrong} · mac verify · all 4 exit ≠0 naming file + field.
- [ ] 2.5 Test: version and filename token (test-plan #E9). Exemplar: `scripts/__tests__/merge-latest-yml.test.mjs`. Triple: (a) root `version: 0.12.9` vs `--version 0.13.0`; (b) entry `PI-Dashboard-0.12.9-arm64.zip` · mac verify · both exit ≠0.
- [ ] 2.6 Test: root keys and OS gate (test-plan #E10). Exemplar: `scripts/__tests__/merge-latest-yml.test.mjs`. Triple: (a) root `path` ≠ `files[0]`; (b) root `sha512` ≠ `files[0]`; (c) `minimumSystemVersion` absent · mac verify · each exits ≠0.
- [ ] 2.7 Test: extra entry fails, blockmap ignored (test-plan #E11). Exemplar: `scripts/__tests__/merge-latest-yml.test.mjs`. Triple: (a) listed `foo.zip` with no file; (b) `…-arm64.zip.blockmap` in the dir · mac verify · (a) exits ≠0 "extra entry"; (b) passes.
- [ ] 2.8 Test: Windows ZIPs don't satisfy the mac check (test-plan #E12). Exemplar: `scripts/__tests__/merge-latest-yml.test.mjs`. Triple: `electron-win32-x64/…/PI-Dashboard-win32-x64.zip` present, darwin arm64 with a DMG and no ZIP · mac verify over the `electron-darwin-*` dirs · exit ≠0 naming the arm64 ZIP.
- [ ] 2.9 Test: Windows verify unchanged (test-plan #E13). Exemplar: the existing Windows cases in `scripts/__tests__/merge-latest-yml.test.mjs`. Triple: existing Windows fixtures + call shape without `--platform` · existing cases · all pass unmodified.
- [ ] 2.10 Test: updater routing contract, arm64/x64 (test-plan #E3). Exemplar: `packages/electron/src/__tests__/update-min-system-version.test.ts`. Triple: merged fixture as `ResolvedUpdateFileInfo`s (`url: new URL(...)`) · real `MacUpdater.filterFilesForArch` + `Provider.findFile(files,"zip",["pkg","dmg"])` from electron-updater 6.8.9 · `isArm64Mac=true` → `…-arm64.zip`; `false` → `…-x64.zip`.
- [ ] 2.11 Test: DMG-only metadata has no ZIP (test-plan #E4). Exemplar: `packages/electron/src/__tests__/update-min-system-version.test.ts`. Triple: DMG-only fixture (the v0.12.0 shape) · `findFile(files,"zip",["pkg","dmg"])` · `undefined`.
- [ ] 2.12 Test: publish wiring contract (test-plan #E14). Exemplar: `packages/shared/src/__tests__/publish-workflow-contract.test.ts`. Triple: `.github/workflows/publish.yml` · contract test · the macOS merge `find` is piped to `LC_ALL=C sort`; the "Verify merged macOS update metadata" step sits after the merge and before `softprops/action-gh-release`; the assert step has a `dmg⇒zip` check scoped to `electron-darwin-*`.
- [ ] 2.13 Implement:
  - `scripts/merge-latest-yml.py`: flag parsing (`--verify <yml> --version <v> [--platform win|mac] <dir>...`, default `win`) and the mac verify per design D3. Update the docstring and `scripts/merge-latest-yml.py.AGENTS.md` (`See change: add-macos-update-zip`).
  - `publish.yml`: `| LC_ALL=C sort` on the macOS merge, the new verify step, and the scoped `dmg⇒zip` assertion.

  Verify: tasks 2.1–2.12 pass.

## 3. Consented update attempt (updater core)

- [ ] 3.1 Test: background errors stay silent (test-plan #X1). Exemplar: `packages/electron/src/__tests__/app-updater.test.ts`. Triple: `error` ETIMEDOUT during the interval check, state `idle` · interval fires · logged at warn; no `onDownloadError`.
- [ ] 3.2 Test: a consented failure reports once, with its version (test-plan #X2). Exemplar: `packages/electron/src/__tests__/app-updater.test.ts`. Triple: `downloadUpdate()` rejects and `error` is emitted with the same Error · `downloadAndInstall("0.13.0")` · exactly 1 `onDownloadError({version:"0.13.0"})`; state `idle`.
- [ ] 3.3 Test: ZIP-missing cause (test-plan #X3). Exemplar: the `classifyUpdateError` cases in `packages/electron/src/__tests__/app-updater.test.ts`. Triple: Error `code: ERR_UPDATER_ZIP_FILE_NOT_FOUND` · `describeUpdateError(err,"darwin")` · cause mentions "no macOS update package" and "DMG".
- [ ] 3.4 Test: platform-aware causes (test-plan #X4). Exemplar: the `classifyUpdateError` cases in `packages/electron/src/__tests__/app-updater.test.ts`. Triple: a signature Error on darwin/win32/linux, plus an unknown Error · `describeUpdateError` · darwin → "macOS rejected the update's signature…"; the others → generic signature text without "macOS"/"DMG"; unknown → generic cause.
- [ ] 3.5 Test: Squirrel failure in staging (test-plan #X5). Exemplar: `packages/electron/src/__tests__/app-updater.test.ts` (extend the seam with a fake native `autoUpdater`). Triple: darwin, after electron-updater's `update-downloaded` (state `staging`), an `error` is emitted · Squirrel failure · 1 `onDownloadError`; state `idle`.
- [ ] 3.6 Test: staging timeout at the boundary (test-plan #X6). Exemplar: the fake-timer cases in `packages/electron/src/__tests__/app-updater.test.ts`. Triple: darwin `staging`, no native event, no error · advance 29m59s, then 1s · no report at 29:59; at 30:00 one `onDownloadError` with the staging-timeout cause, state `idle`, and the next interval check calls `checkForUpdates()`.
- [ ] 3.7 Test: check errors not attributed after staging (test-plan #X7). Exemplar: `packages/electron/src/__tests__/app-updater.test.ts`. Triple: state `downloaded` (Later), interval check in flight, `error` ECONNREFUSED · interval fires · no `onDownloadError`; logged as a check error.
- [ ] 3.8 Test: non-check error in `downloaded` reports (test-plan #X8). Exemplar: `packages/electron/src/__tests__/app-updater.test.ts`. Triple: state `downloaded`, no check in flight, `error` emitted · quitAndInstall failure · 1 `onDownloadError`.
- [ ] 3.9 Test: one report per attempt, BVA 1/2/3 errors (test-plan #X9). Exemplar: `packages/electron/src/__tests__/app-updater.test.ts`. Triple: 3 `error` events in one attempt · consecutive emits · `onDownloadError` called once.
- [ ] 3.10 Test: scheduled checks skipped during download (test-plan #F1). Exemplar: the schedule cases in `packages/electron/src/__tests__/app-updater.test.ts`. Triple: state `downloading` from launch · advance 60 s, then 24 h · 0 `checkForUpdates` calls; after `update-downloaded` (non-darwin) the next interval check calls it once.
- [ ] 3.11 Test: scheduled checks skipped during staging (test-plan #F2). Exemplar: `packages/electron/src/__tests__/app-updater.test.ts`. Triple: darwin `staging` · interval fires · 0 calls; after the native `update-downloaded` the state is `downloaded` and the next interval check runs.
- [ ] 3.12 Test: manual check returns `pending` (test-plan #F3). Exemplar: the `checkForUpdatesNow` cases in `packages/electron/src/__tests__/app-updater.test.ts`. Triple: state `downloading` (0.13.0) · `checkForUpdatesNow()` · `{type:"pending",version:"0.13.0"}`; `checkForUpdates` not called.
- [ ] 3.13 Test: attempt replacement (test-plan #F5). Exemplar: `packages/electron/src/__tests__/app-updater.test.ts`. Triple: `downloaded` for 0.13.0 · `downloadAndInstall("0.13.1")`, then an `error` · the report carries `version:"0.13.1"`; no report for 0.13.0.
- [ ] 3.14 Test: retry after failure resets the budget (test-plan #F6). Exemplar: `packages/electron/src/__tests__/app-updater.test.ts`. Triple: a failed attempt (state `idle`) · second `downloadAndInstall` + `error` · a second `onDownloadError` fires.
- [ ] 3.15 Test: dev mode unchanged (test-plan #F7). Exemplar: the existing dev-skip case in `packages/electron/src/__tests__/app-updater.test.ts`. Triple: `ELECTRON_DEV=1` · `initAutoUpdater` · no-op cleanup; no timers; `checkForUpdates` never called.
- [ ] 3.16 Implement `packages/electron/src/lib/app-updater.ts` per design D5:
  - states `idle/downloading/staging/downloaded`, with darwin `staging` via Electron's native `autoUpdater`;
  - `STAGING_TIMEOUT_MS = 30 * 60_000`;
  - `downloadAndInstall(version)`;
  - the `checkInFlight` marker;
  - `reportAttemptFailure`;
  - `describeUpdateError(err, platform)`;
  - the `onDownloadError` callback;
  - `ManualCheckResult` `pending`;
  - skipping of the initial and interval checks.

  Update `packages/electron/src/lib/app-updater.ts.AGENTS.md`. Verify: tasks 3.1–3.15 pass, and `npx tsc --noEmit -p packages/electron` is clean.

## 4. Dialogs (testable module + wiring)

- [ ] 4.1 Test: failure dialog content and actions (test-plan #X10). Exemplar: `packages/electron/src/__tests__/doctor-window.test.ts` (vi.mock("electron") harness; the new module takes deps as arguments, so the fakes are plain functions). Triple: `showUpdateFailureDialog({cause,logPath})` with fake `showMessageBox`/`openExternal`/`resetQuitState` · response 0, then response 1 · 0 → `openExternal(RELEASES_URL)` once; 1 → no open; the message holds the cause and logPath both times; `resetQuitState` called once.
- [ ] 4.2 Test: main.ts wiring pin (test-plan #X11). Exemplar: `packages/electron/src/__tests__/quit-rejection-owner.test.ts`. Triple: `packages/electron/src/main.ts` source · structural pin · `startUpdaters` passes `safeOpenExternal` and a closure assigning `isQuitting = false` to `showUpdateFailureDialog`, and passes the consented version to `downloadAndInstall`.
- [ ] 4.3 Test: the manual-check fourth dialog (test-plan #F4). Exemplar: the mocked-electron style of `packages/electron/src/__tests__/app-updater.test.ts` (new `app-menu.test.ts`). Triple: mocked `checkForUpdatesNow` → `pending` · `handleCheckForUpdates()` · one dialog mentioning "already downloading" and the version.
- [ ] 4.4 Implement:
  - new `packages/electron/src/lib/update-dialogs.ts` (`showUpdateFailureDialog`, `RELEASES_URL`);
  - `main.ts` `startUpdaters()` wiring (`dialog.showMessageBox`, `safeOpenExternal`, an `isQuitting = false` reset closure, `downloadAndInstall(version)`), with `onError` staying silent;
  - an `app-menu.ts` `handleCheckForUpdates()` `pending` branch.

  Add the `update-dialogs.ts` row to `packages/electron/src/lib/AGENTS.md` and update the `main.ts`/`app-menu.ts` rows. Verify: tasks 4.1–4.3 and 1.2 pass.
- [ ] 4.5 Manual: end-to-end failure on a real packaged app (test-plan: manual-only, #X12). Build a scratch checkout at `npm pkg set version=0.0.1 -w packages/electron` and click **Download** (and "Restart Now" on the ZIP path):
  - the ZIP-missing or the signature dialog appears;
  - "Open Releases Page" opens the browser;
  - closing the window hides to tray afterwards.

  Screenshots go in the PR.

## 5. Docs + full gate

- [ ] 5.1 Delegate to DocScribe (caveman style):
  - the release-process doc gets the macOS ZIP asset, the verify gate and the `LC_ALL=C` sorted merge;
  - `docs/faq.md` gets "macOS app finds an update but won't install it": DMG-only releases ≤ v0.12.x; ad-hoc → signed needs a one-time DMG reinstall; the `macos-notarization` prerequisite; the log path.

  Verify: the sections exist, and `kb_search "macOS update zip"` returns them.
- [ ] 5.2 `CHANGELOG.md` `## [Unreleased]`: add a Fixed entry plus a note that macOS users reinstall once from the DMG for the first signed + ZIP release. Verify: the entry is present.
- [ ] 5.3 Full gate: `set -o pipefail; npm test 2>&1 | tee /tmp/pi-test.log` green, and `npm run quality:changed` clean. Verify: the log summary grep shows zero failures.

## Workflow follow-up

- First tag after merge: confirm that the published `latest-mac.yml` lists both ZIPs and both DMGs (`curl -sL …/releases/download/v<v>/latest-mac.yml`).
- When `macos-notarization` is implemented: keep `electron-builder --mac` (no CLI target), and extend its fail-closed signature verification to the ZIP. After it ships, install that signed release and confirm that the next release auto-updates end to end on arm64 and x64.
