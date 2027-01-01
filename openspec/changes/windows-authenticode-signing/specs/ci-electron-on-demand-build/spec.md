## ADDED Requirements

### Requirement: Opt-in signed Windows build

`ci-electron.yml` SHALL accept a `windows_signing` input with the values `none` (default), `test-signing` and `release-signing`. Any value other than `none` SHALL run a separate job that builds only Windows legs with that signing policy. That job SHALL NOT restore the dependency cache and SHALL receive no secret other than `SIGNPATH_API_TOKEN`.

#### Scenario: Default dispatch is unchanged
- **WHEN** the workflow is dispatched without setting `windows_signing`
- **THEN** the regular unsigned build SHALL run, and no job SHALL receive the SignPath token

#### Scenario: Signed rehearsal from a branch
- **WHEN** the workflow is dispatched from a feature branch with `windows_signing: test-signing`
- **THEN** the `win32-x64` and `win32-arm64` legs SHALL produce test-signed artifacts
- **AND** the regular build job SHALL be skipped
- **AND** no GitHub Release, tag or npm version SHALL be created
