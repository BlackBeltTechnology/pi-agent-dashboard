# Spec Delta

## MODIFIED Requirements

### Requirement: Update-metadata files generated for every release artifact

The Electron build pipeline SHALL produce update-metadata YAML files alongside every artifact that updates itself, in the format consumed by `electron-updater`. These metadata files SHALL be named `latest.yml` (Windows), `latest-mac.yml` (macOS, listing both arm64 and x64 entries in `files[]`), and `latest-linux.yml` (Linux). Each metadata file SHALL contain `version`, `path`, `sha512`, `releaseDate`, and a `files[]` array describing each of those artifacts.

#### Scenario: Linux packages are not listed

- **WHEN** a Linux build produces a `.deb` or `.rpm`
- **THEN** `latest-linux*.yml` SHALL NOT list it, because these packages do not update themselves

#### Scenario: Windows build emits latest.yml

- **WHEN** the Windows electron build runs
- **THEN** the output directory SHALL contain `latest.yml` listing the NSIS installer's filename, sha512, and size
- **AND** the file's `version` field SHALL match the workspace package version

#### Scenario: macOS build emits unified latest-mac.yml

- **WHEN** both arm64 and x64 macOS builds have completed
- **THEN** a single `latest-mac.yml` SHALL be produced whose `files[]` array contains both DMGs
- **AND** the metadata SHALL be byte-identical regardless of which arch builder ran last (deterministic merge)

#### Scenario: Linux build emits latest-linux.yml

- **WHEN** the Linux electron build runs
- **THEN** the output directory SHALL contain `latest-linux.yml` listing the AppImage's filename, sha512, and size

#### Scenario: sha512 in metadata matches binary

- **WHEN** any `latest*.yml` is generated
- **THEN** every `sha512` field SHALL equal the actual sha512 of the corresponding artifact file as it will be uploaded to the GitHub Release (no post-upload edit may invalidate the hash)

### Requirement: Update-metadata uploaded with installers in the same release

Every upload to the GitHub Release SHALL include the matching `latest*.yml` metadata file alongside the corresponding installer. Upload of installer-without-metadata or metadata-without-installer SHALL be considered a failed release. This does not apply to Linux `.deb` and `.rpm` packages, which have no update metadata.

#### Scenario: Windows release contains installer + latest.yml

- **WHEN** a production tag publishes
- **THEN** the GitHub Release SHALL contain both the x64 and the arm64 NSIS `.exe` files AND a single `latest.yml` referencing both, the x64 installer first

#### Scenario: macOS release contains DMGs + latest-mac.yml

- **WHEN** a production tag publishes
- **THEN** the GitHub Release SHALL contain both arm64 and x64 `.dmg` files AND a single `latest-mac.yml` referencing both

#### Scenario: Linux release contains AppImage + latest-linux.yml

- **WHEN** a production tag publishes
- **THEN** the GitHub Release SHALL contain the `.AppImage` AND `latest-linux.yml`

#### Scenario: Operator corrects the metadata of a published release

- **GIVEN** a published release whose installers are attached and whose `latest*.yml` is wrong
- **WHEN** an operator replaces only the `latest*.yml` asset with one that lists every attached installer of that platform, each `files[]` entry naming an attached installer with matching `sha512` and `size`
- **THEN** the release SHALL NOT be considered failed, because it still holds every installer together with matching metadata
- **AND** the replacement SHALL still meet every other rule this capability sets for that metadata file (root `version`, `path`, `sha512` and `releaseDate`, and the x64-first `files[]` order for Windows); no rule is waived for an operator correction
- **AND** this applies to a recorded operator action only; workflow runs SHALL still not edit a release after creation

### Requirement: Cross-platform build script
A build script SHALL support building installers for all platforms from a single macOS or Linux host. On the native host it SHALL produce the same artifacts as CI (`.github/workflows/_electron-build.yml`): a macOS DMG + update ZIP (via `electron-forge package` → `electron-builder --mac --prepackaged`, targets taken from `electron-builder.yml`) or a Linux `.deb` + AppImage (via `electron-forge make` → `electron-builder --linux AppImage --prepackaged`), each with the `latest-*.yml` + `app-update.yml` update metadata electron-updater requires.

#### Scenario: RPM is built in CI only
- **WHEN** the local build script runs on any host
- **THEN** it SHALL NOT be expected to produce an RPM

#### Scenario: Native macOS build
- **WHEN** `npm run electron:build` runs on a darwin host
- **THEN** `build-installer.sh` SHALL run `electron-forge package --platform=darwin --arch=<host-or-requested-arch>` to produce (and, when `APPLE_IDENTITY` is set, sign) the `.app`
- **AND** SHALL then run `electron-builder --mac --prepackaged "<.app path>" --config electron-builder.yml` with `CSC_IDENTITY_AUTO_DISCOVERY=false` so the DMG and ZIP wrap the Forge-built `.app` without re-signing
- **AND** SHALL NOT name a mac target on the command line, so the target list in `electron-builder.yml` applies
- **AND** SHALL emit the DMG, the ZIP, `latest-mac.yml` + `app-update.yml` under `out/`

#### Scenario: Native Linux build
- **WHEN** `npm run electron:build` runs on a linux host
- **THEN** `build-installer.sh` SHALL run `electron-forge make` for the `.deb` (Forge `maker-deb`)
- **AND** SHALL run `electron-builder --linux AppImage --prepackaged "<packaged dir>" --config electron-builder.yml` for the AppImage + `latest-linux.yml` + `app-update.yml`

#### Scenario: Docker cross-build for Linux
- **WHEN** `npm run electron:build -- --linux` runs
- **THEN** it SHALL use Docker to build Linux DEB + AppImage with correct native modules

#### Scenario: Docker cross-build for Windows
- **WHEN** `npm run electron:build -- --windows` runs
- **THEN** it SHALL use Docker with NSIS to build a Windows installer

#### Scenario: All platforms
- **WHEN** `npm run electron:build -- --all` runs
- **THEN** it SHALL build native + Linux + Windows installers

### Requirement: Build-config parity lint

A repo-lint test SHALL assert that the Forge config (`packages/electron/forge.config.ts`) and the electron-builder config declare the same `appId`, `productName`/executable name, icon paths, and version source. Drift between the two configs caused historical packaging bugs (e.g. `pi-dashboard` vs `pi-dashboard-electron` mismatches); auto-update is sensitive to the same drift because the packaged app's `app-update.yml` is written by electron-builder while other artifacts may originate from Forge.

#### Scenario: RPM config uses its own product name

- **WHEN** the RPM config declares `productName` `pi-dashboard`, so that the install path has no space
- **THEN** the parity test SHALL require exactly that value, and the same `appId` and executable name as the other configs

#### Scenario: Lint passes when configs agree

- **WHEN** both configs declare the same `appId` (`com.blackbelt-technology.pi-dashboard`), `productName` (`PI Dashboard`), executable name (`pi-dashboard`), and icon paths
- **THEN** the parity test SHALL pass

#### Scenario: Lint fails on appId or productName drift

- **GIVEN** Forge declares `appId: 'foo'` and electron-builder declares `appId: 'bar'`
- **WHEN** the parity test runs
- **THEN** the test SHALL fail with a message naming the drift fields
