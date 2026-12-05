## ADDED Requirements

### Requirement: macOS build emits a per-arch update ZIP

Every macOS build (CI and local) SHALL produce `PI-Dashboard-<version>-<arch>.zip` next to the DMG, from the same `.app` and without re-signing it. That build's `latest-mac.yml` SHALL list the ZIP with sha512 and size. The DMG SHALL remain the user-facing install artifact.

#### Scenario: CI darwin build emits DMG and ZIP

- **WHEN** the CI macOS build for arch `<arch>` completes
- **THEN** the output directory SHALL contain `PI-Dashboard-<version>-<arch>.dmg` AND `PI-Dashboard-<version>-<arch>.zip`
- **AND** that build's `latest-mac.yml` SHALL list both, each with sha512 and size equal to the file on disk

#### Scenario: Local single-arch build emits DMG and ZIP

- **WHEN** the local installer build runs for one macOS arch
- **THEN** it SHALL produce the DMG and the ZIP for that arch, and its `latest-mac.yml` SHALL list both
- **AND** the local `--mac-both` run is not required to emit merged two-arch metadata (merged metadata is produced only by the publish workflow)

#### Scenario: ZIP preserves the app's signature state and structure

- **WHEN** the CI macOS build extracts the produced ZIP
- **THEN** every regular file of the extracted `.app` SHALL match the source `.app` in relative path, mode and content hash, and every symbolic link SHALL match in relative path and target
- **AND** an ad-hoc-signed copy of the extracted `.app` SHALL pass strict deep verification
- **AND** strict deep signature verification SHALL give the same result for the extracted `.app` as for the source `.app`
- **AND** any failure SHALL fail the build before artifacts are uploaded, whether or not the source `.app` is Developer-ID signed

#### Scenario: Arch token keeps x64 Macs off the arm64 ZIP

- **WHEN** the x64 build emits its ZIP
- **THEN** the ZIP filename SHALL NOT contain `arm64`
- **AND** the arm64 build's ZIP filename SHALL contain `arm64`

## MODIFIED Requirements

### Requirement: DMG configuration
The macOS DMG SHALL be produced by `electron-builder` in `--prepackaged` mode (config: `electron-builder.yml`), NOT by a Forge maker. Its artifact filename SHALL uniquely identify the target architecture so the GitHub Release can carry per-arch DMG assets without basename collision. The same `artifactName` pattern SHALL apply to the macOS update ZIP.

#### Scenario: DMG basename includes version and architecture
- **WHEN** `electron-builder --mac --prepackaged` runs against a `darwin/arm64` Forge-packaged `.app`
- **THEN** the produced DMG basename SHALL match `PI-Dashboard-${version}-arm64.dmg` per `electron-builder.yml` `mac.artifactName`
- **AND WHEN** it runs against a `darwin/x64` `.app`
- **THEN** the basename SHALL match `PI-Dashboard-${version}-x64.dmg`
- **AND** `${version}` SHALL be `packages/electron/package.json#version`

#### Scenario: DMG icon
- **WHEN** the DMG is built
- **THEN** `electron-builder.yml` `mac.icon` SHALL point at `resources/icon.icns`

#### Scenario: GitHub Release contains two distinct DMG assets per release
- **WHEN** a release tag is pushed AND the publish workflow's `electron` matrix completes both the `darwin/arm64` and `darwin/x64` legs
- **THEN** the resulting GitHub Release SHALL contain exactly two DMG assets with distinct arch-identifying basenames
- **AND** neither asset SHALL have an arch-ambiguous basename such as `PI Dashboard.dmg`

#### Scenario: Config parity test pins the DMG identity
- **WHEN** the test suite runs in `packages/electron/`
- **THEN** `build-config-parity.test.ts` SHALL assert `appId`, `productName`, and `executableName` agree across `forge.config.ts`, `electron-builder.yml`, and `electron-builder-nsis.json`
- **AND** there SHALL be NO test asserting a `@electron-forge/maker-dmg` resolved `name` field (the maker was removed)

### Requirement: Cross-platform build script
A build script SHALL support building installers for all platforms from a single macOS or Linux host. On the native host it SHALL produce the same artifacts as CI (`.github/workflows/_electron-build.yml`): a macOS DMG + update ZIP (via `electron-forge package` → `electron-builder --mac --prepackaged`, targets taken from `electron-builder.yml`) or a Linux `.deb` + AppImage (via `electron-forge make` → `electron-builder --linux AppImage --prepackaged`), each with the `latest-*.yml` + `app-update.yml` update metadata electron-updater requires.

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
