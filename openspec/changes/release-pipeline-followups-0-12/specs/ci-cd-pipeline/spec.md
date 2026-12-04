## MODIFIED Requirements

### Requirement: Update-metadata files attached to GitHub Release

The publish workflow SHALL attach `latest.yml`, `latest-mac.yml`, and `latest-linux.yml` to the GitHub Release alongside the installer artifacts produced by the corresponding matrix variants. The metadata files SHALL be uploaded in the same `softprops/action-gh-release` invocation (or equivalent) as the installers so atomicity is preserved — partial uploads (installer present, metadata missing) SHALL fail the workflow. When several matrix legs emit a metadata file of the same basename, the workflow SHALL merge them into one file before the upload.

#### Scenario: Workflow fails if metadata missing for a platform that produced an installer

- **GIVEN** the Windows matrix variant produced an NSIS `.exe`
- **WHEN** the upload step runs and `latest.yml` is not present in the artifacts directory
- **THEN** the workflow SHALL exit non-zero and SHALL NOT publish the release

#### Scenario: macOS metadata merges arm64 and x64 entries

- **GIVEN** both `macos-15-intel` (x64) and `macos-latest` (arm64) matrix variants completed
- **WHEN** the workflow uploads macOS artifacts
- **THEN** a single `latest-mac.yml` SHALL be uploaded whose `files[]` array references both DMGs

#### Scenario: Windows metadata merges x64 and arm64 entries

- **GIVEN** both the `win32-x64` and the `win32-arm64` Electron legs completed, each with its own `latest.yml`
- **WHEN** the workflow uploads Windows artifacts
- **THEN** a single `latest.yml` SHALL be uploaded whose `files[]` array references both `PI-Dashboard-Setup-<version>-x64.exe` and `PI-Dashboard-Setup-<version>-arm64.exe`
- **AND** the x64 entry SHALL come first, and the root `path` and `sha512` SHALL equal that entry's `url` and `sha512`

#### Scenario: Merged Windows metadata must cover every installer

- **GIVEN** the merged `latest.yml`
- **WHEN** the set of `.exe` names in its `files[]` differs from the set of `PI-Dashboard-Setup-*.exe` files in the Windows artifacts
- **THEN** the workflow SHALL exit non-zero before the upload step and SHALL NOT publish the release

#### Scenario: All metadata uploaded in one release-creation step

- **WHEN** the workflow creates the GitHub Release
- **THEN** every artifact (installers + `latest*.yml`) SHALL be attached in a single atomic step
- **AND** no second-stage workflow run SHALL edit the release after creation
