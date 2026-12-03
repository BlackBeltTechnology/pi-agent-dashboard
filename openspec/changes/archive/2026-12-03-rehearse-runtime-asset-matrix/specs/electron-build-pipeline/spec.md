## MODIFIED Requirements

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
