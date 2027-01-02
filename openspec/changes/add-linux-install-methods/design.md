# Design

## Context

- `packages/electron/electron-builder.yml` sets no `toolsets`, so electron-builder 26.18.0 uses the legacy launcher (`node_modules/app-builder-lib/scheme.json`, `ToolsetConfig`).
- Findings on the published v0.13.0 files: both load `libfuse.so.2`; the arm64 launcher also links `libz.so`, a name that only development packages provide. With those installed, the arm64 file mounts.
- The existing CI smoke unpacks the AppImage (`.github/workflows/_electron-build.yml:828-871`), so it cannot see either fault.
- An arm64 AppImage built from the same app with launcher `1.0.3`, run as a normal user under Xvfb in privileged containers:

| System | FUSE package | Result |
|---|---|---|
| Ubuntu 24.04, Ubuntu 22.04, Debian 13, Fedora 45, Rocky 8 | `fuse3` | Window opens, `/api/health` answers |
| Ubuntu 22.04 | `fuse` (version 2) | Same |
| Ubuntu 24.04 | none | Does not start; names the missing FUSE setup |

- Unpacking works without FUSE, so the existing smoke keeps working. The file is 275 MB instead of 295 MB.
- `apt install ./pi-dashboard_0.13.0_arm64.deb` works on Ubuntu 22.04, 24.04, Debian 12 and 13 with no missing libraries.
- The new launcher still mounts under `/tmp/.mount_`, which the app checks for (`packages/electron/src/lib/bridge-register.ts:35`, `runtime-overlay-main.ts:254`, `packages/shared/src/platform/spawn-runtime.ts:551`).
- On a `.deb` install, `checkForUpdatesNow()` gets no result from the inactive updater and returns `up-to-date` (`packages/electron/src/lib/app-updater.ts`).
- `sync-release.mjs` handles only `site/index.html`.
- Not tried: an x64 build with the new launcher, and the in-app update from an old AppImage to a new one.

## Goals / Non-Goals

**Goals:** every command on the site works when pasted on a standard system.

**Non-Goals:** running the AppImage without any FUSE package.

## Decisions

- **D1. Launcher 1.0.3.** electron-builder labels it beta. Accepted, because the legacy launcher is broken on current systems and the new one is tested in CI. Documenting `libfuse2` instead was rejected: it does not fix arm64, and newer distributions drop it.
- **D2. Start test.** A new step runs the AppImage directly in two containers per architecture: Ubuntu 24.04 with only `fuse3`, and Ubuntu 22.04 with only `fuse`. The first proves that `libfuse.so.2` is not needed (the `fuse` package brings it along); the second proves that older mount tools work. It runs as a non-root user with a home outside `/tmp` (the server avoids port 8000 otherwise), waits up to 90 s for `/api/health`, and prints the launcher output on failure. The containers need `--privileged` for FUSE. The glibc-floor smoke is unchanged.
- **D3. Synced commands.** `sync-release.mjs` rewrites only versions inside elements marked `data-rel-cmd`. It then expands each command's file name for x64 and arm64 and hides the block unless both names are in the release. A renamed file therefore hides its block instead of leaving a dead link. The page rewrite moves into an exported function, because today the script fetches and exits at the top level and cannot be tested.
- **D4. First appearance.** The AppImage block starts hidden and names the last release with the old launcher (`data-after-release="v0.13.0"`). The sync shows it only for a newer release. That value is known at merge time, unlike the next version. The value `off` keeps the block hidden for every release. The `.deb` block is visible at once, with the version that is then current.
- **D5. Unversioned README and guide.** They link to `https://pi-dashboard.dev/#install-linux`, because nothing would keep versions there current. The page's tab script opens the Linux tab for that address; today it ignores the address.
- **D6. Manual update check.** A packaged Linux app that was not started from an AppImage shows that this install does not update itself, with a button to the releases page (`RELEASES_URL` in `update-dialogs.ts`). It makes no claim about being current. Scheduled checks stay silent.
- **D7. Proving the update.** v0.13.0 reads its feed from inside the image. The test repacks v0.13.0 with the old launcher and a feed on the local machine, then updates it to a new build, on both architectures.
- **D8. wget for the `.deb`.** Ubuntu and Debian desktops include it, curl often not. The AppImage commands try curl and then wget, because they serve every distribution.

## Seams under test

- `electron-builder.yml`, through `build-config-parity.test.ts`: catches loss of the launcher setting; misses launcher behaviour.
- The built AppImage, through the CI start step (new: today's smoke bypasses the launcher): catches missing libraries; misses desktop integration.
- `checkForUpdatesNow()`, through its existing unit tests: catches a false "up to date"; misses the native dialog.
- The menu action and the newer-shell offer, with injected dialogs: catch a wrong text or link; miss native rendering.
- The built site page in a browser (new: the site has no browser test in CI): catches broken tabs and overflow; misses visual quality.
- `sync-release.mjs` with a fixture release and page (new: it has no test): catches wrong versions and visibility; misses layout.

## Risks / Trade-offs

- [In-app update from the old launcher fails] → D7 must pass before the change is merged.
- [Ubuntu 24.04 restricts unprivileged user namespaces] → the AppImage's start script then turns the Chromium sandbox off instead of failing. This is today's behaviour and does not change. The site lists the `.deb` first for Debian and Ubuntu. Containers cannot show this, so check one real Ubuntu 24.04 system.
- [Until the next release, the download card still offers the old AppImage] → accepted; it is the current state, and the next release ends it.
- [Beta launcher is withdrawn] → the version and checksum are pinned by the installed electron-builder.

## Migration Plan

1. Merge. The site shows the `.deb` commands after the next deploy.
2. The next stable release ships the new AppImage. The release sync then shows its commands.

Rollback: remove the `toolsets` line and set `data-after-release="off"`. Once the launcher works again, set it to the last broken release.
