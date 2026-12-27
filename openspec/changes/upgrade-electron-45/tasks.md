# Tasks

Start only after `bump-runtime-security-advisories` is merged. Merge this change
last of the `upgrade-*` changes, right after a production release (design,
Migration Plan). One commit per group. Each manifest edit ends with a full `pnpm install`. A test task that
fails until the next task lands goes into the same commit as that task.

New tests under `packages/electron/src/__tests__/` run in CI only when
`packages/electron/vitest.build-contract.config.ts` lists them. Run them with
`HOME=$(mktemp -d) npx vitest run --project electron-build-contract` (the
suite refuses the real home directory).

## 1. Remove `appdmg`

Blocked by: none

- [ ] 1.1 Remove `appdmg` from root `package.json` (drop the empty `optionalDependencies` block) and `fs-xattr` / `macos-alias` from `ignoredBuiltDependencies` and `allowBuilds` in `pnpm-workspace.yaml`, then `pnpm install`; verify `pnpm why -r appdmg fs-xattr macos-alias` finds nothing and `node scripts/verify-release-deps.mjs` passes
- [ ] 1.2 Remove the `cross-spawn@>=6 <6.0.10` override and its comment from `pnpm-workspace.yaml` (design D7) and run `pnpm install`; verify `pnpm-lock.yaml` has no `cross-spawn@6` entry
- [ ] 1.3 Reword the `.npmrc` comment to the current reason for `engine-strict` (root `engines.node`; design D4), keeping `engine-strict=true`; verify `rg -n "macos-alias|appdmg" .npmrc` returns nothing
- [ ] 1.4 Build a local DMG with `npm run electron:build` on macOS; verify the DMG is produced and mounts

## 2. In-repo icon script

Blocked by: 1

- [ ] 2.1 L1 test in new `packages/electron/src/__tests__/build-app-icons.test.ts` (exemplar `packages/electron/src/__tests__/tray-icon-asset.test.ts`), listed in `packages/electron/vitest.build-contract.config.ts`. Input: a 16×16 RGBA buffer where pixel i has R=i, G=255-i, B=7, A=200, plus two different-length byte strings as `ic07` and `ic08` data. Trigger: the test imports the ICNS encoder and decodes its result with its own run-length decoder. Observable: `icns` magic, total length equals the buffer size, each chunk length is 8 + its data, `ic04` starts with `ARGB` and decodes to the planes A (256×200), R (0…255), G (255…0), B (256×7) in that order, and the import writes no file. Seam: the pure encoder export (test-plan #E2); verify it fails before 2.3
- [ ] 2.2 L1 test in the same file (spawn exemplar `packages/electron/src/__tests__/zip-roundtrip-check.test.ts`). Input: the committed `resources/icon.png` and an empty temp dir. Trigger: `node scripts/build-app-icons.mjs --out <tmp>` exits. Observable: exit 0; `icon.icns` holds exactly `ic04 ic05 ic07 ic08 ic09 ic10 ic11 ic12 ic13 ic14`, the PNG entries are 128/256/512/1024/32/64/256/512 px wide in `ic07`…`ic14` order; decoded `ic04` and `ic05` differ from the committed `icon.icns` by a mean of at most 8 of 255 in each channel; `icon.ico` holds 16/32/48/64/128/256; `icons/` holds PNGs of 16/24/32/48/64/128/256/512/1024 px; the SHA-256 of the committed `icon.icns`, `icon.ico`, `icon.png`, `public/icon-512.png` and `public/icon-192.png` is unchanged. Seam: the `--out` run (test-plan #E3); verify it fails before 2.3
- [ ] 2.3 Add `packages/electron/scripts/build-app-icons.mjs` (design D5): export the pure ICNS encoder, run only as the entry script, load `sharp` and `png-to-ico` inside that run, use `ic04`/`ic05` ARGB for 16 and 32 px at 1x and PNG entries `ic07`–`ic14` for the rest, and add the `--out <dir>` option; verify 2.1 and 2.2 pass, two `--out` runs give byte-identical files, and on macOS `iconutil -c iconset` gives the same 10 file names for the generated and the committed `icon.icns`
- [ ] 2.4 Point the `icons` script at `node scripts/build-app-icons.mjs` and remove `electron-icon-builder` from `packages/electron/package.json` (drop the empty `optionalDependencies` block), remove `phantomjs-prebuilt` from both build lists in `pnpm-workspace.yaml`, then `pnpm install`; verify `npm run icons -- --out <tmp dir>` works from `packages/electron/` and `pnpm why -r electron-icon-builder phantomjs-prebuilt request` finds nothing
- [ ] 2.5 L1 test in `packages/shared/src/__tests__/pnpm-migration-contract.test.ts` (exemplar: the other contracts in that file). Input: the committed `pnpm-lock.yaml`, and a fixture lockfile text with a `which@1.3.1` package entry. Trigger: the test lists the `which` versions in each. Observable: the committed file has at least one `which` entry and none below 2.0.0; the fixture fails with a message that names `which@1.3.1` and `node_modules/.bin/which`. Seam: `pnpm-lock.yaml` (test-plan #E4); verify it passes while the override is still there
- [ ] 2.6 Remove the `which@<2` override and its comment from `pnpm-workspace.yaml` (needs 1.1 and 2.4; design D7) and run `pnpm install`; verify 2.5 still passes, `node_modules/.bin/which` does not exist and `pnpm install --frozen-lockfile` passes
- [ ] 2.7 Remove `bzip2` and its phantomjs comment from both install steps in `.github/workflows/_smoke.yml`, remove `bzip2` from `packages/electron/scripts/Dockerfile.build`, and update the phantomjs comments there and in `_electron-build.yml` (keep `--ignore-scripts` and the targeted rebuilds); verify `rg -n "phantomjs|bzip2" .github packages/electron/scripts pnpm-workspace.yaml` returns nothing and `docker build -f packages/electron/scripts/Dockerfile.build .` succeeds and prints `forge: OK`

## 3. `sharp` 0.35 and `png-to-ico` 3

Blocked by: 2

- [ ] 3.1 L1 test in new `packages/electron/src/__tests__/build-installer-assets.test.ts` (exemplar `packages/electron/src/__tests__/zip-roundtrip-check.test.ts`), listed in `packages/electron/vitest.build-contract.config.ts`; add the `--out <dir>` option to `packages/electron/scripts/build-installer-assets.mjs` (default unchanged). Input: the committed `build/installer-assets/master.png` and an empty temp dir. Trigger: `node scripts/build-installer-assets.mjs --out <tmp>` exits. Observable: exit 0; both ICOs hold 16/24/32/48/64/128/256; `welcome-banner.bmp` is 154542 bytes, 164×314, 24-bit; `header-banner.bmp` is 25818 bytes, 150×57, 24-bit; in both BMPs the top-left pixel is white and the centre pixel is B,G,R = 39,23,16 within 2 per channel; a second run gives byte-identical files. Seam: the `--out` run (test-plan #E5); verify it passes on `sharp` 0.33 and `png-to-ico` 2
- [ ] 3.2 Bump `sharp` to `^0.35.6` and `png-to-ico` to `^3.0.2` in `packages/electron/package.json`, remove `sharp` from both build lists in `pnpm-workspace.yaml`, then `pnpm install`; verify `pnpm why -r sharp` shows one 0.35.x version and the tests from 2.1, 2.2 and 3.1 pass

## 4. Electron 45

Blocked by: 1

- [ ] 4.1 L1 test change in `packages/electron/src/__tests__/electron-version-pin.test.ts` (exemplar: the same file). Input: `devDependencies.electron`, and the fixtures `44.9.1`, `45.0.0`, `45.8.2`, `46.0.0`. Trigger: the test compares majors with `MIN_SUPPORTED_MAJOR = 45` and the pin with the expected literal. Observable: `44.9.1` is rejected, the other three are allowed, and the pin is the literal `45.8.2`. Seam: the version-pin test (test-plan #E1); verify it fails on the 44.x pin
- [ ] 4.2 Pin `devDependencies.electron` to exact `45.8.2` (or the newest 45.x past the release-age floor; record it here and in 4.1) in `packages/electron/package.json` and run `pnpm install`, then download the prebuilt, which `pnpm install` does not do: `(cd "$(node packages/shared/bin/pi-dashboard-resolve-tool.cjs electron)" && node install.js)`; verify 4.1 passes and `node_modules/.bin/electron --version` prints the pinned version
- [ ] 4.3 Re-check the audit table in design.md on the merged code: search `packages/electron/src` for each listed API and the built preloads for anything but `require("electron")`; verify the table still holds, `HOME=$(mktemp -d) npx vitest run permissions.test.ts` passes in `packages/electron/` (CI does not run that file), and stop and update design.md if it does not
- [ ] 4.4 Update the comments that name the pinned line in `packages/electron/scripts/macos-floor.mjs` and `packages/electron/forge.config.ts`, leaving every floor value unchanged; verify on macOS that `node packages/electron/scripts/verify-macos-floor.mjs <electron dir>/dist/Electron.app/Contents/MacOS/Electron` (the 4.2 prebuilt) reports 13.0 and that the `electron-build-contract` vitest project passes
- [ ] 4.5 Run `node packages/electron/scripts/embedded-browser-contract.cjs`; verify it prints `RESULT OK`
- [ ] 4.6 Package locally with `npm run electron:build` on macOS and start the app; verify `verify-macos-floor.mjs` passes on the packaged main binary and the log shows `auto-updater ready`
- [ ] 4.7 In `.github/workflows/_electron-build.yml`, step "Smoke the AppImage on Ubuntu 22.04 (glibc floor)", drop `&& matrix.arch == 'x64'` from the `if:` and replace the "x64 only" comment (design D8); verify the condition is `matrix.platform == 'linux'` and the arm64 leg of the 5.3 run executes the step

## 5. Pre-merge verification

Blocked by: 1, 2, 3, 4

- [ ] 5.1 Run `pnpm audit --json`; verify no advisory path contains `appdmg` or `electron-icon-builder`, and list the remaining `packages/electron` critical/high advisories in the PR body
- [ ] 5.2 Run `node scripts/verify-lockfile-versions.mjs`, `npm run quality:changed`, `npm run knip:ratchet` and the full suite (`set -o pipefail; npm test 2>&1 | tee /tmp/pi-test.log`); verify all are green
- [ ] 5.3 Dispatch `ci-electron.yml` (all legs), `ci-e2e-electron.yml` and `ci-smoke.yml` on the change branch; verify every job succeeds, including the macOS floor check, the Ubuntu 22.04 AppImage smoke on both the x64 and the arm64 leg, the NSIS install smoke and the `app-menu`, `tray-ownership`, `preload-bridge` and `server-windows` specs, and record the run URLs in the PR
- [ ] 5.4 Manual check with the installers from the 5.3 run, on a disposable macOS user account (real Keychain) and a disposable Windows user account. A `--user-data-dir` alone is not enough: the keyring lives in `~/.pi-dashboard/`. Quit every other dashboard on the machine first. Install the released 0.13.0, check that `~/.pi-dashboard/server-keyring.json` does not exist, pair a second dashboard, check that the file now holds that entry, sign in once in its server window, quit; install the new build over it and start it (approve the Keychain prompt). Verify the app runs on Electron 45, the paired dashboard connects without pairing again, and the server window opens; note in the PR if the sign-in was lost (test-plan: manual-only) #M1
- [ ] 5.5 Run the `doubt-driven-review` and `review-code` disciplines over the diff; verify every finding is fixed or recorded

## 6. Docs and closeout

Blocked by: 5

- [ ] 6.1 Update the `AGENTS.md` rows of touched files with `See change: upgrade-electron-45`: `packages/electron/AGENTS.md` (including a row for `scripts/build-app-icons.mjs` and the two new tests, where that file keeps script and test rows), `packages/electron/scripts/macos-floor.mjs.AGENTS.md`, `packages/electron/forge.config.ts.AGENTS.md`, `packages/electron/vitest.build-contract.config.ts.AGENTS.md`, the `pnpm-migration-contract.test.ts` row and the workflow rows; verify `node scripts/dox-byte-gate.mjs` passes
- [ ] 6.2 Delegated to DocScribe: `docs/faq.md` (icon command internals; embedded Node version on Electron 45), `docs/architecture.md` (embedded Node 24.24.0, still out of range), `docs/electron-session.md` (current pin), `docs/pnpm-workspace.yaml.AGENTS.md` and `docs/security/{plugins-client-electron,deployment-process-supply-chain}.md` (pin, overrides, build lists); verify `rg -n "44\.9|electron-icon-builder" docs` leaves only history and research notes
- [ ] 6.3 Add the Electron 45 line to `CHANGELOG.md` `[Unreleased]` → Changed; verify it says the macOS 13 floor is unchanged
- [ ] 6.4 Release gate, before the first production tag with Electron 45 (design D9): cut an `-rc` tag, which stays a draft, and repeat the 5.4 steps with its signed installers on fresh disposable accounts, on macOS and Windows; verify the same results and that a 0.13.0 install does not offer the draft as an update. Do not push the production tag until this passes (test-plan: manual-only) #M2

## Workflow follow-up

- Create the async `safeStorage` change before anyone plans Electron 46 (design D2).
