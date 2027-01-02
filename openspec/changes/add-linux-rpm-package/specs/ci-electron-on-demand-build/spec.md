# Spec Delta

## ADDED Requirements

### Requirement: Opt-in signed RPM build
The on-demand build SHALL offer RPM signing with the test or release policy, off by default, and SHALL NOT publish the result.

#### Scenario: Default dispatch
- **WHEN** the workflow is dispatched with default inputs
- **THEN** the RPMs are built and tested unsigned and available as workflow artifacts
- **AND** SignPath is not contacted

#### Scenario: Signing rehearsal
- **WHEN** the workflow is dispatched with an RPM signing policy
- **THEN** only the Linux legs are built, without the shared dependency cache
- **AND** the RPMs are signed, verified and install-tested

#### Scenario: Two signing policies
- **WHEN** the workflow is dispatched with both an RPM and a Windows signing policy
- **THEN** it fails at once with a message to choose one

## MODIFIED Requirements

### Requirement: Concurrency cancellation per branch
The workflow SHALL declare a concurrency group `ci-electron-${{ github.ref }}` with `cancel-in-progress: true`, so re-dispatching on the same branch cancels the prior in-flight run. Signing runs SHALL use a separate group per kind of signing. Different branches SHALL run in parallel.

#### Scenario: Re-dispatch cancels prior
- **WHEN** a CI build is running on `develop` and a second dispatch is fired on `develop` before the first finishes
- **THEN** the first run SHALL be cancelled and the second SHALL proceed

#### Scenario: Cross-branch dispatch runs in parallel
- **WHEN** a CI build is running on `develop` and a dispatch is fired on `feature/foo`
- **THEN** both runs SHALL proceed concurrently without cancellation

#### Scenario: Plain build during an RPM signing run
- **WHEN** a build without signing, or a Windows signing run, is dispatched on a branch whose RPM signing run waits for approval
- **THEN** the RPM signing run SHALL NOT be cancelled

#### Scenario: Repeated RPM signing run
- **WHEN** a second RPM signing run is dispatched on the same branch
- **THEN** the first one SHALL be cancelled
