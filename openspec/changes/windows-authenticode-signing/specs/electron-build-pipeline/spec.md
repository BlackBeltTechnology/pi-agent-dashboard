## ADDED Requirements

### Requirement: Windows artifacts are Authenticode-signed through SignPath

When `_electron-build.yml` runs with a non-empty `windows_signing_policy`, every selected Windows leg (x64 and arm64) SHALL submit `pi-dashboard.exe` and the NSIS `Setup.exe` to SignPath under that policy. The app executable SHALL be signed before the ZIP and the installer are built. Third-party binaries in the bundle SHALL NOT be submitted.

#### Scenario: Both architectures are signed
- **WHEN** the workflow runs for `win32-x64` and `win32-arm64` with a signing policy
- **THEN** `PI-Dashboard-Setup-<version>-x64.exe` and `PI-Dashboard-Setup-<version>-arm64.exe` SHALL each carry an Authenticode signature

#### Scenario: Packed executable is signed
- **WHEN** `PI-Dashboard-win32-<arch>.zip` from a signed build is extracted
- **THEN** its `pi-dashboard.exe` SHALL carry an Authenticode signature

#### Scenario: Unsigned inputs stay out of the release
- **WHEN** a signed release build uploads files for SignPath
- **THEN** those artifacts SHALL have names that do not start with `electron-`
- **AND** the GitHub Release SHALL NOT contain them

### Requirement: Windows signing is opt-in and fails closed

An empty `windows_signing_policy` SHALL build unsigned Windows artifacts without contacting SignPath. A non-empty policy SHALL fail the build when the API token is missing, or when a signing request is denied, fails or times out. `publish.yml` SHALL pass a policy only for stable versions, taken from the repository variable `WINDOWS_SIGNING_POLICY`.

#### Scenario: Signing not configured
- **WHEN** `windows_signing_policy` is empty
- **THEN** the Windows legs SHALL succeed with unsigned artifacts

#### Scenario: Token missing on a stable release
- **GIVEN** `WINDOWS_SIGNING_POLICY` is set and `SIGNPATH_API_TOKEN` is empty
- **WHEN** a stable release starts
- **THEN** the workflow SHALL fail before npm publish and name the missing secret

#### Scenario: Test policy on a stable release
- **GIVEN** `WINDOWS_SIGNING_POLICY` is `test-signing`
- **WHEN** a stable release starts
- **THEN** the workflow SHALL fail before npm publish

#### Scenario: Signing request denied
- **WHEN** an approver denies a signing request
- **THEN** the leg SHALL fail and no GitHub Release SHALL be created

#### Scenario: Nightly build
- **WHEN** the nightly workflow builds the Windows legs
- **THEN** no signing request SHALL be submitted

### Requirement: Windows signatures are verified before upload

A signed Windows leg SHALL verify the packaged executable, the executable inside the ZIP, and the installer before it uploads its artifacts. Under `release-signing`, each signature SHALL have status `Valid`, signer `CN=SignPath Foundation` and a timestamp. Under `test-signing`, each file SHALL be signed by the SignPath test certificate with an intact hash.

#### Scenario: Unsigned file under a signing policy
- **WHEN** one of the three files has no signature
- **THEN** the leg SHALL fail and name the file

#### Scenario: File changed after signing
- **WHEN** a file's content no longer matches its signature
- **THEN** the leg SHALL fail under either policy

#### Scenario: Test certificate under the release policy
- **WHEN** the policy is `release-signing` and a file is signed by the test certificate
- **THEN** the leg SHALL fail

### Requirement: Windows update metadata matches the signed installer

After the installer is signed, the leg SHALL regenerate the installer's `.blockmap` and refresh its size and sha512 in `latest.yml` from the signed file.

#### Scenario: Metadata refreshed after signing
- **WHEN** a Windows leg finishes with a signing policy
- **THEN** the size and sha512 in `latest.yml` SHALL equal those of the signed installer
- **AND** the block sizes in the `.blockmap` SHALL add up to the size of the signed installer

### Requirement: Signed Windows binaries share product metadata

`pi-dashboard.exe` and the NSIS installer SHALL carry the `ProductName` `PI Dashboard`. In a stable release both SHALL carry a `ProductVersion` equal to the release version. The SignPath artifact configurations SHALL enforce both attributes, and copies of them SHALL be kept in `.signpath/`.

#### Scenario: Stable release metadata
- **WHEN** version `0.14.0` is built for release
- **THEN** both files SHALL report `ProductName = PI Dashboard` and `ProductVersion = 0.14.0`

#### Scenario: Wrong metadata is rejected
- **WHEN** a submitted executable has a different product name
- **THEN** SignPath SHALL reject the signing request

## MODIFIED Requirements

### Requirement: Windows VERSIONINFO derived from 4-integer build version under prerelease slugs

`forge.config.ts` SHALL set `buildVersion` to `<MAJOR>.<MINOR>.<PATCH>.<GITHUB_RUN_NUMBER>`, using `0` for any missing or non-integer component. On Windows build hosts only, it SHALL set `appVersion` to the plain `X.Y.Z` version, or to `buildVersion` when `package.json#version` has a prerelease suffix. darwin/linux artifacts SHALL keep the full SemVer version.

#### Scenario: plain release slug — both Windows and POSIX get the same version

- **WHEN** `package.json#version` equals `0.5.3` AND `GITHUB_RUN_NUMBER` equals `42`
- **THEN** `packagerConfig.buildVersion` SHALL equal `"0.5.3.42"`
- **AND** on darwin/linux, `packagerConfig.appVersion` SHALL be unset (defaults to `pkgVersion`)
- **AND** on Windows, `packagerConfig.appVersion` SHALL equal `"0.5.3"`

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

- **WHEN** `electron-forge package` runs on `windows-latest` with `packagerConfig.buildVersion = "0.5.3.42"` AND `packagerConfig.appVersion = "0.5.3"`
- **THEN** `WindowsApp.runResedit` SHALL succeed (no `parseVersionString` throw)
- **AND** the produced `pi-dashboard.exe` Windows PE VERSIONINFO SHALL carry `FileVersion = 0.5.3.42` AND `ProductVersion = 0.5.3`

#### Scenario: `app.getVersion()` reflects the full SemVer slug regardless of platform

- **WHEN** the Windows-packaged artifact runs AND user code calls `app.getVersion()`
- **THEN** the return value SHALL equal `package.json#version` at package time (full SemVer slug, e.g. `0.5.3-ci.20260525-141712.feat-enable-standalo.2206c1e`)
- **AND** the VERSIONINFO override SHALL be visible only in Windows Explorer → Properties → Details, not in the running app
