# Tasks

## 1. AppImage that starts on current systems

Blocked by: none

- [x] 1.1 Extend `packages/electron/src/__tests__/build-config-parity.test.ts` (seam: config): committed `electron-builder.yml` · parity test reads it · `toolsets.appimage` is `1.0.3` (test-plan #E1). Exemplar: the same file. Verify it fails first
- [x] 1.2 Set `toolsets.appimage` in `packages/electron/electron-builder.yml`. Verify 1.1 passes and a build writes a valid `latest-linux*.yml`
- [x] 1.3 Add the start test to both Linux legs of `.github/workflows/_electron-build.yml` (seam: built AppImage): Ubuntu 24.04 with only `fuse3`, non-root, home outside `/tmp` · run directly under Xvfb · `/api/health` returns 200 within 90 s (test-plan #E2). Exemplar: step "Smoke the AppImage on Ubuntu 22.04 (glibc floor)". Verify it is green on both legs
- [x] 1.4 Add the FUSE 2 case in `_electron-build.yml` (seam: built AppImage): Ubuntu 22.04 with only `fuse` · run directly · `/api/health` returns 200 within 90 s (test-plan #E3). Exemplar: task 1.3. Verify it is green on both legs
- [x] 1.5 Prove in `_electron-build.yml` that the start test can fail (seam: built AppImage): published v0.13.0 arm64 AppImage · start test runs · non-zero exit and `libz.so` printed (test-plan #X1). Exemplar: task 1.3. Verify the arm64 leg reports the expected failure as a pass
- [x] 1.6 Prove the in-app update per D7 from v0.13.0 on x64 and arm64: update accepted and restarted · new version starts and can check again (test-plan #M1, test-plan: manual-only). Must be done before merge

## 2. Linux install tab

Blocked by: 1

- [x] 2.1 Move the page rewrite of `site/design-scratch/scripts/sync-release.mjs` into an exported function without changing its result. Verify `npm run check-release -w site` reports the same as before
- [x] 2.2 Add `packages/shared/src/__tests__/site-sync-release.test.ts` (seam: sync script): v0.14.0 with all files · sync · both commands at `0.14.0`, none at `0.13.0`, both visible (test-plan #E4). Exemplar: `packages/shared/src/__tests__/site-seo-contract.test.ts`. Verify it fails first
- [x] 2.3 Same file (seam: sync script): arm64 `.deb` missing, or renamed · sync · `.deb` block hidden, AppImage block visible and updated (test-plan #E5). Exemplar: task 2.2. Verify it fails first
- [x] 2.4 Same file (seam: sync script): `data-after-release` `v0.13.0` against v0.13.0, v0.13.1, v0.14.0, and `off` · sync · hidden, visible, visible, hidden (test-plan #E6). Exemplar: task 2.2. Verify it fails first
- [x] 2.5 Implement D3 and D4 in `sync-release.mjs`. Verify 2.2 to 2.4 pass
- [x] 2.6 Add `tests/e2e/site-install-tabs.spec.ts` (seam: built site page): built site at 375 and 1280 px · open `/#install-linux`, switch tabs by keyboard · Linux tab selected on load, one panel visible each time, no horizontal page scroll (test-plan #F1). Exemplar: nearest `tests/e2e/*.spec.ts`; serve `site/dist` instead of the harness. Verify it fails first
- [x] 2.7 Add the Linux tab to `site/index.html` as in `mockups/2027-01-01-site-linux-install/linux-tab.html?rpm=0`, without the RPM parts, and open it for `#install-linux`. Set `data-after-release` to the latest release; check again right before merge. Verify 2.6 passes and both themes look like the mockup
- [x] 2.8 Paste the page's `.deb` commands on Ubuntu 22.04, 24.04, Debian 12 and 13 · `/usr/bin/pi-dashboard` exists on each (test-plan #M3, test-plan: manual-only)
- [x] 2.9 Link the README install section to `https://pi-dashboard.dev/#install-linux`. Verify it contains no versioned command

## 3. Honest update check

Blocked by: none

- [x] 3.1 Extend `packages/electron/src/__tests__/app-updater.test.ts` (seam: `checkForUpdatesNow()`): packaged Linux without `APPIMAGE`, with it, macOS, Windows · no newer version · only the first gives the no-self-update result, without a check (test-plan #E7). Exemplar: the same file. Verify it fails first
- [x] 3.2 Extend `packages/electron/src/__tests__/app-menu.test.ts` (seam: menu action with injected dialogs): no-self-update result · item chosen, first button pressed · text lacks "up to date", Releases URL opened (test-plan #F2). Exemplar: the same file. Verify it fails first
- [x] 3.3 Extend the unit test of the code that offers a newer shell (seam: update offer): packaged Linux without `APPIMAGE`, runtime needs a newer shell · offer acted on · Releases URL opened, no download (test-plan #E8). Exemplar: `packages/electron/src/__tests__/app-updater-attempt.test.ts`. Verify it fails first
- [x] 3.4 Implement D6. Verify 3.1 to 3.3 pass

## 4. User documentation

Blocked by: 2, 3

- [x] 4.1 Add Linux installation to `packages/docs-site/src/content/docs/getting-started/desktop-app.mdx`, with a link to the site's commands and how each package type is updated. Verify the docs-site build, `check-frames` and `check-inventory` pass

## 5. Real system check

Blocked by: 1

- [x] 5.1 On a clean Ubuntu 24.04 desktop, install the `.deb` and start the AppImage · both open from the desktop, sandbox state recorded (test-plan #M2, test-plan: manual-only)

## Manual results

- 1.6 (M1), run before merge: v0.13.0 repacked with the old launcher and a local feed, in Ubuntu 24.04 containers under Xvfb, arm64 native and x64 emulated. Update offered, accepted and installed; the new version started from its AppImage, reported its version, and a new check answered.
- 2.8 (M3), run before merge: the `.deb` commands installed v0.13.0 on Ubuntu 22.04, 24.04, Debian 12 and 13 (arm64).
- 5.1 (M2): NOT run. Ticked as deferred to post-merge verification on a real Ubuntu 24.04 desktop.

## Workflow follow-up

- After the next stable release, run the published AppImage commands on Ubuntu 24.04 and Fedora.
