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
- the existing Docker plugin-load job.

Python quick-tier suites SHALL run inside the unit-test job as selected test files, not as separate jobs.

A shard or job with nothing selected SHALL skip its test steps and succeed.

An aggregate result job SHALL depend on every job, including the selection job. It SHALL fail in any of these cases:
- any job failed or was cancelled;
- the selection job did not succeed;
- a job that the recorded selection expected to run tests did not succeed.

It SHALL succeed only when every job the selection expected to run tests succeeded and every other job succeeded or was skipped.

The workflow SHALL be triggered by `push` to `develop`, by `pull_request` targeting `develop` (default event types), and by `workflow_dispatch`, which always runs in full mode. Runs for the same pull request SHALL share a concurrency group that cancels superseded runs. Pushes to `develop` SHALL NOT be cancelled.

The workflow SHALL NOT include the standalone-install-smoke matrix. That matrix is hosted in the reusable `_smoke.yml` and consumed by `ci-smoke.yml` (manual dispatch), `publish.yml` (release gate) and `nightly.yml` (scheduled release rehearsal) only.

#### Scenario: PR triggers CI
- **WHEN** a pull request is opened or updated targeting the `develop` branch
- **THEN** the CI workflow SHALL run `pnpm install --frozen-lockfile`, the `ci` job (including `pnpm run lint` and `pnpm run build`), and the unit tests selected for the PR's diff against its merge base with `develop`

#### Scenario: Push to develop triggers CI
- **WHEN** a commit is pushed directly to `develop`
- **THEN** the CI workflow SHALL run the same jobs, selecting unit tests for the pushed range (`before`..`after`)

#### Scenario: CI failure blocks merge
- **WHEN** any guard, selected test shard, real-process run, or required packaging-scenario run fails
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

### Requirement: Repo-lint test enforces the no-bash-on-Windows invariant
The repository SHALL contain an automated test (`packages/shared/src/__tests__/no-bash-on-windows.test.ts`) that parses the relevant workflow YAML files (at least `publish.yml`, `ci.yml`, `nightly-tests.yml`, `_smoke.yml`, `nightly.yml`, `_runtime-asset.yml` and `_electron-build.yml`) and fails when any step whose effective shell is bash is reachable on a Windows runner. A job is Windows-reachable when a block- or flow-style matrix entry has `platform: win32`, any matrix `os` value (entry or flow sequence) matches `windows-*`, `runs-on` names `windows-*`, `runs-on` reads a matrix key (`${{ matrix.<key> }}`) and any value of that key matches `windows-*`, or the matrix is an expression (for example `fromJSON(...)`), which counts as Windows-reachable. A step's effective shell is its own `shell:`, else the job's `defaults.run.shell`, else the workflow's. A step is any list item under `steps:`, named or not. An `include` entry merges only into the original axis combinations; otherwise it is a separate configuration (a later entry never overwrites an appended one). A step whose `if:` excludes every Windows configuration of its job is not reachable; an `if:` outside the recognised grammar (including an unparenthesized `!a == b`, which GitHub binds as `(!a) == b`) counts as reachable. The test SHALL run as part of `npm test` so a future workflow refactor cannot silently violate the invariant.

#### Scenario: Test fails when a Windows-reachable bash step is added
- **WHEN** a contributor adds a step with `shell: bash` and an `if:` filter that includes Windows variants (or no filter at all)
- **THEN** `npm test` SHALL fail with a message that names the step and cites change `eliminate-bash-on-windows-runners`

#### Scenario: Test passes when all bash steps are POSIX-gated
- **WHEN** every `shell: bash` step in the workflow is gated by an `if:` filter that excludes Windows
- **THEN** `npm test` SHALL pass without warnings related to the bash-on-Windows invariant

#### Scenario: Test ignores `ci.yml` steps that don't match a Windows matrix
- **WHEN** a `ci.yml` job runs on `ubuntu-latest` only (no Windows matrix)
- **THEN** that job's `shell: bash` steps are NOT flagged because they are unreachable on Windows by definition

#### Scenario: A flow-style Windows matrix entry is scanned
- **WHEN** a job in a scanned workflow declares flow-style matrix entries including `{ os: windows-latest, platform: win32, arch: x64 }` and one of its steps carries `shell: bash` without an `if:` that excludes Windows
- **THEN** `npm test` SHALL fail naming the workflow, the job and the step

#### Scenario: Job-level default bash on an os list is caught
- **WHEN** a job sets `defaults: run: shell: bash` and `matrix: os: [ubuntu-latest, windows-latest]`, and a step has no own `shell:` and no Windows-excluding `if:`
- **THEN** `npm test` SHALL fail naming the step

#### Scenario: An expression matrix counts as Windows-reachable
- **WHEN** a job's matrix comes from `fromJSON(...)` and a step carries `shell: bash` without an `if:` that excludes Windows
- **THEN** `npm test` SHALL fail naming the step

#### Scenario: _electron-build.yml has no ungated bash step
- **WHEN** the repo-lint scans `_electron-build.yml`
- **THEN** it SHALL pass, because every `shell: bash` step there is gated to non-Windows platforms

#### Scenario: An unnamed step is scanned
- **WHEN** a Windows-reachable job has a step written as `- run: …` (no `name:`) whose effective shell is bash
- **THEN** `npm test` SHALL fail naming the job and the step line

#### Scenario: The runtime-asset callee is scanned
- **WHEN** a step whose effective shell is bash and that is reachable on the win32 leg is added to `.github/workflows/_runtime-asset.yml`
- **THEN** `npm test` SHALL fail naming `_runtime-asset.yml`

#### Scenario: blender-real runs without bash on Windows
- **WHEN** the repo-lint scans `ci.yml` `unit-windows`, the Windows pool job that replaced `blender-real`
- **THEN** it SHALL pass, because the job has no bash default and every step is node-native

