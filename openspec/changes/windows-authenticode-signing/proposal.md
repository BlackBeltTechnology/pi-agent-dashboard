## Why

Every Windows artifact we publish (`PI-Dashboard-Setup-<ver>-{x64,arm64}.exe` and
the `pi-dashboard.exe` inside `PI-Dashboard-win32-{x64,arm64}.zip`) is unsigned.
SmartScreen stops the first launch with "Windows protected your PC", and users must
click *More info → Run anyway*. Publisher reputation cannot build up without a
stable signature, so the problem does not fix itself.

SignPath Foundation accepted the project on 2026-12-28. It provides a free
production certificate and a signing service for open source projects. This
replaces the earlier Azure Trusted Signing plan of this change.

## What Changes

- Sign `pi-dashboard.exe` and the NSIS `Setup.exe` on **both** Windows legs, x64 and
  arm64, through SignPath from `_electron-build.yml`. There is no 32-bit x86 build.
- Sign in two stages per leg: the app exe first, so the ZIP and the installer both
  contain the signed file, then the installer.
- After the installer is signed, regenerate its `.blockmap` and refresh
  `latest.yml`. Both are hashed from the unsigned file today.
- Verify signatures in CI and fail the leg when one is missing or wrong.
- Signing is off by default, selected by a new `windows_signing_policy` input.
  Stable releases turn it on through a repository variable; nightlies and
  prereleases stay unsigned.
- Add a separate, uncached job to `ci-electron.yml` to rehearse signing from a branch.
- Align the PE metadata (product name and version) of the two signed files, which
  the Foundation requires.
- Add a "Code signing policy" section, which the Foundation requires, and replace
  the SmartScreen notes once signed releases ship.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `electron-build-pipeline`: Windows signing, metadata refresh, verification and
  PE metadata requirements; the Windows `ProductVersion` of plain release versions changes.
- `ci-electron-on-demand-build`: opt-in signed Windows build.

## Impact

- **Workflows:** `_electron-build.yml`, `publish.yml`, `ci-electron.yml`. `nightly.yml` is unchanged.
- **Code:** `packages/electron/forge.config.ts`, new scripts under `packages/electron/scripts/`.
- **New CI dependency:** `signpath/github-action-submit-signing-request`, pinned to a commit SHA.
- **GitHub settings:** secret `SIGNPATH_API_TOKEN` (the `CI builds` user's token),
  variable `WINDOWS_SIGNING_POLICY`.
- **SignPath settings:** two artifact configurations.
- **Release process:** each signed release needs four manual approvals in SignPath
  (two stages, two architectures). npm packages are published before the Electron
  legs run, so a late or denied approval delays the GitHub Release, not npm.
- **Users:** the publisher shown by Windows is **SignPath Foundation**. SmartScreen can
  still warn until the certificate has built reputation.
- **Compatibility:** installed versions accept signed updates, because
  `app-update.yml` has no `publisherName` to compare. No data migration.
- **Rollback:** clear `WINDOWS_SIGNING_POLICY`. Builds are unsigned again, no revert needed.

## Out of Scope

- The NSIS uninstaller. It is generated inside the installer build and cannot be
  submitted as a workflow artifact.
- Third-party binaries in the bundle (Node.js, Git, `rg`, `fd`, `jq`, `uv`, native
  modules). Foundation terms forbid signing upstream binaries; shipping them
  unsigned inside a signed installer is allowed.
- Setting `publisherName` for update verification. That would lock clients to one
  publisher, so it needs its own decision after the certificate has proven stable.
- Linux package signing.

## Discipline Skills

- `security-hardening`: a new CI secret and a third-party action in the release path.
- `doubt-driven-review`: before the first production-signed release is published.
- `review-code`: before the change is committed.
