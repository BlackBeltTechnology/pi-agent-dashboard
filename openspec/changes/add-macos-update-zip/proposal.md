## Why

On macOS the Electron app finds new releases but can never install them. electron-updater 6.8.9's `MacUpdater` runs `findFile(files, "zip", ["pkg", "dmg"])` and throws `ERR_UPDATER_ZIP_FILE_NOT_FOUND` when `latest-mac.yml` has no `.zip` entry. Every release so far (v0.7.0 → v0.12.0, verified on the published assets) ships a DMG-only `latest-mac.yml`, because both macOS build paths run `electron-builder --mac dmg` and `electron-builder.yml` sets `mac.target: dmg`.

The failure is also invisible. The user clicks **Download** in the "Update Available" dialog. `downloadAndInstall()` swallows the rejection, and `main.ts` passes `onError: () => {}`. The `electron-auto-update` spec forbids a dialog for every updater error except a failed manual check. Nothing happens, so the user is left guessing.

`release-pipeline-followups-0-12` found the zip gap during review and deferred it: "macOS in-app updates … needs its own change". This is that change.

## What Changes

- **Emit a per-arch macOS update ZIP.** Both macOS build paths produce `PI-Dashboard-<version>-<arch>.zip` (+ `.zip.blockmap`) next to the DMG from the same Forge-signed `.app`, with no re-signing. The two paths are the CI `_electron-build.yml` darwin leg and the local `packages/electron/scripts/build-installer.sh`. `electron-builder.yml` sets `mac.target: [dmg, zip]`, and both CLI invocations stop overriding it with `--mac dmg`. The DMG stays the download-and-install artifact; the ZIP exists for the updater.
- **Keep the ZIP entries through the merge.** `scripts/merge-latest-yml.py` already carries non-`.exe` entries verbatim. The arm64 + x64 merge of `latest-mac.yml` must list exactly one `.zip` per arch, and each arch's ZIP URL contains its arch token. `MacUpdater.filterFilesForArch` keys on `arm64` in the URL, so x64 Macs pick the x64 ZIP and arm64 Macs pick the arm64 ZIP.
- **Fail-closed macOS metadata verification.** `merge-latest-yml.py --verify` gains a macOS mode, run in `publish.yml` `github-release` before the upload. The merged `latest-mac.yml` must list exactly one ZIP per built arch, every entry must have a matching sha512 and size, and it must carry the release `version`. Any mismatch fails the job before the GitHub Release is created. The npm packages are already published by then, as with the existing Windows verify. The "Assert update metadata present for each installer" step also fails when a `.dmg` is present but no `.zip` is.
- **Identity-independent ZIP integrity check.** The darwin build leg extracts the produced ZIP outside `out/`. The extracted `.app` must:
  - match the source `.app` file for file (path, mode, sha256) and symlink for symlink (target);
  - pass the existing `codesign-strict-check.sh` (ad-hoc-signed copy).

  Strict `codesign --verify` parity between source and extracted is checked as well. It only has meaning once builds are Developer-ID signed.
- **Surface consented update failures.** **BREAKING (spec)**: a *consented update attempt* runs from the **Download** click until failure, replacement or process exit. On macOS it includes a `staging` phase that lasts until Squirrel.Mac has fetched and validated the ZIP, because Squirrel failures arrive after electron-updater's `update-downloaded`.
  - While bytes are in flight (downloading or staging), scheduled checks are skipped, and the manual check says an update is already downloading.
  - The first error of the attempt shows one dialog with a cause (e.g. "No macOS update package in this release" for `ERR_UPDATER_ZIP_FILE_NOT_FOUND`, "macOS rejected the update's signature" for Squirrel failures), the log path, and an "Open Releases Page" button.
  - Background-check errors stay silent and logged, and manual-check errors keep their existing dialog. Scheduled re-offers of a version are unchanged.
- **Deterministic macOS merge.** The merge step sorts its inputs (`find … | sort`), as the Windows merge already does.
- Docs: release process (macOS ZIP asset + verify gate) and an FAQ entry "macOS app finds an update but won't install it". Written through DocScribe.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `electron-build-pipeline`: ADDED requirement. Each macOS build emits a per-arch update ZIP from the signed `.app`, and the ZIP's extracted `.app` passes strict signature verification. MODIFIED "Cross-platform build script". The local macOS build runs `electron-builder --mac` (targets from config) instead of the mandated `--mac dmg`, and emits the ZIP.
- `ci-cd-pipeline`: ADDED requirement. The merged `latest-mac.yml` lists one ZIP per built arch with matching sha512/size, verified fail-closed before the release is created. A DMG without a ZIP fails the release.
- `electron-auto-update`:
  - MODIFIED "Update errors logged, never silently swallowed": errors attributed to a consented attempt (not to a check) show one dialog, and "Restart Now" quitting state is undone on failure.
  - MODIFIED "Auto-update check schedule": scheduled checks are skipped while a consented download or macOS staging is in flight.
  - MODIFIED "Manual 'Check for updates…' menu item": a fourth dialog, "update already downloading", appears during a consented download.
- `electron-build-pipeline` also MODIFIES "DMG configuration", whose scenario named the removed `--mac dmg` CLI form.

ADDED rather than MODIFIED is used for the two pipeline capabilities on purpose. The active `release-pipeline-followups-0-12` change already MODIFIES "Update-metadata files attached to GitHub Release" and "Update-metadata uploaded with installers in the same release". Replacing the same requirement blocks from two changes would collide at archive time.

## Impact

- **Code**: `packages/electron/electron-builder.yml` (`mac.target`), `.github/workflows/_electron-build.yml` (darwin electron-builder invocation + ZIP signature check), `packages/electron/scripts/build-installer.sh` (local darwin invocation), `scripts/merge-latest-yml.py` + `scripts/__tests__/merge-latest-yml.test.mjs` (macOS `--verify`), `.github/workflows/publish.yml` (macOS verify step, DMG⇒ZIP assertion), `packages/electron/src/lib/app-updater.ts` + `packages/electron/src/main.ts` + `packages/electron/src/lib/app-menu.ts` + new `packages/electron/src/lib/update-dialogs.ts` (consented-attempt state and dialogs). Tests sit next to each.
- **Release size**: an estimated ~+580 MB of assets per release (two ZIPs of roughly the DMG size, 286/296 MB in v0.12.0, + blockmaps; measured in task 1.4), well under GitHub's 2 GB per-asset limit. Actions artifact storage grows by the same amount per darwin build pair (90-day retention for releases, 14 for CI/on-demand runs).
- **Hard prerequisite for user-visible effect: `macos-notarization`.** Squirrel.Mac only applies an update when the running app and the new app are Developer-ID signed with matching designated requirements. Current builds are ad-hoc signed (`codesign -dv /Applications/pi-dashboard.app` → `Signature=adhoc`, `TeamIdentifier=not set`). This change can land first and is harmless alone: the updater then fails one step later, and the new dialog says so. macOS auto-update only works once both have shipped.
- **Existing installs**: every macOS install up to the first signed + ZIP release is ad-hoc signed and cannot auto-update to it. Users reinstall from the DMG once. Release notes must say so.
- **Coordination with `macos-notarization`**: its artifacts quote the literal `electron-builder --mac dmg --prepackaged` (`tasks.md:15`, `design.md:3`). This change does not edit them. When implementing that change, keep `--mac` with no CLI target, otherwise the ZIP disappears. Task 2.3's verify gate catches that regression anyway. Its signing step stays upstream of electron-builder. Its fail-closed signature verification should also cover the ZIP, which is the artifact Squirrel installs. Raise that with that change's owner; it is not edited from here.
- **Overlap**: `release-pipeline-followups-0-12` owns `merge-latest-yml.py`'s Windows merge/verify and the script rename, both already on `develop`. This change only adds the macOS verify path to the same script. Rebase onto it, no rework.
- **Rollback**: revert the commit. Releases go back to DMG-only metadata, which is today's behaviour.
- **Out of scope**: signing/notarisation (`macos-notarization`), Windows/Linux update packaging and metadata (the new attempt-failure dialog is platform-neutral and also shows there), differential-download tuning, in-app release notes.

## Discipline Skills

- `doubt-driven-review`: the release pipeline publishes public, effectively irreversible assets and update metadata that installed clients act on. Stress-test the metadata shape (ZIP per arch, arch filtering, root `path`) before the first release that carries it.
- `review-code`: before commit, for the `merge-latest-yml.py` verify mode and the updater dialog change.
