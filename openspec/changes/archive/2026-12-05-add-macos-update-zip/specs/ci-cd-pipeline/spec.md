## ADDED Requirements

### Requirement: Merged macOS update metadata lists one verified ZIP per arch

Before creating the GitHub Release, the publish workflow SHALL verify the merged `latest-mac.yml` against the macOS build artifacts only. Every arch with a DMG SHALL have exactly one ZIP listed. Every `files[]` entry SHALL match an uploaded file's sha512 and size. `version` SHALL equal the release version. A failed check SHALL fail the workflow before any release is created.

#### Scenario: Merged latest-mac.yml carries both ZIPs

- **GIVEN** the arm64 and x64 macOS builds both completed
- **WHEN** the workflow merges their `latest-mac.yml` files
- **THEN** the single uploaded `latest-mac.yml` SHALL list `PI-Dashboard-<version>-arm64.zip`, `PI-Dashboard-<version>-x64.zip`, and both DMGs, and no other entry

#### Scenario: Missing ZIP fails the release

- **GIVEN** a macOS build produced `PI-Dashboard-<version>-<arch>.dmg`
- **WHEN** no `PI-Dashboard-<version>-<arch>.zip` is present among the macOS build artifacts, or `latest-mac.yml` does not list it
- **THEN** the workflow SHALL exit non-zero
- **AND** no GitHub Release SHALL be created or published for that run

#### Scenario: Windows ZIPs do not satisfy the macOS check

- **GIVEN** the Windows builds uploaded `PI-Dashboard-win32-<arch>.zip`
- **WHEN** a macOS arch has a DMG but no macOS ZIP
- **THEN** the workflow SHALL still exit non-zero

#### Scenario: Hash or size mismatch fails the release

- **WHEN** any `files[]` entry (DMG or ZIP) in the merged `latest-mac.yml` differs in sha512 or size from the file to be uploaded
- **THEN** the workflow SHALL exit non-zero before the release step

#### Scenario: Version mismatch fails the release

- **WHEN** the merged `latest-mac.yml` `version` differs from the release version
- **THEN** the workflow SHALL exit non-zero before the release step

#### Scenario: Root keys and OS gate are preserved

- **WHEN** the workflow verifies the merged `latest-mac.yml`
- **THEN** its root `path` and `sha512` SHALL equal those of its first `files[]` entry
- **AND** `minimumSystemVersion` SHALL be present
- **AND** a violation SHALL fail the workflow before the release step

#### Scenario: Merge order is deterministic

- **WHEN** the workflow merges the per-arch `latest-mac.yml` files
- **THEN** it SHALL feed them in locale-independent sorted path order, so the merged file is byte-identical across runs with the same inputs
