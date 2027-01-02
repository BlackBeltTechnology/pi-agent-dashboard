# Proposal

## Why

Users of Fedora, RHEL, Rocky, Alma, openSUSE and similar systems get no native package, only an AppImage. A test RPM made from v0.13.0 for arm64 installed and started on all nine RPM distributions tried. The x64 binaries have the same glibc needs, but an x64 RPM has not been built yet.

## What Changes

- Build `PI-Dashboard-<version>-x86_64.rpm` and `-aarch64.rpm` in the two Linux release legs, from the same packaged app as the `.deb` and AppImage.
- Fix the faults of electron-builder's default RPM output:
  - drop the `libXScrnSaver` dependency. RHEL 10 and EPEL 10 do not have it, and the shipped x64 and arm64 binaries neither link nor load it;
  - keep `/usr/bin/pi-dashboard` after an upgrade;
  - remove the install directory completely on uninstall;
  - ship no `/usr/lib/.build-id` links, which conflict with other Electron apps.
- Build the RPM with its own configuration, input copy and output directory, so it cannot change the AppImage or its update metadata.
- Sign the RPMs with a GPG key held by SignPath, reusing the account, CI token and approval flow of `windows-authenticode-signing`.
- Attach RPMs to a GitHub Release only when they are signed. Without a signing policy, releases and nightlies do not build RPMs at all, so an RPM fault cannot block them. The on-demand build always builds and tests them.
- Publish the public key on pi-dashboard.dev.
- Add RPM downloads and an RPM install method to the site. The README links there and names the key fingerprint. The commands go into the "Linux" tab that `add-linux-install-methods` adds.

Mockup: openspec/changes/archive/2027-01-02-add-linux-install-methods/mockups/2027-01-01-site-linux-install (owned by that change; this change adds the RPM parts of `linux-tab.html`)

## Capabilities

### New Capabilities

- `linux-rpm-package`: contents, compatibility, signing and release rules of the RPM package.

### Modified Capabilities

- `electron-build-pipeline`: RPMs are outside the update metadata, the local build script and the shared product name.
- `marketing-site`: RPM downloads, install method and public key.
- `ci-electron-on-demand-build`: opt-in signed RPM build.

## Impact

- **Depends on:** `windows-authenticode-signing` (branch `os/windows-authenticode-signing`, not merged). It adds the SignPath token, the signed rehearsal job and the code signing policy text that this change extends.
- **Also depends on:** `add-linux-install-methods` for the Linux tab and the synced commands.
- **Workflows:** `_electron-build.yml`, `publish.yml`, `ci-electron.yml`. `nightly.yml` is unchanged and stays unsigned.
- **Code:** new files under `packages/electron/` and `.signpath/`; `site/`; `README.md`. No runtime code changes.
- **CI dependency:** the `rpm` apt package on the Linux runners. No new npm dependency.
- **GitHub settings:** new variable `RPM_SIGNING_POLICY`.
- **SignPath settings:** a test and a release GPG key, two signing policies, one artifact configuration. Whether the Foundation plan includes a release GPG key must be confirmed with SignPath.
- **Release process:** two more manual approvals per stable release, one per architecture.
- **Users:** the app does not update itself. Users install the newer RPM over the old one, as with the `.deb`. Dashboard runtime updates still work in-app.
- **Compatibility:** glibc 2.28 or newer (RHEL 8). RHEL 7 and Amazon Linux 2 are not supported. Additive, no data migration.
- **Rollback:** clear `RPM_SIGNING_POLICY`. Later releases carry no RPM; installed copies keep working.
- Docs: packages/docs-site/src/content/docs/getting-started/desktop-app.mdx
- Docs: catalog

## Out of Scope

- A dnf/zypper repository for automatic updates. Planned as a follow-up.
- Signing the `.deb` or AppImage.

## Discipline Skills

- `security-hardening`: signing key trust, a CI secret and root-run package scripts.
- `doubt-driven-review`: before the release key is published, because users will trust it long term.
- `stable-tests`: the install tests start containers and wait for a server.
- `review-code`: before commit.
