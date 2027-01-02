## Purpose

Electron desktop packaging pipeline. Defines forge project config, bundled
Node + server tree, per-platform installers (DMG/DEB/AppImage/Windows ZIP +
NSIS Setup.exe), CI build matrix, version/branding metadata, and — on Windows — the
embedded dugite-native git+sh bundle.

## Requirements

### Requirement: electron-forge project configuration
The project SHALL include a `packages/electron/` directory with Electron main process entry point, preload script, and forge configuration.

#### Scenario: Forge config exists
- **WHEN** the project is set up for Electron builds
- **THEN** `packages/electron/forge.config.ts` SHALL define the Linux DEB maker
- **AND** it SHALL NOT define an AppImage maker, and `packages/electron/package.json` SHALL NOT depend on one: the AppImage is produced by electron-builder (see `AppImage Linux package`)

#### Scenario: Main process entry point
- **WHEN** the Electron app starts
- **THEN** it SHALL load `packages/electron/src/main.ts` as the main process entry point

#### Scenario: Executable name
- **WHEN** the app is packaged
- **THEN** the binary SHALL be named `pi-dashboard` (via `executableName` in packagerConfig)

### Requirement: Node.js binary included as extraResources
The build pipeline SHALL download and include the correct Node.js binary for the target platform in the packaged app's resources.

#### Scenario: extraResources configured
- **WHEN** the app is packaged
- **THEN** the stripped Node.js binary (node + npm only) SHALL be placed in `resources/node/`

#### Scenario: Bundled Node available only when present
- **WHEN** the bundled Node directory does not exist (local dev without download)
- **THEN** `forge.config.ts` SHALL skip including it in extraResources (conditional inclusion)

### Requirement: CI build matrix
A GitHub Actions workflow SHALL build Electron installers for all target platforms AND every supported (platform, arch) tuple. The matrix SHALL include exactly one row per published artifact; missing rows are a regression.

#### Scenario: CI produces macOS arm64 DMG
- **WHEN** the CI workflow runs on the GitHub-hosted arm64 macOS runner `macos-latest` (was `macos-14` until GitHub stopped scheduling it: "The configuration 'macos-14-arm64-us-default' is not supported", 2026-11-24)
- **THEN** it SHALL produce a `.dmg` for arm64
- **AND** the matrix row SHALL declare `platform: darwin, arch: arm64, node-arch: arm64`

#### Scenario: CI produces macOS x64 DMG
- **WHEN** the CI workflow runs on the GitHub-hosted Intel x86_64 macOS runner (currently `macos-15-intel`; was `macos-13` until its retirement on 2025-12-08)
- **THEN** it SHALL produce a `.dmg` for x64
- **AND** the matrix row SHALL declare `platform: darwin, arch: x64, node-arch: x64`
- **AND** the row SHALL NOT be omitted on the grounds that `forge.config.ts` declares `packagerConfig.arch: "universal"` — the workflow's `--arch=${{ matrix.arch }}` CLI flag overrides packagerConfig and the universal hint is a no-op in the current pipeline
- **AND** when GitHub retires `macos-15-intel` (announced end-of-life 2027-08), the team MUST migrate to a universal-binary build OR a self-hosted Intel runner OR drop x64 macOS support — there will be no GitHub-hosted Intel x86_64 replacement after that date

#### Scenario: CI produces Linux x64 artifacts
- **WHEN** the CI workflow runs on `ubuntu-latest` runner
- **THEN** it SHALL produce an `.AppImage` and `.deb` for x64

#### Scenario: CI produces Linux arm64 artifacts
- **WHEN** the CI workflow runs on `ubuntu-24.04-arm` runner
- **THEN** it SHALL produce a `.deb` and an `.AppImage` for arm64
- **AND** the AppImage SHALL be produced by electron-builder `--prepackaged` from the Forge-packaged arm64 app

#### Scenario: CI produces Windows x64 NSIS installer
- **WHEN** the CI workflow runs on `windows-latest` runner with `arch: x64`
- **THEN** it SHALL produce a `PI-Dashboard-Setup-${version}-x64.exe` (NSIS) and a ZIP archive
- **AND** it SHALL NOT produce a portable `.exe` (the 7-Zip SFX portable target was removed by this change)

#### Scenario: CI produces Windows arm64 NSIS installer
- **WHEN** the CI workflow runs on `windows-latest` runner with `arch: arm64`
- **THEN** it SHALL produce a `PI-Dashboard-Setup-${version}-arm64.exe` (NSIS) and a ZIP archive
- **AND** it SHALL NOT produce a portable `.exe`
- **AND** arm64 NSIS support SHALL be provided by electron-builder's native arm64 NSIS templating

#### Scenario: CI installs Linux build dependencies
- **WHEN** the CI workflow runs on any Linux runner
- **THEN** it SHALL install `dpkg`, `fakeroot`, `libarchive-tools`, `libfuse2`, and `squashfs-tools` before building

#### Scenario: Per-(platform, arch) artifact upload
- **WHEN** any matrix row completes successfully
- **THEN** its artifacts SHALL be uploaded with name `electron-${platform}-${arch}` so the `github-release` job can collect every distributable

### Requirement: macOS deployment target is pinned
The macOS DMG SHALL declare a deployment target of macOS 13.0 (Ventura) so binaries
launch on every macOS version from Ventura forward, regardless of which macOS version
the GitHub-hosted runner image happens to be on. The pin MUST be defensive: even if a
future change introduces a native module compiled from source on the runner, the
produced bundle SHALL still launch on Ventura and Sonoma.

The floor SHALL be enforced at four independent points — the declared intent
(`forge.config.ts`), the compiler contract (`MACOSX_DEPLOYMENT_TARGET`), a
post-build verification step, and a canary proving the verification step's
extractor is not blind — so that a runner-image upgrade, a source-compiled
module, or a silently-degraded extractor cannot raise it unnoticed.

#### Scenario: forge.config.ts pins LSMinimumSystemVersion
- **WHEN** the Electron app is packaged on any macOS runner (currently `macos-latest` for arm64, `macos-15-intel` for x64)
- **THEN** `packages/electron/forge.config.ts > packagerConfig.extendInfo` SHALL set `LSMinimumSystemVersion: "13.0"`
- **AND** the produced `<App>.app/Contents/Info.plist` SHALL contain `<key>LSMinimumSystemVersion</key><string>13.0</string>`

#### Scenario: Workflow exports MACOSX_DEPLOYMENT_TARGET
- **WHEN** the `Make Electron distributables` step runs on any darwin matrix row
- **THEN** the step's environment SHALL include `MACOSX_DEPLOYMENT_TARGET=13.0`
- **AND** any native module compiled from source by `node-gyp` during the build SHALL inherit that target via the standard Xcode toolchain env-var contract

#### Scenario: CI verifies the produced floor matches the spec
- **WHEN** the produced DMG is mounted post-build
- **THEN** the workflow SHALL extract `LSMinimumSystemVersion` from `<App>.app/Contents/Info.plist` and fail the job if the value is anything other than `13.0`
- **AND** the workflow SHALL run `otool -l` against the inner Mach-O `pi-dashboard` binary and require `LC_BUILD_VERSION.minos` major-version to be **exactly** `13` for both `darwin/x64` and `darwin/arm64` — a mismatch in **either** direction SHALL fail the job
- **AND** the previous per-arch expectation (`10` for x64, `11` for arm64) SHALL be removed rather than re-based, since at the current floor both arches converge
- **AND** the equality check replaces the previous upward-only (`-gt`) comparison: under the old 10.15 target a below-floor `minos` was unreachable on x64 (10 was already the minimum expressible), whereas at the current floor a below-floor value becomes reachable and MUST NOT pass
- **AND** the step's diagnostic text SHALL NOT attribute this binary's `minos` to `MACOSX_DEPLOYMENT_TARGET`: the otooled binary is the renamed **Electron prebuilt**, whose `LC_BUILD_VERSION` is baked by the upstream Electron release and copied verbatim. This check therefore functions as an **upstream-floor tripwire** (it fails when a future Electron raises its own macOS floor), and its diagnostic SHALL say so
- **AND** the `minos` extractor SHALL be multi-slice-safe: a universal/fat Mach-O emits one load-command set per architecture, so an extractor that reads only the first match SHALL either check every slice or fail explicitly when more than one is present
- **AND** the job SHALL emit a `::warning::` (not fail) if `minos` cannot be extracted from the produced app binary (e.g., an unrecognized load-command format), so the verification is robust to future Mach-O format changes — PROVIDED the extractor has first proven itself on the installed Electron prebuilt: before inspecting the produced binary the job SHALL run the same extractor over the prebuilt at `<electron-dir>/dist/Electron.app/Contents/MacOS/Electron` and SHALL fail (not warn) unless that yields a NUMERIC `minos` major, naming the extractor and the sample. A non-numeric result SHALL fail the canary too, because `non-numeric` also maps to a passing `::warning::` on the produced binary, so accepting it would leave the upstream-floor tripwire just as silently disabled as a blind extractor would
- **AND** the job SHALL NOT pass when the produced app binary cannot be located at all: a mounted DMG whose `<App>/Contents/MacOS` holds no regular file SHALL fail the job, not emit a `::warning::` and skip the check, since skipping disables the tripwire on the lookup axis exactly as a blind extractor disables it on the extraction axis
- **AND** the canary's verdict logic SHALL live as a pure, `otool`-text-taking predicate beside `extractMinosValues` so it is covered by the electron build-contract vitest project, which runs on Linux where `otool` does not exist; only the `otool` invocation itself SHALL live in the CI-facing script

#### Scenario: Canary sample is installed before the floor check runs
- **GIVEN** `electron` declares no `scripts` field (its `install.js` is exposed as `bin.install-electron`), so no install lifecycle populates `<electron-dir>/dist`, and darwin builds package from the `@electron/get` cache
- **WHEN** the darwin legs of `_electron-build.yml` run
- **THEN** the job SHALL run `node install.js` in the directory reported by `node packages/shared/bin/pi-dashboard-resolve-tool.cjs electron` before the floor-check step, so the canary's reference binary exists
- **AND** the electron directory SHALL be obtained from that resolver rather than a hard-coded `node_modules/electron` path, with `_electron-build.yml` added to the hard-coded-path lint's scanned files so the literal cannot return

#### Scenario: Blind extractor fails the job instead of passing it
- **GIVEN** an `otool -l` output shape the extractor does not recognise
- **WHEN** the floor check runs on macOS
- **THEN** the canary over the installed Electron prebuilt SHALL return no `minos` value and the job SHALL fail with `::error::` naming `extractMinosValues` and the prebuilt path

#### Scenario: Canary cannot run its tool
- **GIVEN** `otool` cannot be executed at all — absent from `PATH`, or exiting non-zero
- **WHEN** the canary runs over the installed Electron prebuilt
- **THEN** the job SHALL fail with `::error::` naming the extractor and the sample, NOT degrade to the `::warning::` + exit 0 path the produced-binary check uses for an exec failure, because a floor check that cannot run its own tool is misconfigured rather than facing a novel binary

#### Scenario: Non-numeric canary result fails the job
- **GIVEN** an `otool -l` output whose `minos` major is present but not numeric
- **WHEN** the canary runs over the installed Electron prebuilt
- **THEN** the job SHALL fail with `::error::` rather than proceeding to the produced-binary check

#### Scenario: Missing produced binary fails the job
- **GIVEN** a mounted DMG whose `<App>/Contents/MacOS` contains no regular file
- **WHEN** the floor-check step looks up the main binary
- **THEN** the job SHALL emit `::error::`, detach the mount, and exit non-zero

#### Scenario: Novel shape on the produced binary alone still warns
- **GIVEN** the canary extracted a value from the prebuilt
- **WHEN** the produced app binary yields no `minos`
- **THEN** the job SHALL emit `::warning::` and pass, as before

#### Scenario: A floating arm64 runner image cannot raise the floor
- **WHEN** `macos-latest` moves to a newer macOS image without a workflow change
- **THEN** the produced arm64 bundle SHALL still declare `LSMinimumSystemVersion` 13.0 and the post-build floor check SHALL still run on the darwin-arm64 leg

### Requirement: Local builder produces correct artifacts across arches
The local-build helper `packages/electron/scripts/build-installer.sh` SHALL produce arch-correct macOS DMGs when invoked back-to-back with different `--arch` values, without requiring the user to manually clean intermediate caches between runs.

#### Scenario: Stale-arch caches are invalidated automatically
- **WHEN** `build-installer.sh` runs on darwin with a requested arch that differs from the previously-built arch (tracked via `resources/.last-arch` sentinel)
- **THEN** it SHALL delete `resources/node/` and `resources/server/` before re-running the corresponding bundle steps
- **AND** it SHALL update the sentinel after the bundle completes

#### Scenario: Cross-arch native modules built via Rosetta
- **WHEN** `build-installer.sh` runs on an Apple Silicon host (`uname -m` = `arm64`) with `--arch x64`
- **THEN** it SHALL verify Rosetta 2 is installed by probing `arch -x86_64 /usr/bin/true` and exit non-zero with an actionable error message (`softwareupdate --install-rosetta --agree-to-license`) if the probe fails
- **AND** it SHALL invoke `bundle-server.mjs` under `arch -x86_64` so that npm installs x64 prebuilt binaries (notably node-pty's `prebuilds/darwin-x64/pty.node`)

#### Scenario: Intel host cannot cross-build arm64 locally
- **WHEN** `build-installer.sh` runs on an Intel host (`uname -m` = `x86_64`) with `--arch arm64`
- **THEN** it SHALL exit non-zero with a clear message that Intel hosts cannot cross-build arm64 locally (Rosetta is one-way) and recommend using CI for arm64 validation

#### Scenario: --mac-both produces both DMGs in one run
- **WHEN** `build-installer.sh --mac-both` runs on an Apple Silicon host
- **THEN** it SHALL build the arm64 DMG, invalidate per-arch caches, build the x64 DMG, and emit a final smoke summary listing both output files with their Mach-O arch tags from `file`
- **AND** it SHALL fail fast on Intel hosts and on non-darwin hosts with a clear error message

### Requirement: NSIS Windows installer
The Windows installer SHALL be produced by `electron-builder --win nsis` extended with a custom include script at `packages/electron/build/installer.nsh` (consumed via electron-builder's `nsis.include` config option). The installer SHALL be a per-user assisted wizard install — NOT a one-click silent install AND NOT a multi-user install — that lets the user choose the install directory. The installer SHALL NOT present an install-mode page and SHALL NOT offer a per-machine ("Install for everyone") option. Installer filename, default install directory, Start Menu shortcut, Apps & Features registry entry, and uninstaller display name SHALL all be pinned explicitly via electron-builder NSIS config so that defaults derived from the npm package name cannot reintroduce mismatches. The `appId` SHALL be `hu.blackbelt.pi-dashboard` and SHALL NOT change once shipped.

#### Scenario: NSIS toolchain
- **WHEN** the Windows installer is built
- **THEN** it SHALL be produced by `npx electron-builder --win nsis --<arch> --config electron-builder-nsis.json`
- **AND** the electron-builder config SHALL reference `packages/electron/build/installer.nsh` via the `nsis.include` option
- **AND** the build SHALL NOT use `@felixrieseberg/electron-forge-maker-nsis` (removed in v0.5.0 and not reintroduced)
- **AND** the build SHALL NOT use `nsis.script` (full script replacement — we extend electron-builder's generated script, not replace it)

#### Scenario: Per-user assisted wizard install
- **WHEN** the user runs Setup.exe
- **THEN** electron-builder NSIS config SHALL set `oneClick: false`, `perMachine: false`, `allowToChangeInstallationDirectory: true`, and `allowElevation: true`
- **AND** the config SHALL NOT omit `perMachine` (omission would enable multi-user mode, which is forbidden)
- **AND** the wizard SHALL present, in order: Welcome → Choose Install Location (editable, pre-filled with the per-user default) → Install progress → Finish
- **AND** the wizard SHALL NOT present an install-mode page
- **AND** the Finish page SHALL offer a "Launch PI Dashboard" checkbox (default checked)

#### Scenario: Per-user install (default path)
- **WHEN** the user accepts the default install location
- **THEN** the install SHALL proceed without UAC elevation
- **AND** the default install dir SHALL be `%LOCALAPPDATA%\Programs\PI Dashboard\`
- **AND** the Add/Remove Programs entry SHALL be registered under `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\PI Dashboard`
- **AND** the Start Menu shortcut SHALL be created under the user's per-profile Start Menu
- **AND** the installer SHALL NOT write to `HKLM` and SHALL NOT register a per-machine entry

#### Scenario: User-chosen install location
- **WHEN** the user changes the install location in the Choose-Install-Location page (or passes `/D=<path>` on a silent install)
- **THEN** the installer SHALL install to that path
- **AND** the executable SHALL be `<chosen path>\PI Dashboard.exe`
- **AND** the uninstaller SHALL be written to `<chosen path>\Uninstall PI Dashboard.exe`
- **AND** the Add/Remove Programs entry's `InstallLocation` registry value SHALL contain the chosen path

#### Scenario: Start Menu shortcut
- **WHEN** installation completes
- **THEN** a Start Menu shortcut named `PI Dashboard` SHALL exist under `%APPDATA%\Microsoft\Windows\Start Menu\Programs\`
- **AND** the shortcut target SHALL be `%LOCALAPPDATA%\Programs\PI Dashboard\PI Dashboard.exe`

#### Scenario: Add/Remove Programs entry contents
- **WHEN** installation completes
- **THEN** the Add/Remove Programs entry (under HKCU — per-user only) SHALL contain: DisplayName `PI Dashboard`, Publisher `BlackBelt Technology`, DisplayVersion matching the release version, DisplayIcon pointing at `<install dir>\PI Dashboard.exe`, UninstallString and QuietUninstallString pointing at `<install dir>\Uninstall PI Dashboard.exe`, InstallLocation equal to the actual install dir, EstimatedSize, NoModify=1, NoRepair=1
- **AND** the entry SHALL be visible in Settings → Apps → Installed apps

#### Scenario: Uninstaller preserves user data
- **WHEN** the user runs the uninstaller
- **THEN** it SHALL remove `%LOCALAPPDATA%\Programs\PI Dashboard\` and the Add/Remove Programs entry
- **AND** it SHALL NOT delete `%USERPROFILE%\.pi\` (agent runtime, sessions, settings)
- **AND** it SHALL NOT delete `%USERPROFILE%\.pi-dashboard\` (managed dependencies, version markers)
- **AND** the uninstaller's final page SHALL display a notice that user data has been preserved and how to remove it manually

#### Scenario: Installer artifact naming
- **WHEN** the Windows installer is built
- **THEN** the produced artifact SHALL be named `PI-Dashboard-Setup-${version}-${arch}.exe` (e.g. `PI-Dashboard-Setup-0.5.5-x64.exe`)
- **AND** the artifact SHALL be uploaded to the GitHub Release alongside the `.zip` artifacts
- **AND** the filename SHALL satisfy the marketing-site classifier in `site/src/lib/github-release.ts` such that it is routed to `kind: "Installer (.exe)"` with priority 0

#### Scenario: NSIS compatible with electron-updater
- **WHEN** the app is installed via Setup.exe on Windows
- **THEN** the on-disk layout SHALL be compatible with `electron-updater`'s NSIS differ channel (wiring of the channel itself is out of scope for this requirement; see `fix-electron-auto-update-pipeline`)

### Requirement: AppImage Linux package
The Linux build SHALL produce an AppImage in addition to the existing DEB package.

#### Scenario: AppImage maker configured
- **WHEN** the Linux build runs
- **THEN** electron-builder `--linux AppImage --prepackaged <Forge-packaged dir>` SHALL produce a single `.AppImage` file that runs on any Linux distribution with the supported glibc version and a FUSE mount tool

#### Scenario: AppImage includes app icon
- **WHEN** the AppImage is built
- **THEN** it SHALL embed the app icon for display in desktop environments

### Requirement: DEB package configuration
The DEB maker SHALL produce a properly branded Debian package.

#### Scenario: DEB metadata
- **WHEN** the DEB package is built
- **THEN** it SHALL include productName "PI Dashboard", description, icon, categories (Development, Utility), and a custom desktop entry with StartupWMClass, Terminal=false, and Keywords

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

### Requirement: npm scripts for Electron
The project SHALL add npm scripts for Electron development and building.

#### Scenario: Electron dev script
- **WHEN** `npm run electron:dev` is run
- **THEN** it SHALL start Electron in dev mode pointing at the external dev server

#### Scenario: Electron build script
- **WHEN** `npm run electron:make` is run
- **THEN** it SHALL produce platform installers in `out/`

#### Scenario: Electron full build script
- **WHEN** `npm run electron:build` is run
- **THEN** it SHALL run `build-installer.sh` which handles client build, server bundling, Node.js download, `electron-forge package`/`make`, and the `electron-builder --prepackaged` DMG/AppImage step

#### Scenario: Icon generation script
- **WHEN** `npm run icons` is run from `packages/electron/`
- **THEN** it SHALL generate `.icns`, `.ico`, and resized PNGs from the master icon

### Requirement: Electron devDependency pinned to literal version
The `packages/electron/package.json` `devDependencies.electron` field SHALL be a literal semver string (e.g. `"43.4.1"`), NOT a range (`"^43.0.0"`). `app-builder-lib`'s `getElectronVersionFromInstalled` does not walk up the workspace tree to find an electron module hoisted to the root `node_modules/`, so it falls back to reading the version literal from `packages/electron/package.json` and applying a fixed-version regex (`/^\d/`). A range value beginning with `^` or `~` fails the regex and produces `Cannot compute electron version from installed node modules` on Windows NSIS builds (the only consumer of electron-builder under the hood). Pinning the literal value is the workaround electron-builder itself recommends in [issue #3984](https://github.com/electron-userland/electron-builder/issues/3984#issuecomment-504968246).

#### Scenario: electron field is a literal version
- **WHEN** `packages/electron/package.json` is parsed
- **THEN** `devDependencies.electron` SHALL match the regex `^\d+\.\d+\.\d+(-[A-Za-z0-9.-]+)?$` (a literal semver, no `^` or `~` prefix)

#### Scenario: Windows NSIS build resolves electron version
- **WHEN** the electron matrix's `windows-latest` variant runs `electron-forge make` and the NSIS maker invokes `app-builder-lib`
- **THEN** `getElectronVersionFromInstalled` SHALL return successfully without throwing `Cannot compute electron version from installed node modules`

### Requirement: Single user-visible name `pi-dashboard` across every Windows install layer
The Electron app SHALL present a single, consistent name `pi-dashboard` (lowercase, no spaces, no `-electron` suffix) at every Windows install layer that is visible to the end user. The four layers covered: NSIS installer filename, install directory under `%LOCALAPPDATA%\Programs\`, Start Menu shortcut target, and Apps & Features registry display name.

#### Scenario: NSIS installer filename uses `pi-dashboard`
- **WHEN** the electron build matrix runs `electron-forge make` for `win32/x64`
- **THEN** the produced NSIS installer SHALL be named `pi-dashboard-Setup-${version}.exe` (no `-electron` suffix, no embedded productName like "PI Dashboard")

#### Scenario: Install directory uses `pi-dashboard`
- **WHEN** an end user runs the NSIS installer
- **THEN** the app SHALL install to `%LOCALAPPDATA%\Programs\pi-dashboard\`
- **AND NOT** to `%LOCALAPPDATA%\Programs\@blackbelt-technologypi-dashboard-electron\`
- **AND NOT** to `%LOCALAPPDATA%\Programs\pi-dashboard-electron\`

#### Scenario: Start Menu shortcut targets the actual binary
- **WHEN** the NSIS installer creates the Start Menu shortcut
- **THEN** the shortcut SHALL point to `%LOCALAPPDATA%\Programs\pi-dashboard\pi-dashboard.exe`
- **AND** Windows SHALL NOT display the "Missing Shortcut" dialog when the user clicks the shortcut

#### Scenario: Apps & Features displays a clean name
- **WHEN** an end user opens Apps & Features in Windows Settings
- **THEN** the entry SHALL display as `pi-dashboard` (NOT `pi-dashboard-electron`, NOT `@blackbelt-technologypi-dashboard-electron`)

### Requirement: `productName` and NSIS config explicit override
The `packages/electron/package.json` `productName` field SHALL be the literal string `"pi-dashboard"`. The Forge NSIS maker config in `packages/electron/forge.config.ts` SHALL extend its `getAppBuilderConfig` callback to return an object that explicitly pins `productName`, `appId`, and `nsis.artifactName` / `shortcutName` / `uninstallDisplayName`. The override is required because electron-builder's NSIS install-dir name fallback chain reads the npm `name` field with slashes stripped — without the explicit override, the install dir is `@blackbelt-technologypi-dashboard-electron` regardless of `productName`.

#### Scenario: package.json productName is `pi-dashboard`
- **WHEN** `packages/electron/package.json` is parsed
- **THEN** the `productName` field SHALL equal the literal string `"pi-dashboard"`

#### Scenario: NSIS maker config pins all visible names
- **WHEN** Forge resolves the NSIS maker's `getAppBuilderConfig` callback
- **THEN** the returned object SHALL contain:
  - `productName: "pi-dashboard"`
  - `appId: "com.blackbelt-technology.pi-dashboard"` (no `-electron` suffix)
  - `nsis.artifactName: "pi-dashboard-Setup-${version}.exe"`
  - `nsis.shortcutName: "pi-dashboard"`
  - `nsis.uninstallDisplayName: "pi-dashboard"`

#### Scenario: existing `publish: null` injection preserved
- **WHEN** the NSIS maker's `getAppBuilderConfig` callback runs
- **THEN** the returned object SHALL also contain `publish: null` (preserves the existing pre-fix behaviour that prevents electron-builder from attempting auto-publish)

### Requirement: Windows VERSIONINFO derived from 4-integer build version under prerelease slugs

When `forge.config.ts` is evaluated with a `package.json#version` that is not a plain SemVer triple (i.e. contains a prerelease suffix such as the slug ci-electron.yml produces), the configuration SHALL produce a 4-integer build version for Windows PE VERSIONINFO consumption AND SHALL scope the `appVersion` override to Windows build hosts so that darwin/linux artifacts continue to carry the full SemVer slug in their platform-native version surfaces.

The 4-integer version SHALL be derived from:

- components 1–3: the leading `MAJOR.MINOR.PATCH` integer triple of `package.json#version` (missing or non-integer components default to `0`)
- component 4: `process.env.GITHUB_RUN_NUMBER` parsed as an integer (defaults to `0` when undefined / empty / non-integer)

Result format: matches `^\d+\.\d+\.\d+\.\d+$` for all inputs.

#### Scenario: plain release slug — both Windows and POSIX get the same version

- **WHEN** `package.json#version` equals `0.5.3` AND `GITHUB_RUN_NUMBER` equals `42`
- **THEN** `packagerConfig.buildVersion` SHALL equal `"0.5.3.42"`
- **AND** on darwin/linux, `packagerConfig.appVersion` SHALL be unset (defaults to `pkgVersion`)
- **AND** on Windows, `packagerConfig.appVersion` SHALL equal `"0.5.3.42"`

#### Scenario: ci-electron prerelease slug — base triple preserved, suffix dropped

- **WHEN** `package.json#version` equals `0.5.3-ci.20260525-141712.feat-enable-standalo.2206c1e` AND `GITHUB_RUN_NUMBER` equals `42`
- **THEN** `packagerConfig.buildVersion` SHALL equal `"0.5.3.42"` (suffix discarded, base triple kept)
- **AND** on Windows, `packagerConfig.appVersion` SHALL also equal `"0.5.3.42"`
- **AND** on darwin/linux, `packagerConfig.appVersion` SHALL remain unset so `CFBundleShortVersionString` shows the full SemVer slug

#### Scenario: local build — no GITHUB_RUN_NUMBER

- **WHEN** `GITHUB_RUN_NUMBER` is undefined AND `package.json#version` equals `0.5.3`
- **THEN** `packagerConfig.buildVersion` SHALL equal `"0.5.3.0"`
- **AND** `tsx packages/electron/forge.config.ts` SHALL load without throwing

#### Scenario: `@electron/packager resedit` accepts the derived version on Windows

- **WHEN** `electron-forge make` runs on `windows-latest` with `packagerConfig.buildVersion = "0.5.3.42"` AND `packagerConfig.appVersion = "0.5.3.42"`
- **THEN** `WindowsApp.runResedit` SHALL succeed (no `parseVersionString` throw)
- **AND** the produced `pi-dashboard.exe` Windows PE VERSIONINFO SHALL carry `FileVersion = 0.5.3.42` AND `ProductVersion = 0.5.3.42`

#### Scenario: `app.getVersion()` reflects the full SemVer slug regardless of platform

- **WHEN** the Windows-packaged artifact runs AND user code calls `app.getVersion()`
- **THEN** the return value SHALL equal `package.json#version` at package time (full SemVer slug, e.g. `0.5.3-ci.20260525-141712.feat-enable-standalo.2206c1e`)
- **AND** the 4-integer VERSIONINFO override SHALL be visible only in Windows Explorer → Properties → Details, not in the running app

### Requirement: VERSIONINFO `LegalCopyright` and Info.plist `NSHumanReadableCopyright` carry a BlackBelt-branded string

`forge.config.ts` SHALL set `packagerConfig.appCopyright` to a non-empty string containing the token `BlackBelt Technology`. The field is universal (not Windows-gated): `@electron/packager` maps it to Windows VERSIONINFO `LegalCopyright` AND macOS Info.plist `NSHumanReadableCopyright`. Without the override, both platforms inherit the Electron framework's default (`"Copyright (C) 2015 GitHub, Inc."`), which is visible in Windows Explorer → Properties → Details → Copyright and macOS Finder → Get Info.

The year SHALL be a fixed integer (not `new Date().getFullYear()`) so builds are deterministic.

#### Scenario: Windows artifact Copyright field shows BlackBelt branding

- **WHEN** the user opens `pi-dashboard.exe` Properties → Details on Windows
- **THEN** the `Copyright` row SHALL begin with `Copyright © <year> BlackBelt Technology`
- **AND** SHALL NOT contain `GitHub, Inc.`

#### Scenario: macOS artifact Get Info shows BlackBelt branding

- **WHEN** the user opens `PI-Dashboard.app` Get Info on macOS
- **THEN** the `Copyright` row SHALL contain `BlackBelt Technology`
- **AND** SHALL NOT contain `GitHub, Inc.`

#### Scenario: textual pin catches removal of `appCopyright`

- **WHEN** a future change removes or renames `packagerConfig.appCopyright` in `forge.config.ts`
- **THEN** the textual-pin test under `packages/electron/src/__tests__/forge-config-windows-version.test.ts` SHALL fail
- **AND** the failure message SHALL include the regex `/appCopyright\s*:\s*["']Copyright\s+\u00a9\s+\d{4}\s+BlackBelt Technology["']/`

### Requirement: `packages/electron/package.json` declares `author`

`packages/electron/package.json` SHALL declare a non-empty `author` field. `@electron/packager` rejects Windows packaging with `Author is required to package an application for Windows` when this field is missing.

#### Scenario: author field present

- **WHEN** `packages/electron/package.json` is read at package time
- **THEN** the `author` field SHALL be present AND non-empty
- **AND** the Windows leg of `electron-forge package` SHALL NOT throw `Author is required`

### Requirement: `forge.config.ts` Windows-version wiring SHALL be pinned by a textual test

A vitest under `packages/electron/src/__tests__/` SHALL parse `forge.config.ts` as text AND assert (a) the import of `deriveWindowsBuildVersion` from `./src/lib/build-version.js`, (b) the helper call with `pkgVersion` and `process.env.GITHUB_RUN_NUMBER`, (c) the `isWindowsBuildHost = process.platform === "win32"` declaration, (d) the unconditional shorthand `buildVersion,` in `packagerConfig`, (e) the conditional spread `...(isWindowsBuildHost ? { appVersion: buildVersion } : {})`, and (f) an explanatory comment naming `productVersion` plus at least one of `win32.js` / `VERSIONINFO` / `parseVersionString`.

The textual-pin pattern matches the existing `forge-config-dmg-naming.test.ts`; both tests defend against silent regressions when `forge.config.ts` is refactored.

#### Scenario: textual pin catches removal of the Windows override

- **WHEN** a future change removes or renames the conditional `appVersion` spread in `forge.config.ts`
- **THEN** the textual-pin test SHALL fail
- **AND** the failure message SHALL include the regex that did not match, pointing the engineer to the missing override

### Requirement: Windows electron builds embed git + bash via dugite-native

Every electron build leg targeting `platform: win32` that produces a
runnable bundle (not `--source-only`) SHALL fetch a pinned
`desktop/dugite-native` GitHub Release tarball matching the target arch,
verify it against a SHA-256 recorded in
`packages/electron/scripts/_git-version.json`, and extract it to
`packages/electron/resources/git/` before `electron:make` runs. After
extraction the leg SHALL provide `resources/git/usr/bin/bash.exe` as a
byte-identical copy of the tarball's `usr/bin/sh.exe` (unless the
tarball already ships `usr/bin/bash.exe`), keeping `usr/bin/sh.exe` in
place. Builds targeting `darwin` or `linux` SHALL NOT fetch or extract
the tarball.

#### Scenario: Win32 x64 build embeds matching x64 git tarball

- **WHEN** the `_electron-build.yml` matrix leg with
  `platform=win32, arch=x64` runs `bundle-server.mjs`
- **THEN** `packages/electron/resources/git/cmd/git.exe`,
  `packages/electron/resources/git/usr/bin/sh.exe`,
  `packages/electron/resources/git/usr/bin/bash.exe`, and
  `packages/electron/resources/git/THIRD-PARTY-LICENSE.txt` SHALL all
  exist before the `electron:make` step is invoked

#### Scenario: Win32 arm64 build embeds matching arm64 git tarball

- **WHEN** the matrix leg with `platform=win32, arch=arm64` runs
- **THEN** the same four paths SHALL exist, sourced from the
  `dugite-native-v<tag>-windows-arm64.tar.gz` tarball (not the x64 one)

#### Scenario: bash.exe is a copy of sh.exe

- **WHEN** the tarball ships `usr/bin/sh.exe` but no `usr/bin/bash.exe`
- **THEN** after extraction `usr/bin/bash.exe` SHALL exist with the same
  bytes as `usr/bin/sh.exe`
- **AND** `usr/bin/sh.exe` SHALL still exist

#### Scenario: macOS and Linux builds do NOT embed git

- **WHEN** any matrix leg with `platform in {darwin, linux}` runs
- **THEN** `packages/electron/resources/git/` SHALL NOT exist in the
  produced artifact
- **AND** no network fetch for a `dugite-native` tarball SHALL occur on
  that leg

#### Scenario: SHA-256 mismatch fails the build

- **WHEN** the downloaded tarball's SHA-256 does not match the value
  recorded in `_git-version.json` for the target arch
- **THEN** `download-git-windows.mjs` SHALL exit non-zero before
  extraction
- **AND** the leg SHALL fail with a clear "checksum mismatch — refusing
  to extract" error

#### Scenario: GO/NO-GO guard on incomplete embed

- **WHEN** any of `resources/git/cmd/git.exe`,
  `resources/git/usr/bin/sh.exe`, `resources/git/usr/bin/bash.exe`, or
  `resources/git/THIRD-PARTY-LICENSE.txt` is missing on a win32 target
- **THEN** `bundle-server.mjs` SHALL fail the build with a "bundled git
  GO/NO-GO failed" error listing the missing paths

### Requirement: Bundled git ships with verbatim GPL v2 attribution

The Windows electron bundle SHALL include a verbatim copy of the GPL v2
text and the MSYS2/MinGW64 transitive notices used by dugite-native,
plus a pointer to the corresponding-source location, in
`resources/git/THIRD-PARTY-LICENSE.txt`. The Electron About dialog SHALL
expose a link to this file when running on Windows.

#### Scenario: License file is present and non-empty

- **WHEN** any win32 build artifact is unpacked
- **THEN** `resources/git/THIRD-PARTY-LICENSE.txt` SHALL contain the
  string `GNU GENERAL PUBLIC LICENSE` and the URL
  `https://github.com/desktop/dugite-native`

#### Scenario: About dialog links to the license file (Windows)

- **WHEN** the user opens the Electron About dialog on Windows
- **THEN** a row "Bundled Git for Windows v<version>" SHALL be visible
- **AND** clicking it SHALL open `resources/git/THIRD-PARTY-LICENSE.txt`
  in the system default text viewer

### Requirement: CI smoke-tests the NSIS installer on the build runner
The `windows-latest` legs that build Setup.exe SHALL smoke-test it on the same runner, after the build, via a `.github/workflows/_electron-build.yml` step (`if: matrix.platform == 'win32'`). Because the installer is per-user (`/S` needs no admin), the smoke runs unprivileged with no VM and no external QA harness. The step SHALL run install, no-per-machine, branding, and uninstall assertions as **hard gates** (fail the job). It SHALL NOT launch the app: `pi-dashboard.exe` is a GUI-subsystem binary and GitHub-hosted runners have no interactive desktop session, so the Electron main process never reaches the server-spawn step (observed: process stays alive, `~/.pi/dashboard/server.log` never created, stdout/stderr empty). Launch + server-start validation is therefore out of scope for the build-runner smoke; it runs on a VM with a real desktop (`qa/tests/07-electron-bootstrap-v2.ps1` + `windows-nsis-launch.ps1` via the `automate-windows-remote-qa` harness) or by manual install.

#### Scenario: each win32 leg runs install→uninstall hard gates
- **WHEN** a `windows-latest` win32 leg finishes building `PI-Dashboard-Setup-${version}-${arch}.exe`
- **THEN** the workflow SHALL run `qa/tests/windows-nsis-install.ps1`, `windows-nsis-no-permachine.ps1`, `windows-nsis-branding.ps1`, and `windows-nsis-uninstall.ps1` as hard gates against the built artifact
- **AND** a hard-gate failure SHALL fail the job
- **AND** the workflow SHALL NOT attempt to launch the app on the runner (no display; GUI Electron cannot start the server headlessly)

#### Scenario: launch / server-start validated off the build runner
- **WHEN** launch / server-start needs verification (e.g. the nodejs#58515 Node-version regression)
- **THEN** it SHALL be validated on a VM with a desktop session via `qa/tests/07-electron-bootstrap-v2.ps1` / `windows-nsis-launch.ps1`, or by manual install
- **AND** the build-runner smoke SHALL NOT be relied upon for server-start coverage

### Requirement: NSIS install location is bootstrap-agnostic
The NSIS install location SHALL NOT be hardcoded anywhere in the Electron, server, or shared code. The Electron main process SHALL resolve the running install location dynamically, from `process.resourcesPath` and `process.execPath`. This guarantees the `selectLaunchSource()` resolver in `packages/electron/src/lib/launch-source.ts` works identically for the per-user default (`%LOCALAPPDATA%\Programs\PI Dashboard\`) and any user-chosen path like `D:\MyApps\PI Dashboard\`.

#### Scenario: Setup.exe-installed app resolves via existing launch source regardless of install dir
- **WHEN** the user launches `PI Dashboard.exe` from any directory chosen during install (per-user default or user-chosen)
- **THEN** `selectLaunchSource()` SHALL resolve to the same `bundled` source (from `<process.resourcesPath>/server/`) as every other packaged install, when no `attach`, `localLink` or `overlay` source applies first
- **AND** no new source kind SHALL be added to handle Setup.exe installs
- **AND** no module under `packages/electron/src/`, `packages/server/src/`, or `packages/shared/src/` SHALL contain a hardcoded path matching `%LOCALAPPDATA%\Programs\PI Dashboard` outside of documentation strings

### Requirement: NSIS appId is stable across releases
The electron-builder NSIS `appId` value SHALL be pinned to `hu.blackbelt.pi-dashboard` and SHALL NOT change between releases once the first NSIS release has shipped. Changing the appId strands users on the old appId (their uninstaller stays registered under the old GUID and the new installer registers a second, parallel entry).

#### Scenario: appId pinned in config
- **WHEN** the electron-builder NSIS config is read
- **THEN** the `appId` field SHALL equal exactly the literal string `hu.blackbelt.pi-dashboard`
- **AND** subsequent releases SHALL use the same value
- **AND** the value SHALL be documented in `docs/release-process.md` as immutable

### Requirement: Pi-branded installer assets
The NSIS installer SHALL display Pi branding throughout the wizard: a Pi-branded installer icon on the Setup.exe binary, a Pi-branded uninstaller icon on the uninstaller binary, a Pi-branded welcome / finish page bitmap (164×314 BMP), a Pi-branded header bitmap on the Choose-Install-Location and Install-progress pages (150×57 BMP), and the branding text `BlackBelt Technology — PI Dashboard` in the bottom-left of every page. Assets SHALL be derived deterministically at build time from a single Pi master asset (`packages/electron/build/installer-assets/master.png`) by `packages/electron/scripts/build-installer-assets.mjs`.

#### Scenario: Installer icon is Pi-branded
- **WHEN** the user views Setup.exe in File Explorer
- **THEN** the icon SHALL be the Pi mark (derived from `master.png`), NOT the electron-builder default electron-logo icon
- **AND** the icon SHALL include multi-resolution entries (16, 24, 32, 48, 64, 128, 256) so Windows can pick the appropriate size for taskbar / file-list / large-icon view

#### Scenario: MUI2 page bitmaps are Pi-branded
- **WHEN** the installer wizard is open on the Welcome or Finish page
- **THEN** the left-edge side bitmap SHALL render as Pi-branded `welcome-banner.bmp` (164×314, 24-bit BMP)
- **WHEN** the installer wizard is on any other page (Choose Install Location, Install Progress)
- **THEN** the top header bitmap SHALL render as Pi-branded `header-banner.bmp` (150×57, 24-bit BMP)

#### Scenario: Uninstaller icon is Pi-branded
- **WHEN** the user views `Uninstall PI Dashboard.exe` in File Explorer
- **THEN** the icon SHALL be the Pi-branded uninstaller variant (derived from `master.png` with deterministic differentiation, e.g. red tint or grayscale), NOT the electron-builder default

#### Scenario: Branding text on every page
- **WHEN** the installer wizard is open on any page
- **THEN** the bottom-left brand area SHALL display `BlackBelt Technology — PI Dashboard` via the NSIS `BrandingText` macro

#### Scenario: Asset derivation is deterministic
- **WHEN** `node packages/electron/scripts/build-installer-assets.mjs` runs against an unchanged `master.png`
- **THEN** the output ICO + BMP files SHALL be byte-identical across runs (deterministic SHA-256)
- **AND** the script SHALL print per-asset SHA-256 so CI can detect master-asset drift

#### Scenario: Branding asset generation runs in CI
- **WHEN** the CI workflow runs the NSIS build step on a `windows-latest` leg
- **THEN** `node packages/electron/scripts/build-installer-assets.mjs` SHALL run before `electron-builder --win nsis`
- **AND** the produced assets in `packages/electron/build/installer-assets/` SHALL be consumed by electron-builder via the `installerIcon` / `uninstallerIcon` / `installerSidebar` / `installerHeader` config keys

### Requirement: NSIS is a CI-only artifact
The Docker cross-build path SHALL produce ZIP only for Windows. NSIS Setup.exe SHALL be produced exclusively by the CI `windows-latest` legs. Local builds on macOS/Linux hosts SHALL NOT attempt to build NSIS (no Wine dependency in `Dockerfile.build`).

#### Scenario: Docker cross-build skips NSIS
- **WHEN** `packages/electron/scripts/docker-make.sh` runs with Windows target
- **THEN** it SHALL produce `PI-Dashboard-win32-${arch}.zip` only
- **AND** it SHALL NOT invoke `electron-builder --win nsis`
- **AND** the script SHALL log a clear message: "Docker path produces ZIP only; NSIS Setup.exe is CI-only (windows-latest)"

#### Scenario: Local Windows-host build optionally produces NSIS
- **WHEN** `packages/electron/scripts/build-windows-zip.sh` runs on a Windows host (`$OSTYPE` matches `msys`, `cygwin`, or equivalent) with the `--with-nsis` flag
- **THEN** it MAY invoke `electron-builder --win nsis` after the ZIP step
- **AND** without `--with-nsis` (or on non-Windows hosts) it SHALL skip NSIS silently

### Requirement: Update-metadata files generated for every release artifact

The Electron build pipeline SHALL produce update-metadata YAML files alongside every installer/binary artifact, in the format consumed by `electron-updater`. These metadata files SHALL be named `latest.yml` (Windows), `latest-mac.yml` (macOS, listing both arm64 and x64 entries in `files[]`), and `latest-linux.yml` (Linux). Each metadata file SHALL contain `version`, `path`, `sha512`, `releaseDate`, and a `files[]` array describing every artifact.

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

### Requirement: GitHub publish configuration embedded in packaged app

The Electron build SHALL configure `publish: { provider: 'github', owner: 'blackbelt-technology', repo: 'pi-agent-dashboard' }` so that `electron-builder` writes `app-update.yml` into the packaged app's resources. The runtime updater reads this file at startup; build and runtime SHALL therefore agree on the release stream by construction.

#### Scenario: app-update.yml present in packaged resources

- **WHEN** any production Electron build completes
- **THEN** the packaged app's resources directory SHALL contain `app-update.yml`
- **AND** the file SHALL declare `provider: github`, `owner: blackbelt-technology`, `repo: pi-agent-dashboard`

#### Scenario: app-update.yml ships as a packaged resource

- **WHEN** the mac/linux build runs electron-builder in `--prepackaged` mode (which skips the packaging phase that would otherwise emit `app-update.yml`)
- **THEN** `app-update.yml` SHALL still be present in the packaged app's resources directory, shipped via Forge `extraResource` (`packages/electron/resources/app-update.yml`)
- **AND** its `provider`/`owner`/`repo` SHALL match the build-time `publish` configuration

### Requirement: macOS build is Developer-ID-signed and notarised

Every macOS DMG produced by the publish pipeline for a production release SHALL be code-signed with a Developer ID Application certificate AND notarised by Apple's notarisation service before being uploaded to a GitHub Release. Squirrel.Mac (the macOS arm of `electron-updater`) refuses to apply unsigned updates; this requirement is the gate.

#### Scenario: DMG stapled with notarisation ticket

- **WHEN** a macOS DMG is produced for a production tag
- **THEN** `xcrun stapler validate <path>.dmg` SHALL exit zero
- **AND** the inner `.app` SHALL pass `codesign --verify --deep --strict`

#### Scenario: Missing signing secrets fails the build

- **GIVEN** any of `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_IDENTITY` is missing in CI, or neither complete notary credential set (`APPLE_API_KEY_P8`/`APPLE_API_KEY_ID`/`APPLE_API_ISSUER`, or `APPLE_ID`/`APPLE_APP_SPECIFIC_PASSWORD`/`APPLE_TEAM_ID`) is present
- **WHEN** the macOS build step runs on a production tag (matching `^v\d+\.\d+\.\d+$`)
- **THEN** the build step SHALL exit non-zero and fail the workflow

#### Scenario: Local dev builds may skip signing

- **WHEN** a developer runs the macOS build locally without signing secrets in their environment
- **THEN** the build SHALL still succeed
- **AND** the resulting DMG SHALL be marked with `identity: null` (ad-hoc / unsigned) and clearly logged as not-update-eligible

### Requirement: Update-metadata uploaded with installers in the same release

Every upload to the GitHub Release SHALL include the matching `latest*.yml` metadata file alongside the corresponding installer. Upload of installer-without-metadata or metadata-without-installer SHALL be considered a failed release.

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

### Requirement: Build-config parity lint

A repo-lint test SHALL assert that the Forge config (`packages/electron/forge.config.ts`) and the electron-builder config declare the same `appId`, `productName`/executable name, icon paths, and version source. Drift between the two configs caused historical packaging bugs (e.g. `pi-dashboard` vs `pi-dashboard-electron` mismatches); auto-update is sensitive to the same drift because the packaged app's `app-update.yml` is written by electron-builder while other artifacts may originate from Forge.

#### Scenario: Lint passes when configs agree

- **WHEN** both configs declare the same `appId` (`com.blackbelt-technology.pi-dashboard`), `productName` (`PI Dashboard`), executable name (`pi-dashboard`), and icon paths
- **THEN** the parity test SHALL pass

#### Scenario: Lint fails on appId or productName drift

- **GIVEN** Forge declares `appId: 'foo'` and electron-builder declares `appId: 'bar'`
- **WHEN** the parity test runs
- **THEN** the test SHALL fail with a message naming the drift fields

### Requirement: Bundle freshness invalidation

`build-installer.sh` SHALL re-invoke `bundle-server.mjs` whenever ANY of the following sources is newer than `resources/server/.bundle-stamp`, OR the stamp file does not exist:

- `packages/<ws>/src/` (recursive mtime) and `packages/<ws>/package.json` for every `<ws>` in `BUNDLED_WORKSPACE_PKGS`
- `packages/<id>/src/` (recursive mtime) and `packages/<id>/package.json` for every `<id>` in `packages/server/package.json#piDashboard.bundledPlugins`
- `packages/server/package.json`
- `packages/dist/index.html` (Vite client output; `packages/client/vite.config.ts` `outDir: ../dist`)
- `packages/electron/scripts/bundle-server.mjs`

The watched workspace packages and plugins SHALL be derived from `BUNDLED_WORKSPACE_PKGS` in `bundle-server.mjs` and `piDashboard.bundledPlugins` at build time, not hardcoded in `build-installer.sh`.

`bundle-server.mjs` SHALL write `<resources/server>/.bundle-stamp` ONLY on successful exit (post-verify passed).

#### Scenario: First build, no stamp file

- **WHEN** `build-installer.sh` runs AND `resources/server/.bundle-stamp` does not exist
- **THEN** the script SHALL run `bundle-server.mjs`

#### Scenario: Server source modified after last bundle

- **WHEN** `packages/server/src/server.ts` has an mtime newer than `resources/server/.bundle-stamp`
- **THEN** `build-installer.sh` SHALL re-invoke `bundle-server.mjs`
- **AND** SHALL NOT skip with "Bundled server already present"

#### Scenario: Shared protocol package modified after last bundle

- **WHEN** any file under `packages/shared/src/` has an mtime newer than `resources/server/.bundle-stamp`
- **THEN** `build-installer.sh` SHALL re-invoke `bundle-server.mjs`

#### Scenario: Bundled plugin dependency changed after last bundle

- **WHEN** `packages/gmail-plugin/package.json` has an mtime newer than `resources/server/.bundle-stamp`
- **THEN** `build-installer.sh` SHALL re-invoke `bundle-server.mjs`

#### Scenario: Client rebuilt after last bundle

- **WHEN** `packages/dist/index.html` mtime > `.bundle-stamp` mtime
- **THEN** `build-installer.sh` SHALL re-invoke `bundle-server.mjs`

#### Scenario: Cache is fresh

- **WHEN** the stamp file exists AND every watched source has mtime <= stamp mtime
- **THEN** the script SHALL skip the bundler invocation

### Requirement: Client materialization post-condition

`bundle-server.mjs` SHALL fail loudly (non-zero exit, error message identifying the failed step) when ANY of:

- `clientSrc` (built client directory) cannot be located.
- `<SERVER_BUNDLE>/node_modules/@blackbelt-technology/pi-dashboard-web/dist/index.html` does not exist after the materialization step completes.

The script SHALL NOT print a warning and continue under these conditions.

#### Scenario: No built client

- **WHEN** `bundle-server.mjs` runs AND neither `dist/client/` nor `packages/client/dist/` nor `packages/dist/client/` contains `index.html`
- **THEN** the script SHALL exit non-zero
- **AND** the error message SHALL instruct running `npm run build` first

#### Scenario: Materialization step did not place pi-dashboard-web

- **WHEN** the bundler completes its materialization step AND `<SERVER_BUNDLE>/node_modules/@blackbelt-technology/pi-dashboard-web/dist/index.html` does not exist
- **THEN** the script SHALL exit non-zero
- **AND** SHALL NOT write the stamp file

#### Scenario: Successful bundle

- **WHEN** every step of `bundle-server.mjs` succeeds AND the post-verify check passes
- **THEN** the script SHALL write `<SERVER_BUNDLE>/.bundle-stamp` with content `<git-sha>-<unix-ts>` (or equivalent identifier)
- **AND** SHALL exit zero

### Requirement: Repo-lint covering committed bundles

A vitest under `packages/shared/src/__tests__/` SHALL assert that for every `resources/server/` directory present in the workspace, `node_modules/@blackbelt-technology/pi-dashboard-web/dist/index.html` resolves (file or symlink).

#### Scenario: Committed bundle missing materialization

- **WHEN** the lint test runs AND a `resources/server/` directory exists without the expected `pi-dashboard-web/dist/index.html`
- **THEN** the test SHALL fail with a message naming the offending directory

### Requirement: Update stream is gated on the minimum supported OS
When a release raises the minimum supported OS above that of an already-shipped build,
the update stream SHALL prevent the already-shipped client from installing an artifact
its OS cannot launch. A release-notes statement is NOT sufficient: `electron-updater`
otherwise offers the new artifact to every client, and on macOS the install fails at
launch, leaving the user in a repeating failed-update cycle (the `electron-auto-update`
recurring check does not stop on failure).

`electron-updater` implements this gate as `checkIfUpdateSupported(updateInfo)`, which
reads `updateInfo.minimumSystemVersion` from the update metadata and compares it against
`os.release()` using the strict `semver.lt` parser. A comparison that throws is caught,
logged as a warning, and **falls through to "update supported"** — so a malformed value
disables the gate silently rather than failing loudly.

#### Scenario: Update metadata declares a minimum system version
- **WHEN** the macOS update metadata (`latest-mac.yml`) is produced for a release that raises the OS floor
- **THEN** the emitted `latest-mac.yml` SHALL carry a `minimumSystemVersion` field
- **AND** the requirement SHALL be verified against the **emitted metadata file**, NOT against a build-config key, because `mac.minimumSystemVersion` in `electron-builder.yml` does NOT propagate to update metadata: `app-builder-lib`'s update-info builder never writes the field, and its only consumer (`macPackager`) is skipped entirely under the `--prepackaged` invocation this pipeline uses
- **AND** the field SHALL survive the arm64 + x64 `latest-mac.yml` merge step, which MUST preserve fields it does not itself compose
- **AND** preservation alone is NOT sufficient: the merge seeds root keys from whichever file its glob yields first, so a leg-asymmetric injection would make the shipped gate depend on glob order rather than on intent. The merge SHALL therefore require every darwin leg to agree on `minimumSystemVersion` and SHALL FAIL when they disagree — including the case where one leg carries the field and the other does not, in either glob order. Silently inheriting the first leg's value is a defect

#### Scenario: The minimum-system-version value is a full Darwin semver triple
- **WHEN** the `minimumSystemVersion` value is chosen for a macOS 13 floor
- **THEN** it SHALL be `22.0.0` — the **Darwin kernel** version corresponding to macOS 13, expressed as a complete three-component semver
- **AND** the marketing form (`"13.0"`) SHALL be treated as a defect: it is not valid strict semver, so `semver.lt` throws before any comparison happens — and it is on the wrong scale regardless, since `os.release()` returns the Darwin version
- **AND** the bare Darwin major (`"22"`) SHALL equally be treated as a defect, for the same parse reason
- **AND** because both defective spellings throw, are caught, and fall through to "update supported" while emitting only a log warning, the value SHALL be verified behaviourally (a below-floor OS release string is actually rejected) rather than by inspection

#### Scenario: The gate is scoped to macOS only
- **WHEN** the `minimumSystemVersion` field is injected into update metadata
- **THEN** it SHALL be written ONLY to the macOS metadata (`latest-mac.yml`)
- **AND** `latest-linux.yml` and `latest.yml` SHALL NOT carry the field, because `checkIfUpdateSupported` applies no platform guard and would compare a Linux kernel version or a Windows version against the Darwin value
- **AND** this constraint is a fail-**closed** hazard (every client on those platforms would be denied updates), in contrast to the fail-open hazards of a malformed value, and SHALL therefore be asserted explicitly rather than assumed from the injection step's intent

#### Scenario: A client below the floor is not offered the update
- **WHEN** a shipped client running on macOS 12 or older (Darwin 21.x or below) performs its recurring update check
- **THEN** `checkIfUpdateSupported` SHALL return false and the update SHALL NOT be downloaded or installed
- **AND** a client on macOS 13 or newer (Darwin 22.x+) SHALL still be offered the update
- **AND** the below-floor client SHALL remain on its currently-installed version rather than entering a repeating failed-install cycle

#### Scenario: The gate is only effective if the shipped client supports it
- **WHEN** the floor-raising release is prepared
- **THEN** the `electron-updater` version bundled in the **already-shipped** build SHALL be confirmed to implement `checkIfUpdateSupported`
- **AND** this SHALL be established BEFORE the value is wired, since it determines whether the gate reaches any client at all
- **AND** if it does not, the limitation SHALL be recorded explicitly, since no change to the new release can retroactively add the gate to clients already in the field

### Requirement: First-party runtime plugins are bundled into resources/plugins/

The bundled dashboard server SHALL include every non-fixture runtime plugin in `packages/*`
(each package whose `package.json` carries a `pi-dashboard-plugin` manifest with
`fixture !== true`) so a fresh Electron install exposes every plugin surface with no user-side
install step. (`BUNDLED_PLUGINS` in scenario names below refers to this list.) A plugin that is also a bundle workspace package (e.g. `mcp-client-plugin`) SHALL
still be included, because the loader discovers plugins from `resources/plugins/`, not
`node_modules`. The set is declared by `packages/server/package.json#piDashboard.bundledPlugins`,
and each entry SHALL be copied into `resources/plugins/<plugin-dir>/`. The list SHALL contain no
stale entry (an entry with no matching runtime plugin on disk).

#### Scenario: Every runtime plugin dir is listed in BUNDLED_PLUGINS

- **WHEN** a non-fixture runtime plugin exists in `packages/*` (has a `pi-dashboard-plugin`
  manifest, `fixture !== true`)
- **THEN** its directory name SHALL appear in `piDashboard.bundledPlugins`
- **AND** `bundle-server.mjs` SHALL copy it into `resources/plugins/<plugin-dir>/`

#### Scenario: grammar-plugin ships in the installer

- **WHEN** the Electron app is packaged
- **THEN** `resources/plugins/grammar-plugin/` SHALL be present
- **AND** a fresh install SHALL show the Settings ▸ Plugins ▸ "Grammar & Spelling" surface

#### Scenario: No stale BUNDLED_PLUGINS entry

- **WHEN** a plugin dir is removed from `packages/*`
- **THEN** its name SHALL NOT remain in `piDashboard.bundledPlugins` (the completeness invariant
  rejects entries with no matching runtime plugin on disk)

### Requirement: Bundled dashboard server ships the pi runtime
The packaged Electron app SHALL ship the following as an extraResource, so the server runs on a clean OS with no user-side `npm install`:
- the dashboard server source;
- the production-dependency tree of every workspace it imports;
- pi (`@earendil-works/pi-coding-agent`), `@fission-ai/openspec` and `tsx`.

`packages/electron/scripts/bundle-server.mjs` SHALL implement the bundling in Node, so it runs on every host. pi, openspec and tsx SHALL arrive in the bundled tree as regular production dependencies of the server workspace. They SHALL NOT be installed at runtime into `~/.pi-dashboard/`, and SHALL NOT come from an offline cache.

#### Scenario: Server bundled via Node-native build script
- **WHEN** `node packages/electron/scripts/bundle-server.mjs` runs
- **THEN** it SHALL copy to `resources/server/`:
  - the source of every `BUNDLED_WORKSPACE_PKGS` package (at least `packages/server/`, `packages/shared/`, `packages/extension/` and `packages/dashboard-plugin-runtime/`) as the `npm install` workspace input;
  - the built web client;
  - a synthetic workspace `package.json`.

#### Scenario: Workspace source ships once, under node_modules
- **WHEN** `bundle-server.mjs` completes WITHOUT `--source-only`, or `docker-make.sh` completes
- **THEN** each bundled workspace package's source SHALL exist under `resources/server/node_modules/@blackbelt-technology/<pkg>/`
- **AND** `resources/server/packages/` SHALL contain no directory other than `dist`
- **AND** `resources/server/package.json` SHALL carry `"workspaces": []` — the field stays as the bundled-root marker `findMonorepoRoot` stops at, so a packaged app inside a checkout does not adopt that checkout as its plugin workspace

#### Scenario: Release-lock audit precedes workspace deletion
- **WHEN** `bundle-server.mjs --release-lock=<X>` runs
- **THEN** `auditInstalledTree` SHALL run while `packages/<dir>` still exists, and SHALL pass
- **AND** the `packages/<dir>` deletion SHALL happen only after the audit and the materialization

#### Scenario: Source-only mode for cross-platform builds
- **WHEN** `node packages/electron/scripts/bundle-server.mjs --source-only` runs
- **THEN** it SHALL run every copy step that precedes `npm install`, and SHALL skip `npm install` (native modules must be built on the target platform) along with every step that depends on its output

#### Scenario: Bundled tree ships the pi runtime
- **WHEN** the Electron app is packaged AND `bundle-server.mjs` runs WITHOUT `--source-only`
- **THEN** `resources/server/node_modules/` SHALL contain `fastify`, `ws`, `node-pty`, and the other deps the bundled `cli.ts` imports
- **AND** `resources/server/node_modules/` SHALL contain `@earendil-works/pi-coding-agent`, `@fission-ai/openspec` and `tsx`
- **AND** `resources/server/node_modules/` SHALL NOT contain the legacy `@mariozechner/pi-coding-agent` fork

#### Scenario: Synthetic package.json declares no dependencies directly
- **WHEN** `bundle-server.mjs` writes `resources/server/package.json`
- **THEN** the file SHALL list the bundled workspaces as the input of the bundle's install step
- **AND** it SHALL NOT hand-declare any dependency (pi, openspec, tsx or other)
- **AND** pi, openspec and tsx SHALL be pulled in only through the server workspace's own `dependencies`

#### Scenario: Synthetic root carries the bundled-plugin dependency union
- **WHEN** `bundle-server.mjs` writes `resources/server/package.json`
- **THEN** its `dependencies` block SHALL equal the third-party runtime dependencies collected from the bundled plugins' `dependencies`, and nothing else

#### Scenario: Bundle script runs on Windows without bash
- **WHEN** the electron matrix's `windows-latest` variant invokes the server-bundling step
- **THEN** the step SHALL execute via `node` (not `bash`) and SHALL NOT depend on `cp`, `find`, `chmod`, `du`, `rm -rf`, or `xattr` external binaries

### Requirement: AppImage boots within budget on the glibc-floor image

CI SHALL verify that the x64 AppImage, run extracted on the documented glibc floor image (Ubuntu 22.04), reaches a healthy `/api/health` within a documented time budget (90 s unless a measured floor is documented in the workflow comment). On success and on failure, the step SHALL print a per-phase boot timing table (on success before the step exits) measured by the step's own health-poll loop as the elapsed time at which each marker first appears in the Electron process log or the de-noised server log (the logs carry no per-line timestamps): Electron process start, server spawn header (including the selected TypeScript loader), first and last plugin-loader line, server listening, and first healthy response.

#### Scenario: Healthy boot within budget

- **WHEN** the CI Electron build runs the Ubuntu 22.04 AppImage smoke step
- **THEN** `/api/health` SHALL respond healthy within the documented budget
- **AND** the step log SHALL contain the per-phase boot timing table naming the loader that booted

#### Scenario: Slow boot is attributable

- **WHEN** the AppImage does not reach `/api/health` within the budget
- **THEN** the step SHALL fail
- **AND** its log SHALL contain the timing rows reached so far and the de-noised server log

### Requirement: Bundled plugins' third-party runtime dependencies are installed into the bundle

The bundled dashboard server SHALL install every third-party (non-`@blackbelt-technology/*`)
package listed in the `dependencies` of each bundled plugin (`piDashboard.bundledPlugins`,
fixtures excluded) into the bundle's shared `node_modules`, so a bundled plugin's imports
resolve without relying on another package happening to depend on the same module. Packages
listed only in `devDependencies`, `peerDependencies` or `optionalDependencies` SHALL NOT be
added. Client-only dependencies SHALL NOT be skipped by this rule (install-all default).

#### Scenario: Plugin-only dependency is installed

- **WHEN** a bundled plugin declares a third-party dependency (e.g. `gmail-plugin` →
  `oauth4webapi`) that no bundle workspace package declares
- **AND** the Electron server bundle is built
- **THEN** that dependency SHALL be present in the bundle's shared `node_modules`
- **AND** it SHALL be resolvable from `resources/plugins/<id>/`

#### Scenario: Dev-only and peer dependencies are not added

- **WHEN** a bundled plugin lists a package only in `devDependencies`, `peerDependencies` or
  `optionalDependencies`
- **THEN** the build SHALL NOT add it to the bundle because of that plugin

### Requirement: Conflicting plugin dependency declarations fail the build

The bundle build SHALL fail, naming the package and every declaring package with its specifier,
when a third-party dependency declared by a bundled plugin is declared with a different
specifier string by another bundled plugin or by a bundle workspace package. The build SHALL
also fail when a bundled plugin declares a third-party dependency with a specifier containing
`:` or `/` (e.g. `workspace:`, `file:`, `link:`, `portal:`, git or URL specifiers, `npm:`
aliases, `user/repo` shorthand). The build SHALL NOT silently pick one version.

#### Scenario: Two plugins disagree on a range

- **WHEN** plugin A declares `yaml@^2.9.0` and plugin B declares `yaml@^1.10.0`
- **THEN** the bundle build SHALL exit non-zero
- **AND** the error SHALL name `yaml`, plugin A with `^2.9.0`, and plugin B with `^1.10.0`

#### Scenario: Plugin disagrees with a bundle workspace

- **WHEN** a bundled plugin declares `jose@^5.0.0` and the server workspace declares `jose@^6.0.0`
- **THEN** the bundle build SHALL exit non-zero naming `jose`, the plugin and the server workspace

#### Scenario: Identical specifiers merge

- **WHEN** several plugins and the server workspace declare `@fastify/rate-limit@^11.2.0`
- **THEN** the build SHALL install it once and SHALL NOT fail

#### Scenario: Non-registry specifier rejected

- **WHEN** a bundled plugin declares a third-party dependency as `file:../vendor/x`
- **THEN** the bundle build SHALL exit non-zero naming the plugin and the dependency

### Requirement: Built-bundle gate asserts every bundled plugin dependency resolves

After the server bundle is built, the bundle-completeness gate SHALL verify, for every plugin
directory under `resources/plugins/`, that each package in its `dependencies` (first-party and
third-party) is installed in a `node_modules` directory on the path from that plugin directory up
to, and no higher than, the bundle root. The gate SHALL exit non-zero listing every unresolved
`<plugin> → <dependency>` pair. The gate checks declared dependencies, not import sites. A
plugin directory without a `package.json` SHALL be skipped by this check (the presence check owns
it). On success the gate SHALL print the installed version of every resolved third-party plugin
dependency. The gate SHALL run on every CI electron build leg and SHALL be invoked by the local
installer build after the server bundle is (re)built.

#### Scenario: Missing dependency fails the gate

- **WHEN** `resources/plugins/gmail-plugin/package.json` declares `oauth4webapi`
- **AND** no `node_modules/oauth4webapi/` exists between that plugin directory and the bundle root
- **THEN** the gate SHALL exit non-zero and report `gmail-plugin → oauth4webapi`

#### Scenario: Dependency outside the bundle root does not count

- **WHEN** a dependency is reachable only from a `node_modules` above the bundle root
- **THEN** the gate SHALL report it as unresolved

#### Scenario: Complete bundle passes

- **WHEN** every declared dependency of every bundled plugin resolves inside the bundle
- **THEN** the gate SHALL exit zero
- **AND** its output SHALL list each third-party plugin dependency with its installed version

### Requirement: Built-bundle load gate asserts every bundled plugin loads

The built-bundle plugin-load gate SHALL boot the bundled server with every bundled plugin
enabled (config keyed by manifest id) and SHALL pass only when the server log contains
`Loaded plugin "<id>"` for every bundled plugin manifest id whose manifest declares a `server`
entry (e.g. `gmail`, not the directory name `gmail-plugin`) and contains no
`Failed to load plugin` and no `Skipping plugin` line. The gate exercises eager imports of each
server entry; lazily imported modules are covered only by the resolvability gate. A `Loaded`,
`Failed to load` or `Skipping` line SHALL count as that id's verdict; the gate SHALL stop waiting
once every expected id has a verdict, or when no new verdict has appeared for the verdict idle
timeout. On failure
it SHALL list each plugin id that did not load and print the server log tail.

#### Scenario: A plugin fails to import a dependency

- **WHEN** the bundled server logs `Failed to load plugin "gmail": Cannot find module 'oauth4webapi'`
- **THEN** the gate SHALL exit non-zero and name `gmail`

#### Scenario: A plugin is skipped

- **WHEN** the bundled server logs `Skipping plugin "<id>" — missing/disabled dep: …`
- **THEN** the gate SHALL treat that as the id's verdict without waiting for the deadline
- **AND** SHALL exit non-zero naming the id

#### Scenario: A plugin silently never loads

- **WHEN** a bundled plugin id has no verdict line and no new verdict appears for the idle timeout
- **THEN** the gate SHALL exit non-zero and name that id

#### Scenario: Many sequential activations do not exhaust the budget

- **WHEN** 20 plugins each take a few seconds to activate, totalling more than one idle timeout
- **AND** each activation produces a verdict line within the idle timeout of the previous one
- **THEN** the gate SHALL keep waiting and SHALL pass when all are loaded

#### Scenario: Server-less plugin is not expected to log

- **WHEN** a bundled plugin's manifest declares no `server` entry
- **THEN** the gate SHALL NOT require a `Loaded plugin` line for it

#### Scenario: Default-disabled plugin is still exercised

- **WHEN** a bundled plugin's manifest sets `defaultEnabled: false` (e.g. `browser`)
- **THEN** the gate SHALL enable it for the boot and require `Loaded plugin "<id>"`

### Requirement: Supported macOS versions
The Electron app SHALL support macOS 13 (Ventura) and newer.

macOS 12 (Monterey) and older are NOT supported. Electron 44 dropped macOS 12, and its
prebuilt declares `LC_BUILD_VERSION.minos 13.0`, so no build on a supported Electron line
can launch there.

#### Scenario: Electron version
- **WHEN** the app is built
- **THEN** it SHALL use an Electron version on a currently-supported release line (one of the latest three stable majors at the time the pin is set)
- **AND** the version SHALL NOT be from a line that has reached end-of-life and no longer receives security backports
- **AND** the pinned major SHALL be greater than or equal to `44`, so a later change cannot silently regress the runtime to an unsupported line

### Requirement: Packaged preloads keep the filenames the main process loads
Every preload bundle the main process attaches to a window SHALL be emitted under the exact filename the main process resolves, independent of the packaging toolchain's default output naming. A preload that is missing at its resolved path is skipped by Electron with only a console error, so the window would load without its bridge API instead of failing.

#### Scenario: Production build emits the expected preload files
- **WHEN** the Electron app is built for packaging
- **THEN** the build output SHALL contain `preload-main.js` and `preload.js`
- **AND** the build SHALL fail if either file is absent

#### Scenario: Main window exposes its bridge in the packaged app
- **WHEN** the packaged app opens its main window on a running dashboard
- **THEN** `window.piDashboard` SHALL be defined in that window

### Requirement: Packaged extra resources contain no symlink that leaves the bundle
Every symbolic link inside a resource copied into the packaged app (the bundled server, the bundled Node.js runtime, the Windows git bundle, and any resource added later) SHALL resolve to a target inside the packaged app. A link that is relative in the source resource SHALL remain relative after packaging, including a link from one copied resource into another. A link pointing at the build host's filesystem dangles on every user's machine and makes macOS code signing reject the bundle.

#### Scenario: No absolute or dangling links in the packaged app
- **WHEN** the app is packaged on any platform
- **THEN** no symbolic link under the packaged app's resources directory SHALL have an absolute target
- **AND** no symbolic link under it SHALL dangle
- **AND** every symbolic link under it SHALL resolve to a path inside the packaged app

#### Scenario: Relative bin links keep working
- **WHEN** the packaged app's bundled server is inspected
- **THEN** `server/node_modules/.bin/<name>` SHALL be a relative link that resolves to the package's bin file inside the bundle
- **AND** `node/bin/npm` SHALL resolve to the bundled npm CLI

#### Scenario: macOS strict signature verification accepts the bundle
- **WHEN** the packaged macOS app is signed (ad-hoc or Developer ID)
- **THEN** `codesign --verify --deep --strict` SHALL succeed

#### Scenario: Resources added later are covered without edits
- **WHEN** a new directory is added to the packaged extra resources
- **THEN** the same guarantee SHALL apply to it without a per-resource configuration change

### Requirement: Release bundles install the published runtime lock
When the Electron app is built with a release-lock version X (release and nightly builds), the bundled server's third-party dependency tree SHALL be installed from the `runtime-lock.json` published inside `@blackbelt-technology/pi-dashboard-server@X`, every fetched tarball SHALL be verified against the lock's `integrity`, and no first-party `@blackbelt-technology/*` package SHALL be taken from the registry: first-party packages SHALL come from the bundled workspace sources at X. Builds invoked without a release-lock version SHALL keep resolving third-party dependencies from the registry at build time.

#### Scenario: Release installer pins third-party versions to the lock
- **WHEN** the bundle step runs with release-lock version X
- **THEN** every third-party package installed in the bundled server SHALL be at a version X's `runtime-lock.json` lists for that package
- **AND** every third-party lock entry that applies to the build target and is reachable from the bundle's root SHALL be installed
- **AND** each installed third-party tarball SHALL have been verified against the lock's `integrity` value

#### Scenario: First-party packages never come from the registry
- **WHEN** the bundle step runs with release-lock version X
- **THEN** every `@blackbelt-technology/*` package in the bundled server SHALL originate from a bundled workspace source or the locally built web client, and none SHALL be fetched from the registry
- **AND** a lock entry for a first-party package the bundle does not map SHALL fail the bundle step naming that package

#### Scenario: Lock entry without integrity is rejected
- **WHEN** a separately fetched third-party entry in the release lock (not one `inBundle`, which ships inside its parent package's tarball) carries no `integrity` value
- **THEN** the bundle step SHALL exit non-zero naming the entry instead of installing it unverified

#### Scenario: Missing release lock fails the build
- **WHEN** the bundle step runs with release-lock version X and `server@X` cannot be fetched from the configured registry, or its tarball contains no `runtime-lock.json`
- **THEN** the bundle step SHALL exit non-zero with an error naming X and the missing artifact
- **AND** it SHALL NOT fall back to resolving dependencies from ranges

#### Scenario: Lock for another version is rejected
- **WHEN** the release lock's root version, or the bundled server workspace's version, differs from the release-lock version X
- **THEN** the bundle step SHALL exit non-zero naming the versions involved

#### Scenario: Misused release-lock input fails instead of floating
- **WHEN** the bundle step is given an empty release-lock version, or a release-lock version together with source-only mode
- **THEN** it SHALL exit non-zero before installing anything

#### Scenario: Builds without a release-lock version keep the floating install
- **WHEN** the bundle step runs without a release-lock version (PR, develop and on-demand electron builds)
- **THEN** it SHALL install third-party dependencies from the registry ranges as before, without fetching any release lock

#### Scenario: Release builds prove they used the lock
- **WHEN** a build with release-lock enabled for version X completes its bundle step
- **THEN** the bundled `runtime-manifest.json` SHALL record `installMode: "release-lock"` and `lockVersion: X`
- **AND** the build SHALL fail if either value is missing or different, regardless of what the release-lock version resolved to

#### Scenario: Lock defects stop the release before the server is published
- **WHEN** the release workflow generates X's runtime lock and the lock contains an unmapped first-party entry, a third-party entry without `integrity` (other than one bundled inside its parent package) or with a non-`https` source (loopback `http`, used by the nightly's Verdaccio, is accepted), or a plugin-union mismatch with the bundled workspaces
- **THEN** the workflow SHALL fail before publishing `@blackbelt-technology/pi-dashboard-server@X`

### Requirement: Win32 builds prove pi resolves the bundled bash

Every win32 electron build leg that produces a runnable bundle SHALL,
before `electron:make`, run the bundled server's pi-coding-agent shell
resolution in a spawn env built by the bundle's own PATH helpers (no
host Git under `%ProgramFiles%` / `%ProgramFiles(x86)%`, which are
masked; a host Git may remain later on the inherited PATH) and fail the
leg unless pi resolves the bundle's
`usr\bin\bash.exe` running in bash mode. The check SHALL also prove
that pi and the dashboard's shell resolution agree when the shell is
found through pi's `git.exe`-on-PATH step (`git var GIT_SHELL_PATH`),
in a separate run that uses the runner's host Git without the
bundled-git helper.

#### Scenario: Bundled bash resolves in bash mode

- **WHEN** the check runs on a win32 leg with the env produced by the
  shipped system-PATH and bundled-git helpers (bundled git source,
  `windowsBashSource: "bundled"`) AND `%ProgramFiles%` /
  `%ProgramFiles(x86)%` pointing at a directory without Git
- **THEN** pi SHALL resolve the bundle's `usr\bin\bash.exe`
- **AND** on a leg whose target arch matches the runner, a command run
  through it SHALL report a non-empty `$BASH_VERSION` with the `posix`
  option `off`

#### Scenario: Host mode resolves the host shell

- **WHEN** the check runs with the same env but `windowsBashSource:
  "host"` AND a stand-in host directory holding a `bash.exe` is on the
  inherited PATH
- **THEN** pi SHALL resolve the stand-in's `bash.exe`, not the bundle's

#### Scenario: Dashboard readout agrees with pi

- **WHEN** the check runs in each run (bundled, host, git-on-path)
- **THEN** the dashboard's shell resolution (as shipped in the bundle)
  SHALL return the same path pi resolved

#### Scenario: Cross-arch leg checks resolution only

- **WHEN** the target arch differs from the runner arch (win32-arm64
  built on an x64 runner)
- **THEN** the check SHALL still assert that pi resolves the bundle's
  `usr\bin\bash.exe`
- **AND** it SHALL skip executing the shell and log that execution was
  skipped for the cross-arch leg

#### Scenario: Check is Node-native

- **WHEN** the workflow step for the check is defined
- **THEN** it SHALL NOT use `shell: bash`

#### Scenario: Bundle without bash.exe fails the leg

- **WHEN** the bundle lacks `usr\bin\bash.exe` on a win32 leg
- **THEN** the check SHALL exit non-zero naming the shell pi resolved
  instead (or pi's "No bash shell found" error)

#### Scenario: WSL launcher on the runner does not mask the bundle

- **WHEN** the runner has `<SystemRoot>\System32\bash.exe` (bundled
  run)
- **THEN** the check SHALL pass only if pi resolves the bundled
  `bash.exe`, and SHALL fail if pi resolves the WSL launcher

#### Scenario: Non-Windows legs skip the check

- **WHEN** a `darwin` or `linux` leg runs
- **THEN** the check SHALL not run (or SHALL exit 0 without probing)

#### Scenario: Git Bash found through git on PATH agrees with pi

- **WHEN** the check runs with `%ProgramFiles%` / `%ProgramFiles(x86)%`
  pointing at a directory without Git, no bundled-git helper applied,
  and PATH = the runner's Git for Windows `cmd` directory, then a
  stand-in `bash.exe` directory, then the inherited PATH without host
  Git / `sh.exe` / `bash.exe` entries (`<SystemRoot>\System32` kept),
  then that Git's `usr\bin`
- **THEN** pi SHALL resolve that Git's `bin\bash.exe`, not the
  stand-in and not `<SystemRoot>\System32\bash.exe`
- **AND** the dashboard's shell resolution (as shipped in the bundle)
  SHALL return the same path

#### Scenario: Runner without a usable host Git fails the leg

- **WHEN** the runner has no Git for Windows `cmd\git.exe` on PATH, its
  `git var GIT_SHELL_PATH` exits non-zero or prints a path not ending in
  `\usr\bin\sh.exe`, or the reported Git root's `cmd\git.exe` is not the probed
  `git.exe`, or the root has no `bin\bash.exe`
- **THEN** the check SHALL exit non-zero with a message naming the probe
  result, and SHALL NOT pass by skipping the git-on-PATH run

### Requirement: Bundled server tree is pruned by one shared helper

`scripts/lib/prune-bundle.mjs` SHALL prune the bundled server tree last, in every builder
(`bundle-server.mjs` full mode, before the keyring gate; `docker-make.sh`). Third-party packages
SHALL lose `*.md`, `*.map`, `CHANGELOG*`, `LICENSE*` and `*.d.{ts,mts,cts}` files and
`__tests__`/`test`/`tests` directories. `@blackbelt-technology/*` and `resources/plugins/*` SHALL lose only
`AGENTS.md`/`*.AGENTS.md` outside `.pi/` and `__tests__` directories.

#### Scenario: Declaration variants are pruned
- **WHEN** a third-party dependency ships `index.d.mts` and `index.d.cts` next to `index.js`
- **THEN** the bundle SHALL keep `index.js` and SHALL contain neither declaration file

#### Scenario: Third-party licence notice survives
- **WHEN** `@napi-rs/keyring-linux-*` ships `LICENSE.third-party.md`
- **THEN** the file SHALL be present in the bundle after the prune

#### Scenario: Package named like a pruned directory
- **WHEN** a dependency is installed at `node_modules/test` or `node_modules/a/node_modules/tests`, each containing a `package.json`
- **THEN** the prune SHALL NOT remove that package directory

#### Scenario: Bridge extension skills and licences survive
- **WHEN** the bundle contains `node_modules/@blackbelt-technology/pi-dashboard-extension/.pi/skills/browser/{SKILL.md,LICENSE,UPSTREAM.md}`
- **THEN** all three files SHALL be present after the prune
- **AND** the bundled extension's `commands/*.md` and `agents/*.md` files SHALL be present

#### Scenario: First-party DOX sidecars are pruned
- **WHEN** a materialized workspace copy contains `src/AGENTS.md` and `src/cli.ts.AGENTS.md`
- **THEN** neither file SHALL be present after the prune
- **AND** `src/cli.ts` SHALL be present

#### Scenario: Prune failure fails the build
- **WHEN** the helper cannot remove a matched path (e.g. `EPERM` or `EBUSY`)
- **THEN** the builder SHALL exit non-zero and the log SHALL name the failing path

#### Scenario: Served web client untouched
- **WHEN** `node_modules/@blackbelt-technology/pi-dashboard-web/dist` or `packages/dist/client` contain `*.map` or licence files
- **THEN** the prune SHALL leave them in place

### Requirement: Packaged file-count budget gate

Every Electron build leg SHALL run `scripts/assert-bundle-file-budget.mjs` on the packaged app's
`resources/` directory, after the existing GO/NO-GO gates. It SHALL count regular files via `lstat`,
never following symlinks, and SHALL exit non-zero above the budget pinned for that platform and
arch, printing the 20 directories with the most files.

#### Scenario: Bundle within budget
- **WHEN** the packaged `resources/` file count is at or below the pinned budget
- **THEN** the gate SHALL exit 0 and print the count and the budget

#### Scenario: Leg without a pinned budget
- **WHEN** the gate runs for a platform/arch with no pinned budget
- **THEN** it SHALL print the count and exit 0

#### Scenario: Bundle grows past budget
- **WHEN** a new dependency pushes the packaged file count above the pinned budget
- **THEN** the gate SHALL exit non-zero and list the top-20 directories by file count

### Requirement: Windows install timing is reported

The win32-x64 NSIS smoke step in `_electron-build.yml` SHALL time the silent install of the built
`Setup.exe`. It SHALL write `install_seconds`, the runner image and `installed_file_count` (the
budget gate's counting rule, applied to the install directory after `/S` returns) to the job summary. The timing SHALL be informational and
SHALL NOT fail the job.

#### Scenario: Timing appears in the job summary
- **WHEN** the win32-x64 NSIS smoke step installs `PI-Dashboard-Setup-<v>-x64.exe` with `/S`
- **THEN** the job summary SHALL contain the elapsed install seconds and the installed file count

### Requirement: CI exercises the NSIS upgrade from the previous release

The win32-x64 Electron leg SHALL install the latest published release's `Setup.exe` silently, then
install the newly built `Setup.exe` over it, start the app once, and assert the pi settings
registration of the dashboard bridge extension.

#### Scenario: Upgrade leaves exactly the node_modules extension registered
- **WHEN** the new `Setup.exe /S` runs over an installed previous release and the app has started once
- **THEN** `~/.pi/agent/settings.json` `packages` SHALL contain `<install>/resources/server/node_modules/@blackbelt-technology/pi-dashboard-extension`
- **AND** it SHALL NOT contain any path ending in `resources/server/packages/extension`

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

### Requirement: macOS first launch passes Gatekeeper without a workaround

Every macOS DMG produced on a production tag SHALL contain a Developer-ID-signed, notarised, and **stapled** `.app`, so that a freshly downloaded copy launches on a clean macOS machine without the *"cannot be opened because Apple cannot check it"* / *"is damaged"* Gatekeeper block and without the user clearing the quarantine attribute. Stapling SHALL make first launch succeed offline (no network round-trip to Apple at launch).

#### Scenario: Fresh download launches without right-click-Open

- **GIVEN** a macOS DMG built from a production tag (`^v\d+\.\d+\.\d+$`)
- **WHEN** a user downloads it on a machine that has never run pi-dashboard and double-clicks the app
- **THEN** Gatekeeper SHALL allow the launch with no "cannot be opened" / "damaged" dialog
- **AND** the launch SHALL succeed with the network unavailable (stapled ticket)

#### Scenario: Stapled ticket present on the DMG

- **WHEN** a production-tag macOS build completes
- **THEN** `xcrun stapler validate <path>.dmg` SHALL exit zero
- **AND** `spctl -a -t exec -vvv <app>` SHALL report `source=Notarized Developer ID`

### Requirement: CI provisions a signing keychain and guards production tags

The publish pipeline SHALL import the Developer-ID Application certificate from the `CSC_LINK` / `CSC_KEY_PASSWORD` secrets into a temporary keychain on the macOS runners, expose `APPLE_IDENTITY` plus notarytool credentials — either the App Store Connect API key (`APPLE_API_KEY_P8` / `APPLE_API_KEY_ID` / `APPLE_API_ISSUER`) or Apple ID (`APPLE_ID` / `APPLE_APP_SPECIFIC_PASSWORD` / `APPLE_TEAM_ID`) — to the signing step, re-hash the DMG into `latest-mac.yml` after stapling, and SHALL fail fast on any production tag when a required signing secret is missing.

#### Scenario: Missing signing secret on a production tag fails the workflow

- **GIVEN** the workflow triggers on a tag matching `^v\d+\.\d+\.\d+$`
- **WHEN** any of `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_IDENTITY` is unset or empty, or neither complete notary credential set (API-key trio, Apple-ID trio) is present
- **THEN** the workflow SHALL exit non-zero before producing any macOS artifact
- **AND** the failure message SHALL name the missing secret(s)

#### Scenario: Pre-release tag without secrets warns and ships unsigned

- **GIVEN** the workflow triggers on a pre-release tag (e.g. `v1.2.3-rc.1`)
- **WHEN** a signing secret is unset
- **THEN** the workflow SHALL emit a `::warning::` and SHALL produce an unsigned DMG
- **AND** the unsigned DMG SHALL stay isolated from stable users by channel (prerelease tags are hidden from the stable updater)

#### Scenario: Temporary keychain is discarded

- **WHEN** the macOS signing step imports the certificate
- **THEN** the certificate SHALL be imported into a keychain under `$RUNNER_TEMP`, never the login keychain
- **AND** the keychain SHALL not persist beyond the job

### Requirement: macOS signing and notarisation verified fail-closed

The build SHALL verify the exact DMG/`.app` that will be uploaded — not an intermediate copy — and SHALL fail the job on any verification miss, so a "signing claimed but the unsigned artifact shipped" regression cannot reach a Release.

#### Scenario: Verification gate on the shipped artifact

- **WHEN** a production-tag macOS DMG is produced
- **THEN** `codesign --verify --deep --strict <app>` SHALL exit zero
- **AND** `spctl -a -t exec <app>` SHALL accept the app as Notarized Developer ID
- **AND** `xcrun stapler validate <dmg>` SHALL exit zero
- **AND** any non-zero result SHALL fail the workflow before the Release is created

### Requirement: Fork PRs build unsigned without secret access

CI on a forked pull request (which cannot read repo secrets) SHALL still build macOS artifacts, skipping the signing / notarisation / verification steps and emitting a `::warning::`, so fork CI stays green.

#### Scenario: Fork PR ships an unsigned DMG with a warning

- **GIVEN** a pull request from a fork where `CSC_LINK` is empty
- **WHEN** the macOS build runs
- **THEN** the signing, notarisation, and verification steps SHALL be skipped
- **AND** the workflow SHALL emit a `::warning::` noting the DMG is unsigned
- **AND** the job SHALL complete successfully

### Requirement: Packaged main bundle is self-contained ES module output

Each chunk of the Electron main-process build SHALL import only Node.js builtins (with or without `node:`), `electron` or an `electron/` subpath, or other chunks of the same build, and SHALL reference no identifier named `require`, except in explicitly allowlisted chunks. Resolution through `createRequire` is outside this rule. The main build SHALL fail, naming each violation, otherwise. That build runs in every packaging leg.

#### Scenario: Externalized third-party module fails the build

- **GIVEN** a main-process chunk imports `electron-updater` as an external module
- **WHEN** the main build runs
- **THEN** the build SHALL fail
- **AND** its output SHALL name `electron-updater` and the chunk

#### Scenario: Free require call fails the build

- **GIVEN** a main-process chunk contains `require("electron")`
- **WHEN** the main build runs
- **THEN** the build SHALL fail
- **AND** its output SHALL name the chunk and the required specifier

#### Scenario: Builtins, electron and own chunks pass

- **GIVEN** the main-process chunks import only `node:fs`, `dgram`, `node:dns/promises`, `electron`, `electron/main` and a sibling chunk via `import("./x.js")`
- **WHEN** the main build runs
- **THEN** the guard SHALL report no violation

#### Scenario: Updater loads in the packaged app

- **GIVEN** a packaged production app
- **WHEN** the main process initialises auto-update
- **THEN** the updater module SHALL load without resolving any module from a `node_modules` directory

### Requirement: AppImage needs no FUSE 2 library
The x64 and arm64 AppImages SHALL start on a system that has a FUSE mount tool but neither `libfuse.so.2` nor development libraries.

#### Scenario: Only fuse3 is installed
- **WHEN** a normal user runs the AppImage on Ubuntu 24.04 with the `fuse3` package and without `libfuse2`
- **THEN** the app starts and `/api/health` answers

### Requirement: AppImage works with FUSE 2 mount tools
The AppImages SHALL also start on a system whose only FUSE mount tool is from FUSE 2.

#### Scenario: Only FUSE 2 tools are installed
- **WHEN** a normal user runs the AppImage on Ubuntu 22.04 with the `fuse` package
- **THEN** the app starts and `/api/health` answers

### Requirement: CI starts the packaged AppImage
CI SHALL run each built AppImage directly, without unpacking it, and SHALL fail the build when it does not start.

#### Scenario: Launcher cannot start
- **WHEN** the AppImage launcher needs a library that a standard system lacks
- **THEN** the Linux build leg fails and prints the launcher's error

### Requirement: Existing AppImage installs can update
An installed AppImage with the previous launcher SHALL update in-app to one with the new launcher and start afterwards.

#### Scenario: Update from the last release with the old launcher
- **WHEN** the v0.13.0 AppImage installs the in-app update
- **THEN** the updated AppImage starts and reports the new version
