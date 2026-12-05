# Test Plan — add-macos-update-zip

Stage: design   Generated: 2026-12-04

Hard gate: one gap (bound on macOS staging) was resolved by the operator as **30 minutes → report as failure** and folded into the spec and design. No open clarifications.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | ebp: per-arch update ZIP | config contract | L1 | automated | `packages/electron/electron-builder.yml` | `build-config-parity.test.ts` parses `mac.target` | target list === `["dmg","zip"]` |
| E2 | ebp MOD: Cross-platform build script / DMG configuration | workflow-text contract | ci | automated | `_electron-build.yml` darwin step + `build-installer.sh` darwin path | contract test reads both files | invocation matches `electron-builder --mac --prepackaged` with no `dmg`/`zip` target token; `-c.mac.artifactName='PI-Dashboard-${version}-${{ matrix.arch }}.${ext}'` (CI) / `…-<arch>…` (local) is present |
| E3 | ebp: arch token routing | EP (arm64 / x64) | L1 | automated | merged fixture `files[]` = arm64.dmg, arm64.zip, x64.dmg, x64.zip (URL objects) | real `MacUpdater.filterFilesForArch(files, isArm64Mac)` + `Provider.findFile(files,"zip",["pkg","dmg"])` | `isArm64Mac=true` → `PI-Dashboard-<v>-arm64.zip`; `false` → `PI-Dashboard-<v>-x64.zip` |
| E4 | ebp: per-arch update ZIP (negative) | EP (invalid class) | L1 | automated | DMG-only fixture `files[]` (today's v0.12.0 shape) | `findFile(files,"zip",["pkg","dmg"])` | returns `undefined` (the condition that triggers `ERR_UPDATER_ZIP_FILE_NOT_FOUND`) |
| E5 | ci: merge keeps ZIPs + deterministic | decision table (input order) | L1 | automated | arm64 + x64 `latest-mac.yml` fixtures, each DMG+ZIP | `merge-latest-yml.py` on sorted args, run twice; also on reversed args fed through `LC_ALL=C sort` | 4 entries in `files[]`; byte-identical output across runs; root `path`/`sha512` = arm64 leg's first entry |
| E6 | ci: verify passes consistent set | EP (valid) | L1 | automated | merged yml + 2 darwin dirs with matching DMG/ZIP/blockmap files, `--version 0.13.0` | `--verify <yml> --version 0.13.0 --platform mac <dirs>` | exit 0, no `::error::` |
| E7 | ci: one ZIP per arch | BVA (0 / 1 / 2 ZIPs per arch) | L1 | automated | arm64 dir with 0 ZIPs; with 2 ZIPs (`…-arm64.zip` + stray `…-arm64-copy.zip` listed) | `--verify … --platform mac` | 0 → exit ≠0 naming missing arm64 ZIP; 1 → pass; 2 → exit ≠0 naming the duplicate |
| E8 | ci: every entry hash/size | decision table (entry kind × field) | L1 | automated | one fixture per cell: {ZIP, DMG} × {sha512 wrong, size wrong} | `--verify … --platform mac` | each of the 4 cases → exit ≠0 naming file + field |
| E9 | ci: version + filename token | EP | L1 | automated | (a) root `version: 0.12.9` with `--version 0.13.0`; (b) entry `PI-Dashboard-0.12.9-arm64.zip` | `--verify … --platform mac` | both → exit ≠0 naming the mismatch |
| E10 | ci: root keys + OS gate | decision table | L1 | automated | (a) root `path` ≠ `files[0].url`; (b) root `sha512` ≠ `files[0].sha512`; (c) `minimumSystemVersion` absent | `--verify … --platform mac` | each → exit ≠0 |
| E11 | ci: extra entry / blockmap not an installer | EP | L1 | automated | (a) `files[]` lists `foo.zip` with no file; (b) dir holds `…-arm64.zip.blockmap` | `--verify … --platform mac` | (a) exit ≠0 "extra entry"; (b) blockmap ignored, pass |
| E12 | ci: Windows ZIPs don't satisfy mac | EP (cross-platform decoy) | L1 | automated | `electron-win32-x64/…/PI-Dashboard-win32-x64.zip` present; darwin arm64 dir has DMG, no ZIP | `--verify … --platform mac electron-darwin-*` | exit ≠0 naming arm64 ZIP missing |
| E13 | ci: Windows verify unchanged | regression (EP) | L1 | automated | existing Windows fixtures + call shape without `--platform` | existing test cases | all existing Windows assertions still pass unmodified |
| E14 | ci: publish wiring | workflow-text contract | ci | automated | `.github/workflows/publish.yml` | contract test | macOS merge `find` piped to `LC_ALL=C sort`; "Verify merged macOS update metadata" step present, after the merge, before `softprops/action-gh-release`; assert step has a `dmg⇒zip` check scoped to `electron-darwin-*` |
| E15 | ebp: ZIP round-trip integrity | state (real artifact) | electron | automated | both darwin legs of `ci-electron.yml` dispatch, unsigned build | ZIP integrity step: `ditto -x -k` → `$RUNNER_TEMP/zipcheck`, manifest diff, `codesign-strict-check.sh`, verify parity | step green on arm64 and x64; uploaded artifacts per arch = `.dmg`, `.zip`, `.zip.blockmap`, `latest-mac.yml`; nothing extracted under `out/` |
| E16 | ebp: ZIP round-trip integrity (negative) | fault injection (corrupt archive) | L1 | automated | integrity step's manifest-diff logic, extracted as a script, run on a source `.app` fixture vs a copy with (a) one byte flipped in a file, (b) a symlink replaced by a regular file, (c) a mode bit changed | run the manifest diff | each case → exit ≠0 naming the path |
| E17 | ebp: local single-arch build | process | — | manual-only | darwin host, `npm run electron:build` | build completes | `out/` holds `PI-Dashboard-<v>-<arch>.zip`, listed in `latest-mac.yml` with matching sha512 [host-only packaging run; covered in CI by E15] |
| E18 | eau: RELEASES_URL parity | config contract | L1 | automated | `RELEASES_URL` export, `electron-builder.yml` `publish` | parity test, case-insensitive owner/repo compare | URL === `https://github.com/<owner>/<repo>/releases` (lowercase-equal) |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | eau: background errors silent | fault injection (abort) | L1 | automated | `autoUpdater` emits `error` (ETIMEDOUT) during the interval check, state `idle` | interval timer fires | logged at `warn`; `onDownloadError` not called |
| X2 | eau: consented download failure | fault injection (abort) | L1 | automated | `downloadUpdate()` rejects AND `error` emitted (same Error) | `downloadAndInstall("0.13.0")` | exactly 1 `onDownloadError({version:"0.13.0"})`; state `idle` |
| X3 | eau: ZIP-missing cause | EP | L1 | automated | Error with `code: ERR_UPDATER_ZIP_FILE_NOT_FOUND` | `describeUpdateError(err,"darwin")` | cause mentions "no macOS update package" and "DMG" |
| X4 | eau: platform-aware signature cause | decision table (platform × kind) | L1 | automated | signature Error on `darwin` / `win32` / `linux`; unknown Error | `describeUpdateError` | darwin → "macOS rejected the update's signature…"; others → generic signature text (no "macOS"/"DMG"); unknown → generic cause |
| X5 | eau: Squirrel failure in staging | state-transition | L1 | automated | darwin; after electron-updater `update-downloaded` (state `staging`), `error` emitted | Squirrel failure | exactly 1 `onDownloadError`; state `idle` |
| X6 | eau: staging timeout (BVA) | BVA (29:59 / 30:00) | L1 | automated | darwin `staging`, no native event, no error; fake timers | advance 29m59s, then 1s | at 29:59 still `staging`, no report; at 30:00 1 `onDownloadError` with the staging-timeout cause; state `idle`; next interval check calls `checkForUpdates()` |
| X7 | eau: check error not attributed after staging | state-transition (illegal attribution) | L1 | automated | state `downloaded` (user chose Later), interval check in flight, `error` ECONNREFUSED | interval timer fires | no `onDownloadError`; logged as check error |
| X8 | eau: non-check error in downloaded | state-transition | L1 | automated | state `downloaded`, no check in flight, `error` emitted | `quitAndInstall` path failure | 1 `onDownloadError` |
| X9 | eau: one dialog per attempt | BVA (1 / 2 / 3 errors) | L1 | automated | 3 `error` events for one attempt | consecutive emits | `onDownloadError` called once |
| X10 | eau: failure dialog content + actions | decision table (button) | L1 | automated | `showUpdateFailureDialog({cause,logPath})` with fake deps | response 0 / response 1 | response 0 → `openExternal(RELEASES_URL)` once; response 1 → no open; message contains cause and logPath in both; `resetQuitState` called once |
| X11 | eau: quit state restored after failed Restart Now | structural pin | L1 | automated | `packages/electron/src/main.ts` source | pin test (`quit-rejection-owner.test.ts` style) | `startUpdaters` passes `safeOpenExternal` and a closure assigning `isQuitting = false` to `showUpdateFailureDialog` |
| X12 | eau: end-to-end failure on a real packaged app | fault (real feed) | — | manual-only | packaged build at version 0.0.1 vs live GitHub feed | click Download (and Restart Now on the ZIP path) | ZIP-missing or signature dialog appears; Open Releases Page opens browser; window close hides to tray afterwards [needs a real packaged app + live feed + human clicks] |

### Frontend-quirk (main-process state machine)

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | eau MOD schedule: skip during download | state-transition | L1 | automated | state `downloading`; fake timers at launch | advance 60 s, then 24 h | `checkForUpdates` called 0 times while `downloading`; after `update-downloaded` (non-darwin) the next interval check calls it once |
| F2 | eau MOD schedule: skip during staging | state-transition | L1 | automated | darwin `staging` | interval fires | 0 calls; after native `update-downloaded` → state `downloaded` and next interval check runs |
| F3 | eau MOD manual: pending result | state-transition | L1 | automated | state `downloading` (version 0.13.0) | `checkForUpdatesNow()` | returns `{type:"pending",version:"0.13.0"}`; `checkForUpdates` not called |
| F4 | eau MOD manual: fourth dialog | EP (result type) | L1 | automated | mocked `checkForUpdatesNow` → `pending` | `handleCheckForUpdates()` | one dialog mentioning "already downloading" and the version |
| F5 | eau: attempt replacement | state-transition | L1 | automated | state `downloaded` for 0.13.0 | new `downloadAndInstall("0.13.1")` then `error` | report carries `version:"0.13.1"`; no report for 0.13.0 |
| F6 | eau: retry after failure | state-transition (idle → downloading) | L1 | automated | attempt failed (state `idle`) | second `downloadAndInstall` + `error` | second `onDownloadError` fires (budget reset) |
| F7 | eau: dev mode unchanged | regression | L1 | automated | `ELECTRON_DEV=1` | `initAutoUpdater` | no-op cleanup; no timers registered; `checkForUpdates` never called |

### Performance

None. The change states no latency or throughput requirement. The release-size growth is a measured fact (E15 records the ZIP sizes), not a budget.

---

## Coverage summary

- Requirements covered: 9/9. ebp: ZIP ADDED, DMG configuration MOD, Cross-platform build script MOD. ci: macOS metadata ADDED. eau: schedule MOD, errors MOD, manual MOD. Unchanged requirements: "Update-available dialog" (F7/X1 regression) and "Update-downloaded dialog" (X8/F5).
- Scenarios by class: edge 18 · perf 0 · frontend 7 · error 12
- Scenarios by level: L1 32 · ci 2 · electron 1 · — 2
- Scenarios by disposition: automated 35 · manual-only 2

## New infra needed

- A small, extractable script for the ZIP manifest diff (e.g. `packages/electron/scripts/zip-roundtrip-check.sh`), so E16 can unit-test it instead of embedding the logic inline in YAML.
- A fake native `autoUpdater` emitter in the `app-updater` test seam, to simulate Squirrel's `update-downloaded` (X5, X6, F2). The test seam is extended; no new harness is needed.
