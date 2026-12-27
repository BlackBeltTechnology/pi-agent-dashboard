# Spec Delta

## MODIFIED Requirements

### Requirement: CI workflow on push and PR
The project SHALL have a GitHub Actions workflow (`.github/workflows/ci.yml`) that runs on every push to `develop` and on every pull request targeting `develop`, on Node.js 26 (the only supported Node line). It SHALL install with pnpm from the frozen lockfile.

It SHALL run these jobs in parallel:
- a job named `ci` holding every repository guard, `pnpm run lint`, the E2E typecheck, Biome, `pnpm run build`, and both publish-import checks;
- a selection job that computes the affected test set per the `affected-test-selection` capability;
- a sharded unit-test job over the selected parallel-phase files, with chromium installed so browser-driving suites do not self-skip;
- a real-process job over the selected real-process files;
- a packaging-scenarios job when the selection requires it;
- a macOS and a Windows pool job over the selector's OS pool, each started only when that pool is non-empty;
- the existing Docker plugin-load job;
- on pull requests, a stress job over the changed unit test files, per the `flaky-test-prevention` capability.

Python quick-tier suites SHALL run inside the unit-test job as selected test files, not as separate jobs.

A shard or job with nothing selected SHALL skip its test steps and succeed.

An aggregate result job SHALL depend on every job, including the selection job. It SHALL fail in any of these cases:
- any job failed or was cancelled;
- the selection job did not succeed;
- a job that the recorded selection expected to run tests did not succeed;
- on a pull request, the rerun records or the stress job do not meet the `affected-test-selection` rules, or more than 3 failed test files were excused in total.

It SHALL succeed only when none of these cases applies, every job the selection expected to run tests succeeded, and every other job succeeded or was skipped.

The workflow SHALL be triggered by `push` to `develop`, by `pull_request` targeting `develop` (default event types), and by `workflow_dispatch`, which always runs in full mode. Runs for the same pull request SHALL share a concurrency group that cancels superseded runs. Pushes to `develop` SHALL NOT be cancelled.

The workflow SHALL NOT include the standalone-install-smoke matrix. That matrix is hosted in the reusable `_smoke.yml` and consumed by `ci-smoke.yml` (manual dispatch), `publish.yml` (release gate) and `nightly.yml` (scheduled release rehearsal) only.

#### Scenario: PR triggers CI
- **WHEN** a pull request is opened or updated targeting the `develop` branch
- **THEN** the CI workflow SHALL run `pnpm install --frozen-lockfile`, the `ci` job (including `pnpm run lint` and `pnpm run build`), and the unit tests selected for the PR's diff against its merge base with `develop`

#### Scenario: Push to develop triggers CI
- **WHEN** a commit is pushed directly to `develop`
- **THEN** the CI workflow SHALL run the same jobs, selecting unit tests for the pushed range (`before`..`after`)

#### Scenario: CI failure blocks merge
- **WHEN** any guard, selected test shard (after its permitted rerun), real-process run, or required packaging-scenario run fails
- **THEN** the aggregate result job SHALL fail and the workflow SHALL report a failed status check on the PR

#### Scenario: A failed or skipped selection is never green
- **WHEN** the selection job fails, or a shard the selection assigned files to is skipped
- **THEN** the aggregate result job SHALL fail

#### Scenario: Docs-only PR runs guards and the always-run set
- **WHEN** a pull request changes only documentation or OpenSpec files
- **THEN** the `ci` job SHALL run
- **AND** the unit shards SHALL run the always-run set
- **AND** the packaging-scenarios job SHALL be skipped

#### Scenario: Guards do not wait for tests
- **WHEN** CI runs
- **THEN** the `ci` job SHALL NOT depend on any test job, and no test shard SHALL depend on the `ci` job

#### Scenario: Smoke matrix does not run on push or PR
- **WHEN** any `push` or `pull_request` event triggers `ci.yml`
- **THEN** no `standalone-install-smoke-linux` or `standalone-install-smoke-windows` job SHALL run
- **AND** `ci.yml` SHALL contain no such job definitions
