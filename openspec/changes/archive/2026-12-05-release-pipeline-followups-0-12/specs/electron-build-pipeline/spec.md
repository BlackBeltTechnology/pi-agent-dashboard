## MODIFIED Requirements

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
- **AND** this applies to a recorded operator action only; workflow runs SHALL still not edit a release after creation
