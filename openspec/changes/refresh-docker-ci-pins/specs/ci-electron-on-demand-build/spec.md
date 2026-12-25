## MODIFIED Requirements

### Requirement: Artifact upload and retention
The workflow SHALL upload each leg's `packages/electron/out/make/**/*` via `actions/upload-artifact` (current major) with a unique artifact name embedding platform, arch, and `sha7`, a retention of 14 days, and `if-no-files-found: error`. Artifacts SHALL be downloadable from the Actions run page by repo collaborators.

#### Scenario: Artifact naming
- **WHEN** the `linux-x64` leg uploads for commit `abc1234`
- **THEN** the artifact name SHALL be `electron-linux-x64-abc1234`

#### Scenario: Empty output fails the leg
- **WHEN** `forge make` completes without producing any files under `out/make/`
- **THEN** the upload step SHALL fail the leg with `if-no-files-found: error` rather than uploading an empty archive

#### Scenario: Retention bounded
- **WHEN** an artifact is older than 14 days
- **THEN** GitHub SHALL have auto-expired it; the run page MAY still exist but the artifact download MAY return 404
