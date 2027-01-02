# Proposal

## Why

The site lists Linux downloads but never says how to install them. The AppImage also fails on current systems: the v0.13.0 arm64 file does not start on a standard Ubuntu 24.04, and both files need the old `libfuse.so.2` library.

## What Changes

- Build the AppImage with electron-builder's newer launcher (`toolsets.appimage: "1.0.3"`), which carries its own FUSE library. Users need only the `fuse3` (or older `fuse`) package.
- Test in CI that the AppImage starts as a user would run it, not only unpacked.
- Stop telling `.deb` users that they are up to date. Their app cannot update itself, so "Check for updates…" will say so and link to the releases page.
- Add a "Linux" tab to the site's install section, with copyable commands for `.deb` and AppImage on x64 and ARM64.
- Keep the versions in those commands current through the existing release sync.
- Link to that tab from the README and the user guide, without copying versioned commands there.

Mockup: mockups/2027-01-01-site-linux-install (in this change; build the "before signed RPMs" state, `linux-tab.html?rpm=0`)

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `electron-build-pipeline`: what the AppImage needs on the user's system, and a CI start test.
- `electron-auto-update`: manual update check on installs that cannot update themselves.
- `dashboard-starter-identity`: where such installs get a newer app.
- `marketing-site`: Linux install commands kept in sync with the release.

## Impact

- **Code:** `packages/electron/electron-builder.yml`, `.github/workflows/_electron-build.yml`, `site/index.html`, `site/design-scratch/scripts/sync-release.mjs`, `README.md`, and the update check in `packages/electron/src/lib/` (`app-updater.ts`, `app-menu.ts`). No new dependency.
- **Compatibility:** installed AppImages keep updating in-app (to be proven before release, see tasks). As today, a file whose name contains a version is replaced by one with the new version in its name. Systems with only FUSE 2 tools still work (tested on Ubuntu 22.04).
- **Rollback:** remove the `toolsets` line and hide the AppImage commands in the same commit. The next release uses the old launcher.
- **Order:** the site must not show the AppImage commands before a release contains the fixed file.
- **Overlap:** `upgrade-electron-45` edits the same CI smoke step. `add-linux-rpm-package` builds on the Linux tab.
- Docs: packages/docs-site/src/content/docs/getting-started/desktop-app.mdx

## Out of Scope

- RPM packages (`add-linux-rpm-package`).
- apt, dnf or zypper repositories.

## Discipline Skills

- `stable-tests`: the start test runs a container and waits for a server.
- `review-code`: before commit.
