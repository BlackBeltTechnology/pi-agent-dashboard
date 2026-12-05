# Design

## Context

See proposal.md (Why) for the failure. Current state:

- **macOS DMG build.** DMGs come from `electron-builder --prepackaged` over the Forge-packaged `.app`. `CSC_IDENTITY_AUTO_DISCOVERY=false` stops re-signing. There are two call sites:
  - `.github/workflows/_electron-build.yml:568`: `npx electron-builder --mac dmg --prepackaged "$APP_PATH" --config electron-builder.yml -c.mac.artifactName='PI-Dashboard-${version}-<arch>.${ext}' --publish never`
  - `packages/electron/scripts/build-installer.sh:383`: same shape.
- **Builder config.** `packages/electron/electron-builder.yml:38` sets `mac.target: dmg`.
- **Signing today.** CI does not sign the `.app`. `osxSign` was removed from `packages/electron/forge.config.ts:151-156` and is owned by `macos-notarization`. The existing guard `packages/electron/scripts/codesign-strict-check.sh` therefore ad-hoc signs a **copy** of the `.app` and runs `codesign --verify --deep --strict` on it. This catches absolute or dangling symlinks on every darwin leg without needing an identity.
- **Min-OS injection.** A post-build step (`_electron-build.yml:622-656`) injects `minimumSystemVersion` into `latest-mac.yml`. It only touches the YAML, so artifact hashes are unaffected.
- **Metadata merge.**
  - `publish.yml:712-724` merges the per-arch `latest-mac.yml` with `scripts/merge-latest-yml.py`. The inputs come from an **unsorted** `find`; the Windows step sorts them.
  - `merge()` keeps non-`.exe` entries in argv order and seeds the root `path`/`sha512` from `docs[0]`.
  - `--verify` is Windows-only and parses positionally: `--verify <yml> --version <v> <dir>...` (`merge-latest-yml.py:179-183`).
  - The "Assert update metadata present" step (`publish.yml:789-805`) searches **all** `electron-*` dirs. The Windows legs already upload `PI-Dashboard-win32-<arch>.zip` (`_electron-build.yml:963`).
- **Updater version.** The lockfile resolves electron-updater **6.8.9** (`pnpm-lock.yaml:6687`); `packages/electron/package.json` declares `^6.3.0`.
- **`MacUpdater` (6.8.9).**
  1. `filterFilesForArch`: an arm64 Mac (including x64-under-Rosetta) keeps entries whose URL contains `arm64`, if any exist; anything else keeps entries without it.
  2. `findFile(files, "zip", ["pkg","dmg"])`, else `ERR_UPDATER_ZIP_FILE_NOT_FOUND`.
  3. It downloads the ZIP, then emits **`update-downloaded` before Squirrel.Mac fetches and validates it** (`MacUpdater.js:143-226`). Squirrel staging and signature errors arrive later, as `error` events.
  4. `quitAndInstall()` waits for the native `update-downloaded` if Squirrel has not finished yet.
- **Error handling today.**
  - `main.ts:665-699` passes `onError: () => {}`.
  - `app-updater.ts:189-196` calls `downloadUpdate().catch(() => {})`.
  - The 24 h interval timer keeps running during a download.
  - The manual "Check for updates…" path (`checkForUpdatesNow`) already shows its own "Update check failed" dialog, as required by the base spec "Manual check shows error dialog on check failure".

## Goals / Non-Goals

**Goals:**
- Every production release's `latest-mac.yml` resolves to an installable per-arch ZIP on both arm64 and x64 Macs.
- A release missing a ZIP, or carrying a wrong hash or size for any macOS asset, cannot be published.
- A user who clicked **Download** always learns when that update attempt fails, at any stage up to the restart.

**Non-Goals:**
- Making Squirrel.Mac accept the update. That needs Developer-ID signing, owned by `macos-notarization`.
- Windows/Linux update packaging or metadata. The D5 dialogs are platform-neutral by design.
- Retry or back-off logic for downloads.
- Release-grade metadata from the local `--mac-both` run. Merged metadata is CI-only.

## Decisions

### D1. Target list lives in `electron-builder.yml`; the CLI stops naming targets

Set `mac.target: [dmg, zip]` and change both invocations from `--mac dmg` to `--mac`. An explicit target on the CLI overrides the config, which is exactly why today's `--mac dmg` would hide a config-only fix. One source of truth means CI and local builds cannot drift. The stale comments at `_electron-build.yml:544,563-568` and `build-installer.sh:363,383` are updated with the code.
*Alternative:* `--mac dmg zip` at both call sites. Rejected: two places to keep in sync, and the YAML would still say `dmg`.

### D2. Reuse the arch-tagged `artifactName`; accept electron-updater's Rosetta routing

The CI override `-c.mac.artifactName='PI-Dashboard-${version}-<arch>.${ext}'` uses `${ext}`, so the ZIP is named `PI-Dashboard-<v>-<arch>.zip` without new config. The `arm64` token is what `filterFilesForArch` matches.

An arm64 Mac running the x64 build under Rosetta is routed to the arm64 ZIP by electron-updater itself. The migration is safe, because each arch's `.app` bundles its own arch's native modules (asserted per arch by `scripts/assert-mac-bundled-node-keyring.mjs`). It is the better outcome, because native beats Rosetta. Opting out is not offered. The routing depends on updater internals while `package.json` floats on `^6.3.0`, so a **contract test** (task 2.4) runs 6.x's real `MacUpdater.filterFilesForArch` + `Provider.findFile` against a merged fixture. A future bump that changes the routing then fails the test instead of silently re-routing clients.

### D3. macOS verify mode in `merge-latest-yml.py`; scoped, complete, deterministic

- **Grammar.** `--verify <latest.yml> --version <v> [--platform win|mac] <dir>...`. The default is `win`, so existing calls stay byte-identical. The parser moves from positional indexing to flag parsing, and the existing Windows tests pin the backward compatibility.
- **mac checks.** These run over the `electron-darwin-*` dirs only:
  - every arch with a `PI-Dashboard-*-<arch>.dmg` has exactly one `PI-Dashboard-*-<arch>.zip`, and both are listed;
  - **every** `files[]` entry (DMGs and ZIPs) names an existing file whose sha512 and size match;
  - there are no extra entries;
  - root `path`/`sha512` equal the first `files[]` entry (as the Windows verify already requires);
  - `minimumSystemVersion` is present (agreement is already enforced by the merge);
  - `version` equals the release version, and so does the version token in every listed filename.
  - `blockMapSize` is not checked: macOS ZIPs get a separate `.blockmap` file, and that field only describes embedded blockmaps (`app-builder-lib/out/targets/blockmap/blockmap.js:42-45`).
  - Discovery matches `*.zip`/`*.dmg` exactly, so `*.blockmap` sidecars are excluded.
- **Assert step.** In `publish.yml`, the "Assert update metadata present" step gets a per-arch `dmg⇒zip` pairing check scoped to `electron-darwin-*`, so the Windows ZIPs cannot satisfy it.
- **Determinism.** The macOS merge step pipes `find … | LC_ALL=C sort`, as the Windows step does (with `LC_ALL=C` added for locale-independent collation). `electron-darwin-arm64` then precedes `electron-darwin-x64`, and the merged bytes, root `path`/`sha512` included, no longer depend on find order. This restores the base spec's "byte-identical regardless of which arch builder ran last".

*Alternative:* inline bash with `yq`. Rejected: untested, and it repeats the hashing logic.

### D4. ZIP round-trip integrity check (identity-independent), plus signature parity for signed builds

After electron-builder runs, the darwin leg extracts the ZIP with `ditto -x -k <zip> "$RUNNER_TEMP/zipcheck"` and checks. The extraction goes outside `out/`, so later `find out …` steps and the `out/make/**` upload never see the copy.

1. **Content manifest equality.** It builds a sorted manifest for the source and the extracted `.app`: one line per regular file (`relative path · mode · sha256`) and one per symlink (`relative path · readlink target`). The two manifests must be identical. This proves the ZIP round-trips every byte, mode and symlink exactly. It is the check with teeth **today**: CI's `.app` currently carries Electron's stale prebuilt ad-hoc seal ("code has no resources but signature indicates they must be present"), so `codesign --verify` fails on the source as well and cannot show seal breakage.
2. **Structure.** It runs `packages/electron/scripts/codesign-strict-check.sh <extracted .app>`, the existing guard that ad-hoc signs a copy and strict-verifies it. This catches absolute or dangling symlinks.
3. **Signature parity.** The strict deep `codesign --verify` must give the same result on the source and the extracted `.app`. This is vacuous while builds are unsigned, and becomes meaningful once `macos-notarization` signs the `.app`. Until then check 1 is the effective gate. Extended attributes and ACLs are outside the manifest on purpose: `ditto` handles them, and they are not part of a bundle's code seal.

Nothing here signs or alters the shipped artifacts.

### D5. Consented update attempt in `app-updater.ts`

- **States.** An attempt goes through `idle → downloading → [staging, darwin only] → downloaded`.
  - **Download** starts it as `downloadAndInstall(version)`. The version is the one from the `update-available` event the user consented to. A new **Download** starts a new attempt that replaces the previous one.
  - electron-updater's `update-downloaded` moves it to `staging` on darwin and to `downloaded` elsewhere.
  - On darwin, Electron's native `autoUpdater` (`require("electron").autoUpdater`) emitting `update-downloaded` moves `staging → downloaded`. That is the point where Squirrel.Mac has fetched and validated the ZIP. `MacUpdater` resolves `downloadUpdate()` and emits its own `update-downloaded` **before** that (`MacUpdater.js:143-226`), and Squirrel signature failures arrive afterwards as `error` events.
  - `staging` is bounded by a 30-minute timer (`STAGING_TIMEOUT_MS`, an operator decision during scenario-design). On expiry the attempt is reported as failed with the cause "macOS did not finish preparing the update — install the DMG manually" and returns to `idle`, so checks resume.
  - The attempt ends on a reported failure (→ `idle`), on replacement, or on process exit. `quitAndInstall()` does not end it: `MacUpdater.quitAndInstall()` waits for Squirrel when staging has not finished (`MacUpdater.js:240-258`).
- **No checks while bytes are in flight.**
  - In `downloading` and `staging`, the initial 60 s check and the interval check are skipped.
  - The manual check returns the new `ManualCheckResult` member `{ type: "pending", version }` without calling `checkForUpdates()`.
  - Every `error` in those states therefore belongs to the attempt. This also means no newer-version **Download** can start while an attempt still holds electron-updater's shared download promise (`AppUpdater.js:442-445`).
  - Staging is a local proxy fetch of an already-downloaded file, so this window is short.
- **After staging.** In `downloaded`, checks run normally (base schedule). A user who clicked **Later** still sees newer releases, and today's re-offer behaviour is unchanged. An `error` in `downloaded` is attributed to the attempt only if no check is in flight. Every `checkForUpdates()` this module issues sets a `checkInFlight` marker until it settles. With staging finished, the only attempt errors left are `quitAndInstall` failures.
- **Reporting.**
  - The `error` listener and the `downloadUpdate()` rejection both go through `reportAttemptFailure(err)`. It fires `callbacks.onDownloadError({ version, cause, logPath })` at most once per attempt, then sets `idle`.
  - The error is still logged with its severity, as today.
  - Nothing is persisted. A failed version is offered again by the next scheduled check exactly as today; the dialog only appears if the user clicks **Download** again.
- **Cause text.** The pure, platform-aware `describeUpdateError(err, platform)` produces the cause:
  - `ERR_UPDATER_ZIP_FILE_NOT_FOUND` → "This release has no macOS update package — install the DMG from the Releases page."
  - Squirrel/code-signature errors on `darwin` → "macOS rejected the update's signature — install the DMG manually."
  - Signature errors on other platforms → a generic "The update's signature could not be verified".
  - Anything else → a generic cause.
- **Dialogs in a testable module.** `main.ts` runs `main()` on import, so it cannot be loaded under vitest; the existing tests only pin its structure (`__tests__/quit-rejection-owner.test.ts`). New `packages/electron/src/lib/update-dialogs.ts` exports:
  - `showUpdateFailureDialog(info, deps)`, where `deps = { showMessageBox, openExternal, resetQuitState }`. It shows the cause and the log path with the buttons "Open Releases Page" and "Close", and calls `resetQuitState()`.
  - `RELEASES_URL`.

  Wiring in `main.ts` passes `dialog.showMessageBox`, the existing `safeOpenExternal` (`main.ts:441`) and a closure that undoes the "Restart Now" path (`isQuitting = false`; `main.ts:691`). A structural-pin test asserts that wiring. `RELEASES_URL` is asserted in `build-config-parity.test.ts` to match `electron-builder.yml` `publish` owner/repo, compared case-insensitively (the YAML uses `BlackBeltTechnology`).
- **Manual check.** The `pending` result is rendered by `handleCheckForUpdates()` in `packages/electron/src/lib/app-menu.ts:29`, whose result chain gains a fourth branch.
- **Platforms.** The flow applies on every platform. It touches dialogs only, never update packaging or metadata. `staging` exists on darwin only.

*Alternative:* a dialog for every updater error. Rejected: background network blips would nag users.
*Alternative:* persisting failed versions so scheduled checks stop re-offering them. Rejected: it contradicts the base "update-available ⇒ dialog" requirement, it adds a parse surface for corrupt files, and it would hide a version that an operator fixed by correcting its metadata.

### D6. Root `path`/`sha512` of `latest-mac.yml`

electron-updater ≥ 5 resolves from `files[]`, and 6.8.9 only falls back to the root `path` when `files[]` is empty, which the D3 verify forbids. Since no ad-hoc-signed install can auto-update at all (proposal Impact), the population that matters is future signed builds, and they bundle 6.8.9 per the lockfile. With D3's sort, the root keys are deterministic (the arm64 leg's first entry). No root-key requirement is added.

## Risks / Trade-offs

- [electron-builder's mac zip breaks symlinks or the seal] → the D4 checks fail the build. If they do, fall back to `ditto -c -k --sequesterRsrc --keepParent` plus generated metadata (tracked as a follow-up decision, not pre-built).
- [Release asset size roughly doubles for macOS (estimated ~+580 MB per release, extrapolated from the v0.12.0 DMG sizes of 286/296 MB; measured in task 1.4)] → acceptable under GitHub's per-asset limit. Blockmaps allow differential downloads later.
- [Actions artifact storage grows by ~2 × 290 MB per darwin build, held 90 days for releases and 14 for CI/on-demand runs] → accepted. If storage quota becomes a problem, CI-only runs can drop the ZIP from upload while releases keep it.
- [Change ships before `macos-notarization`, so updates still fail at Squirrel staging] → D5 surfaces "macOS rejected the update's signature — install the DMG manually" when the user clicks Download, instead of a silent no-op. Scheduled re-offers stay as today (a "Later"-able dialog every 24 h). The release notes say "reinstall from the DMG".
- [Ad-hoc-signed installs can never auto-update to the first signed release] → one-time manual reinstall, documented in the release notes and FAQ.
- [Overlap with `release-pipeline-followups-0-12`] → its code is already on `develop`. This change adds a new verify branch, a sort and new steps. The specs use ADDED requirements for the metadata shape, so neither change replaces the other's MODIFIED requirement blocks.
- [Overlap with `macos-notarization`] → its artifacts quote the old literal `electron-builder --mac dmg --prepackaged` (`tasks.md:15`, `design.md:3`). This change does **not** edit another change's artifacts. The coordination note in proposal.md tells that change's implementer to use `--mac` (targets from config). Its signing step stays upstream of electron-builder and is unaffected. Both changes touch `publish.yml`, so whichever lands second rebases; neither MODIFIES the other's requirement blocks.

## Migration Plan

1. Before merge: dispatch `ci-electron.yml` (on-demand Electron build) for the change branch (task 1.4). Both darwin legs must be green with DMG + ZIP + blockmaps, and the D4 checks must pass on the unsigned build. Then merge to `develop`.
2. On the first tag carrying the ZIP, the D3 verify gates the release. Confirm that the published `latest-mac.yml` lists two DMGs and two ZIPs.
3. Effective auto-update starts with the first release that also ships `macos-notarization`. From an install of that release, the next release auto-updates end to end.

Rollback: revert the commit. Releases return to DMG-only metadata (today's behaviour); installed clients are unaffected.
