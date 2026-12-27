# ci-cd-pipeline

## Purpose

GitHub Actions CI/CD: lint+test+build on push/PR, version-tag publish (npm + Electron artifacts + GitHub Release), reusable build/smoke workflows, and the release-gate + prerelease + signing contracts.

## Requirements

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

### Requirement: Publish workflow on version tags
The project SHALL have a GitHub Actions workflow (`.github/workflows/publish.yml`) that triggers when a tag matching `v*` is pushed (or via `workflow_dispatch` with a `version` input). The workflow's `publish` job SHALL be gated by the parallel `ci-checks` (lint+test+build) and `smoke` (full standalone-install-smoke matrix) jobs; the `publish` job SHALL NOT execute if either gate sub-job fails. The workflow SHALL then invoke the reusable Electron build workflow `.github/workflows/_electron-build.yml` for the per-OS matrix (macOS arm64/x64, Linux x64/arm64, Windows x64/arm64). The reusable Electron workflow's matrix SHALL execute build orchestration via `.mjs` scripts (Node-native) for any logic that runs on more than one OS; SHALL NOT use `shell: bash` on any Windows-reachable step. The release flow SHALL retain `needs: [resolve, publish]` ordering on the electron job so the bundled server's npm install resolves the just-bumped `@blackbelt-technology/*` versions.

The legacy monolithic `prepare` job SHALL be split into `resolve` (pure version resolution, no side effects), parallel `ci-checks` + `smoke` gate jobs, and `tag-and-push` (commit+tag+push, runs only on `workflow_dispatch`). The `tag-and-push` job SHALL have `if: github.event_name == 'workflow_dispatch'`; on tag-push entry it is skipped because the tag is already present. Because GitHub Actions treats a skipped `needs:` as blocking by default, the `publish` job SHALL declare an explicit `if:` that requires `needs.ci-checks.result == 'success'` AND `needs.smoke.result == 'success'` AND `needs.tag-and-push.result` of either `success` (dispatch path) or `skipped` (tag-push path).

#### Scenario: Version tag triggers publish
- **WHEN** a tag matching `v*` (e.g., `v1.0.0`) is pushed
- **THEN** the publish workflow SHALL run `resolve` → (`ci-checks` ∥ `smoke`) → `publish` → `electron` → `github-release`
- **AND** `tag-and-push` SHALL be skipped (the tag is already pushed)
- **AND** the `publish` job's `if:` SHALL accept the skipped `tag-and-push` result
- **AND** the `publish` job SHALL invoke `npm publish --access public --provenance` only if both `ci-checks` and `smoke` succeeded

#### Scenario: Workflow dispatch triggers publish with bump
- **WHEN** an operator triggers `publish.yml` via `workflow_dispatch` with a version input
- **THEN** the publish workflow SHALL run `resolve` → (`ci-checks` ∥ `smoke`) → `tag-and-push` → `publish` → `electron` → `github-release`
- **AND** `tag-and-push` SHALL bump every workspace `package.json`, run `scripts/sync-versions.js`, regenerate `package-lock.json`, promote `CHANGELOG.md` `[Unreleased]`, commit `chore(release): vX.Y.Z`, tag `vX.Y.Z`, and push branch + tag
- **AND** `tag-and-push` SHALL only run if `ci-checks` and `smoke` succeeded — a failing gate SHALL leave no commit, no tag, and no npm artifact

#### Scenario: Publish uses npm Trusted Publisher (OIDC)
- **WHEN** the publish step runs
- **THEN** it SHALL authenticate to npm via OIDC token exchange (Trusted Publisher) using the workflow's `id-token: write` permission
- **AND** no `NPM_TOKEN` repository secret SHALL be required or referenced via `NODE_AUTH_TOKEN`

#### Scenario: Electron job consumes reusable workflow
- **WHEN** the publish workflow reaches the electron build phase
- **THEN** it SHALL invoke `_electron-build.yml` via `uses:` with `needs: [resolve, publish]` and `with: { version: <resolved>, ref: <tag>, legs: all, source_only_bundle: false, artifact_retention_days: 90, use_dependency_cache: false, release_lock: true }`

#### Scenario: CI failure prevents publish
- **WHEN** any sub-job of the gate (`ci-checks` lint/test/build, or any leg of the `smoke` matrix) fails during the publish workflow
- **THEN** the `publish` job SHALL NOT execute
- **AND** on `workflow_dispatch` entry, `tag-and-push` SHALL NOT execute, leaving no dangling commit or tag

#### Scenario: Windows electron build invokes only Windows-native tooling
- **WHEN** the reusable workflow's `windows-latest` matrix variant runs
- **THEN** every step SHALL execute via `cmd.exe` (default), `pwsh`, or directly via `node` — no step SHALL execute via `bash`

### Requirement: Reusable Electron build workflow
The project SHALL provide a reusable workflow `.github/workflows/_electron-build.yml` with `on: workflow_call` that encapsulates the full 6-leg Electron matrix (darwin arm64/x64, linux x64/arm64, win32 x64/arm64). The workflow SHALL accept these inputs: `version` (string, required), `ref` (string, required), `legs` (string, default `all`), `source_only_bundle` (boolean, default `false`), `artifact_retention_days` (number, default `14`), `artifact_name_suffix` (string, default empty), `registry_url` (string, default empty), `use_dependency_cache` (boolean, default `false`), and `release_lock` (boolean, default `false`; when `true`, every leg's bundle step installs from the published runtime lock of `version` and the build fails unless the bundle records that it did). Unless `use_dependency_cache` is `true`, no build leg SHALL restore the pnpm dependency cache. The workflow SHALL be the sole definition of the Electron build matrix in the repo; `publish.yml` SHALL consume it via `uses:` rather than inlining the matrix.

#### Scenario: Release pipeline consumes reusable workflow
- **WHEN** `publish.yml` runs on a `v*` tag push
- **THEN** its `electron` job SHALL be a `uses: ./.github/workflows/_electron-build.yml` reference with `version` = resolved tag version, `ref` = resolved tag, `legs: all`, `source_only_bundle: false`, `artifact_retention_days: 90`, `use_dependency_cache: false`, `release_lock: true`

#### Scenario: On-demand pipeline consumes the same reusable workflow
- **WHEN** `ci-electron.yml` runs on `workflow_dispatch`
- **THEN** its build job SHALL be a `uses: ./.github/workflows/_electron-build.yml` reference with `source_only_bundle: false`, `ref: ${{ github.sha }}`, `artifact_retention_days: 14`, `use_dependency_cache: true`
- **AND** it SHALL NOT set `release_lock`

#### Scenario: Dependency cache is opt-out per caller
- **WHEN** `_electron-build.yml` is called with `use_dependency_cache: false`
- **THEN** no build leg SHALL restore or save the pnpm dependency cache
- **AND** when the input is omitted, no leg SHALL restore or save it either (fail-closed default)
- **AND** when a caller passes `use_dependency_cache: true` (`ci-electron.yml`, `nightly.yml`), the legs SHALL restore the `pnpm` cache

#### Scenario: Release artifact set unchanged after refactor
- **WHEN** a release tag is cut after the refactor
- **THEN** the produced artifact filenames, matrix legs, and `latest*.yml` metadata SHALL be bit-for-bit identical to the pre-refactor baseline

### Requirement: Reusable workflow MUST NOT publish or release
The reusable `_electron-build.yml` workflow SHALL NOT contain any publishing or release-creating actions (`npm publish`, `softprops/action-gh-release`, `actions/create-release`, or tag-pushing `git push`). All publishing remains in `publish.yml`'s `publish` and `github-release` jobs, which run before and after the reusable workflow respectively.

#### Scenario: Lint enforces clean separation
- **WHEN** the repo-lint test scans `_electron-build.yml`
- **THEN** the test SHALL fail if any of the forbidden actions appears

### Requirement: npm provenance
The publish workflow SHALL use the `--provenance` flag when publishing to npm to provide supply chain transparency.

#### Scenario: Package published with provenance
- **WHEN** the package is published to npm
- **THEN** the published package SHALL include provenance attestation linking it to the source commit and GitHub Actions build

### Requirement: No `shell: bash` on Windows-runnable workflow steps
No step in any workflow the no-bash repo-lint scans (`publish.yml`, `ci.yml`, `nightly-tests.yml`, `_smoke.yml`, `nightly.yml`, `_runtime-asset.yml`, `_electron-build.yml`) SHALL combine `shell: bash` with a runtime configuration that can run on a Windows runner. The combination is forbidden because Git for Windows' MSYS2 layer translates POSIX-style paths in a way that does not survive being embedded in arguments to native binaries (notably `node.exe` and `cmd.exe` shims), producing a recurring class of latent bugs. Cross-OS build orchestration SHALL be expressed in `.mjs` scripts invoked by `node`. POSIX-only steps MAY use `shell: bash` provided they are gated by an `if:` filter that excludes Windows. Windows-only steps MAY use `shell: pwsh`.

#### Scenario: workflow has zero Windows-reachable bash steps
- **WHEN** `.github/workflows/publish.yml` is parsed and each step's matrix-platform reachability is computed
- **THEN** no step that is reachable on `windows-latest` SHALL declare `shell: bash`

#### Scenario: POSIX-only bash step is allowed
- **WHEN** a step declares `shell: bash` AND its `if:` filter evaluates to false on every Windows matrix variant
- **THEN** the step is permitted (the bash invocation never reaches a Windows runner)

#### Scenario: Windows-only pwsh step is allowed
- **WHEN** a step declares `shell: pwsh` AND its `if:` filter restricts execution to Windows variants
- **THEN** the step is permitted (Windows-native shell, no MSYS dependency)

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

#### Scenario: unit-windows runs without bash on Windows
- **WHEN** the repo-lint scans `ci.yml` `unit-windows`, the Windows pool job that replaced `blender-real`
- **THEN** it SHALL pass, because the job has no bash default and every step is node-native

### Requirement: Prerelease versions publish to `next` dist-tag with `prerelease: true` Release
The `resolve` job in `.github/workflows/publish.yml` SHALL compute a boolean `is_prerelease` from the resolved version string (true iff the version matches the regex `^[0-9]+\.[0-9]+\.[0-9]+-`, indicating a SemVer prerelease segment) and expose it as a job output. The `publish` job SHALL pass `--tag next` to every `npm publish` invocation when `is_prerelease` is `"true"`, otherwise SHALL omit the flag (default `latest`). The `github-release` job SHALL pass the same `is_prerelease` value to `softprops/action-gh-release@v2`'s `prerelease` parameter.

This requirement exists because today's workflow publishes every version under the `latest` dist-tag and creates every Release with `prerelease: false`. A version like `0.4.5-rc.1` would land on `latest`, immediately exposing the rc to every user running `npm install -g @blackbelt-technology/pi-agent-dashboard` — the opposite of what "release candidate" should mean. Symmetrically, GitHub Releases tooling that filters by prerelease state would not see the rc.

#### Scenario: resolve job exposes is_prerelease output
- **WHEN** the `resolve` job runs (tag-push or workflow_dispatch)
- **THEN** its `outputs:` block SHALL declare `is_prerelease`
- **AND** the value SHALL be the literal string `"true"` when the resolved version matches `^[0-9]+\.[0-9]+\.[0-9]+-` (e.g. `0.4.5-rc.1`, `1.0.0-alpha.0`)
- **AND** the value SHALL be the literal string `"false"` for stable versions like `0.4.5` or `1.0.0`

#### Scenario: prerelease publishes to next, not latest
- **WHEN** the resolved version is `0.4.5-rc.1` (or any version where `is_prerelease == "true"`)
- **THEN** every `npm publish` call in the publish job's loop SHALL include `--tag next`
- **AND** the npm registry SHALL serve `0.4.5-rc.1` ONLY under the `next` dist-tag
- **AND** users running `npm install @blackbelt-technology/pi-agent-dashboard` SHALL continue to receive the latest stable (NOT the rc)
- **AND** users wanting the rc SHALL opt in via `npm install @blackbelt-technology/pi-agent-dashboard@next` or `@0.4.5-rc.1`

#### Scenario: stable publishes to latest
- **WHEN** the resolved version is `0.4.5` (or any version where `is_prerelease == "false"`)
- **THEN** the publish job SHALL invoke `npm publish` WITHOUT a `--tag` flag
- **AND** the npm registry SHALL serve the version under the default `latest` dist-tag

#### Scenario: prerelease GitHub Release is marked prerelease
- **WHEN** `is_prerelease == "true"` and the `github-release` job runs
- **THEN** the `softprops/action-gh-release@v2` step SHALL set `prerelease: true`
- **AND** the Release SHALL appear with the "Pre-release" tag on the GitHub Releases page

#### Scenario: stable GitHub Release is NOT marked prerelease
- **WHEN** `is_prerelease == "false"` and the `github-release` job runs
- **THEN** the `softprops/action-gh-release@v2` step SHALL set `prerelease: false`
- **AND** the Release SHALL appear as a regular release

### Requirement: Prerelease wiring is asserted by the publish-workflow contract test
The `packages/shared/src/__tests__/publish-workflow-contract.test.ts` test SHALL be extended to assert the three prerelease wiring sites that must stay in lockstep: the `resolve` job's `outputs.is_prerelease` declaration, the `publish` job's per-package npm publish loop conditioning `--tag next` on `is_prerelease == 'true'`, and the `github-release` job forwarding `is_prerelease` to the `prerelease` parameter of `softprops/action-gh-release@v2`. Failure messages SHALL cite change `eliminate-bash-on-windows-runners`.

#### Scenario: Test fails when resolve job lacks the is_prerelease output
- **WHEN** a contributor edits `publish.yml` and removes the `is_prerelease` line from the `resolve` job's `outputs:` block
- **THEN** `npm test` SHALL fail with a message that names the missing output and cites this change

#### Scenario: Test fails when publish loop omits the prerelease conditional
- **WHEN** a contributor edits `publish.yml` and removes the `--tag next` argument or the `is_prerelease`-keyed conditional from the publish job's npm publish invocation
- **THEN** `npm test` SHALL fail with a message identifying the publish step and citing this change

#### Scenario: Test fails when github-release job omits the prerelease wire
- **WHEN** a contributor edits `publish.yml` and removes the `prerelease:` parameter (or its `is_prerelease`-keyed expression) from the `softprops/action-gh-release` step
- **THEN** `npm test` SHALL fail with a message identifying the github-release step and citing this change

#### Scenario: Test passes on the corrected workflow
- **WHEN** the workflow declares the output, conditions `--tag next` on the output, and forwards the output to `softprops/action-gh-release`'s `prerelease` parameter
- **THEN** `npm test` SHALL pass without warnings related to the prerelease wiring

### Requirement: Release lockfile MUST mirror workspace versions
The release-pipeline `tag-and-push` job in `.github/workflows/publish.yml` SHALL regenerate `pnpm-lock.yaml` immediately after bumping workspace versions and rewriting cross-ref specifiers, so that the tagged commit contains a lockfile in which every cross-ref specifier matches `^<current-root-version>` exactly. Without this, strict prerelease semver causes installs on consumers (and the publish job's own CI) to fall back to registry-published tarballs of workspace dependencies, masking the in-tree workspace via nested installs.

#### Scenario: tag-and-push job runs lockfile regen between sync-versions and commit
- **WHEN** the `tag-and-push` job in `publish.yml` runs the `Bump versions and update CHANGELOG` step (or successor)
- **THEN** the job SHALL execute `pnpm install --lockfile-only` AFTER `node scripts/sync-versions.js` and BEFORE the `git commit -m "chore(release): ..."` step
- **AND** the regenerated `pnpm-lock.yaml` SHALL be staged by the existing `git add -A` step and included in the release commit

#### Scenario: tag-and-push job verifies lockfile after regen
- **WHEN** the tag-and-push job has regenerated the lockfile
- **THEN** the job SHALL execute `node scripts/verify-lockfile-versions.mjs` BEFORE the commit step
- **AND** the script SHALL exit non-zero with a file:specifier:expected report if any cross-ref dep specifier in the lockfile does not equal `^<root-version>`

#### Scenario: Repo-lint enforces the step ordering
- **WHEN** the test `publish-workflow-contract.test.ts` runs as part of `npm test`
- **THEN** it SHALL parse `.github/workflows/publish.yml` and assert the `tag-and-push` job's step list contains the lockfile-regen step in the position `sync-versions < regen < git commit`
- **AND** failure SHALL cite change `fix-release-lockfile-drift` in the assertion message

#### Scenario: Local release-cut path documents the lockfile step
- **WHEN** a maintainer cuts a release manually (not via `workflow_dispatch`)
- **THEN** the `release-cut` skill in `.pi/skills/release-cut/SKILL.md` SHALL document running `pnpm install --lockfile-only` between `sync-versions.js` and the commit step
- **AND** `scripts/sync-versions.js` SHALL print a console hint pointing the maintainer at the right command

### Requirement: Reusable standalone-install-smoke workflow
The project SHALL provide a reusable workflow `.github/workflows/_smoke.yml` with `on: workflow_call` that encapsulates the full standalone-install-smoke matrix (Linux × 3: Node 26 on `node:26-bookworm-slim` and `node:26-alpine`, plus an exact Node `26.0.0` floor leg on `node:26.0.0-bookworm-slim`; Windows × 1: Node 26) and the Node 26 upgrade-continuity job `standalone-install-upgrade-continuity`. It SHALL NOT carry legs for Node lines outside the server engines range, because the server refuses to start on them. The workflow SHALL accept input `ref` (string, required) — the git ref to check out before packing tarballs and running the install smoke. The workflow SHALL be the sole definition of the smoke matrix in the repo; `ci-smoke.yml` (manual dispatch), `publish.yml` (release gate) and `nightly.yml` (scheduled release rehearsal) SHALL consume it via `uses:` rather than inlining the matrix.

The reusable workflow SHALL NOT contain any publishing or release-creating actions (`npm publish`, `softprops/action-gh-release`, `actions/create-release`, or tag-pushing `git push`).

#### Scenario: Smoke matrix is defined exactly once
- **WHEN** the repo is searched for `standalone-install-smoke` job definitions
- **THEN** exactly one definition SHALL exist, in `.github/workflows/_smoke.yml`
- **AND** `ci.yml` SHALL NOT contain a `standalone-install-smoke` job
- **AND** `publish.yml` SHALL NOT inline the matrix; it SHALL `uses: ./.github/workflows/_smoke.yml`
- **AND** `nightly.yml` SHALL NOT inline the matrix; it SHALL `uses: ./.github/workflows/_smoke.yml`

#### Scenario: Reusable workflow accepts ref input
- **WHEN** a caller invokes `_smoke.yml` via `uses:` with `ref: <sha-or-branch>`
- **THEN** every matrix leg SHALL check out the specified ref and run the smoke test against that ref's source tree

#### Scenario: Reusable workflow is publication-free
- **WHEN** the repo-lint test scans `_smoke.yml`
- **THEN** the test SHALL fail if any of `npm publish`, `softprops/action-gh-release`, `actions/create-release`, or `git push <tag>` appears

#### Scenario: Smoke matrix covers only the supported Node line
- **WHEN** `_smoke.yml` is parsed
- **THEN** every `standalone-install-smoke-*` leg SHALL use Node 26
- **AND** no leg SHALL boot the server on Node 22, 23, 24 or 25

### Requirement: On-demand smoke workflow via workflow_dispatch
The project SHALL provide a workflow `.github/workflows/ci-smoke.yml` with `on: workflow_dispatch` (no inputs required) that consumes `_smoke.yml` via `uses:` with `ref: ${{ github.ref }}`. Operators SHALL be able to trigger it from the GitHub Actions UI against any branch, enabling per-branch smoke validation without polluting PR feedback. The workflow SHALL declare `concurrency: { group: ci-smoke-${{ github.ref }}, cancel-in-progress: true }` so re-dispatching on the same branch cancels the prior run.

#### Scenario: Manual dispatch runs smoke on selected branch
- **WHEN** an operator clicks "Run workflow" on `ci-smoke.yml` and selects branch `feature/foo`
- **THEN** the workflow SHALL invoke `_smoke.yml` with `ref: refs/heads/feature/foo`
- **AND** every job `_smoke.yml` defines (the Linux and Windows standalone-install-smoke legs and the upgrade-continuity job) SHALL run against that branch's HEAD

#### Scenario: Re-dispatch on same branch cancels prior run
- **WHEN** an operator dispatches `ci-smoke.yml` on `feature/foo` while a prior run on the same branch is still in progress
- **THEN** the prior run SHALL be cancelled
- **AND** the new run SHALL proceed without contention

#### Scenario: ci-smoke does not publish
- **WHEN** the repo-lint test scans `ci-smoke.yml`
- **THEN** the test SHALL fail if any publishing or release-creating action is present

### Requirement: Release-gate runs lint+test+build and smoke before publish
The `publish.yml` workflow SHALL define a `release-gate` aggregate composed of two parallel jobs:
1. `ci-checks`: runs `pnpm install --frozen-lockfile && pnpm run lint && pnpm test && pnpm run build` on `ubuntu-latest` with Node.js 26. This is the full unit suite except the budget lane; unlike `ci.yml`, it applies no affected-test selection. It SHALL NOT run the budget lane defined by change `stabilize-blocking-test-lanes`: the `*.budget.test.*` files, which a vitest run collects only when `RUN_BUDGET_TESTS=1`. Plain `pnpm test` does not collect them. Plain `pnpm test` also skips slow-tier files (`scripts/test-selection/slow-tier.json`) unless `RUN_SLOW_TESTS=1`, so the `ci-checks` test step SHALL set `RUN_SLOW_TESTS: "1"` in its step `env`; its failed-test retry inherits it. A wall-clock or memory assertion that is not in a budget file still runs in `ci-checks`. `RUN_BUDGET_TESTS` and `test:budget` SHALL NOT appear outside full-line `#` comments in `publish.yml`, in any reusable workflow it calls through a local `uses:`, or in a root `package.json` script that those workflows run, directly or through `npm run`. Of the repo's scripts, configs and workflows, only the root `test:budget` script sets `RUN_BUDGET_TESTS` (change `stabilize-blocking-test-lanes`), so keeping both names off the release path keeps the lane off it.
2. `smoke`: invokes `_smoke.yml` via `uses: ./.github/workflows/_smoke.yml` with `ref: ${{ needs.resolve.outputs.ref }}`.

Both jobs SHALL declare `needs: [resolve]` so they fan out in parallel after version resolution. The `publish` job SHALL declare `needs: [resolve, ci-checks, smoke, tag-and-push]`. The `tag-and-push` `needs:` entry SHALL be tolerated when skipped (tag-push entry) through an explicit `if:` on the `publish` job that accepts a `skipped` `tag-and-push` result while still requiring the gate jobs to succeed (a skipped `needs:` blocks a dependent job that has no explicit `if:`).

#### Scenario: Release-gate fans out in parallel
- **WHEN** the publish workflow runs (either trigger)
- **THEN** `ci-checks` and `smoke` SHALL start in parallel after `resolve` completes
- **AND** neither SHALL declare `needs:` on the other

#### Scenario: ci-checks mirrors PR CI
- **WHEN** the `ci-checks` job runs as part of `release-gate`
- **THEN** it SHALL execute `pnpm install --frozen-lockfile`, `pnpm run lint`, `pnpm test`, `pnpm run build` in that order on Node.js 26 / `ubuntu-latest`
- **AND** `pnpm test` SHALL run the full suite except the budget lane, with no affected-test selection
- **AND** every slow-tier file SHALL be collected, because the test step sets `RUN_SLOW_TESTS: "1"`

#### Scenario: ci-checks does not run the budget lane
- **WHEN** the `ci-checks` job runs `pnpm test` with `RUN_BUDGET_TESTS` unset
- **THEN** no `*.budget.test.*` file SHALL be collected, and none of its code SHALL run
- **AND** cases gated on other variables that `pnpm test` does not set (for example `RUN_CI_SCENARIOS`) SHALL be skipped exactly as before this change

#### Scenario: smoke calls reusable workflow with resolved ref
- **WHEN** the `smoke` job runs as part of `release-gate`
- **THEN** it SHALL be a `uses: ./.github/workflows/_smoke.yml` reference
- **AND** SHALL pass `ref: ${{ needs.resolve.outputs.ref }}` (the sha for tag-push entry, or the branch HEAD sha at resolve time for workflow_dispatch entry)

#### Scenario: Publish job depends on both gate sub-jobs
- **WHEN** the publish workflow is parsed
- **THEN** the `publish` job's `needs:` array SHALL contain both `ci-checks` and `smoke` (or a single aggregate `release-gate` if implemented that way)
- **AND** if either sub-job fails, the `publish` job SHALL be skipped, not run

### Requirement: Repo-lint pins the release-gate contract
The `packages/shared/src/__tests__/publish-workflow-contract.test.ts` test SHALL be extended to assert the release-gate shape so that the gate cannot silently disappear in a future workflow edit. The test SHALL parse `publish.yml` and assert:
1. A `resolve` job exists with `outputs.ref` declared.
2. A `ci-checks` job exists with `needs: [resolve]` and runs `pnpm run lint`, `pnpm test`, `pnpm run build`.
3. A `smoke` job exists with `needs: [resolve]` and is a `uses: ./.github/workflows/_smoke.yml` reference passing `ref: ${{ needs.resolve.outputs.ref }}`.
4. A `tag-and-push` job exists with `if: github.event_name == 'workflow_dispatch'`.
5. The `publish` job's `needs:` array contains all of: `resolve`, `ci-checks`, `smoke`, `tag-and-push`.
6. Neither `publish.yml` nor any reusable workflow it calls through a local `uses:` (found by parsing `publish.yml`) contains `RUN_BUDGET_TESTS` or `test:budget` outside full-line `#` comments, and no root `package.json` script that those files run contains either. The scripts are the root scripts named by `pnpm test`, `pnpm run <name>` or `npm run <name>` in those files, followed through `npm run <name>` inside root scripts, plus the root `postinstall`; a name that is not a root script, and a call with `--workspace`, is not followed (today `test`, `test:parallel`, `test:real-process`, `lint`, `build` and `postinstall`).

#### Scenario: Test fails when release-gate job is removed
- **WHEN** a contributor removes the `ci-checks` or `smoke` job from `publish.yml`
- **THEN** `npm test` SHALL fail with a message identifying the missing job and citing change `gate-publish-on-smoke-and-tests`

#### Scenario: Test fails when publish.needs omits a gate sub-job
- **WHEN** a contributor removes `ci-checks` or `smoke` from the `publish` job's `needs:` array
- **THEN** `npm test` SHALL fail with a message identifying the broken `needs:` contract and citing this change

#### Scenario: Test fails when tag-and-push loses its workflow_dispatch guard
- **WHEN** a contributor removes the `if: github.event_name == 'workflow_dispatch'` condition from `tag-and-push`
- **THEN** `npm test` SHALL fail because removing the guard would cause tag-push entry to attempt a second tag-and-commit on top of the human-pushed tag

#### Scenario: Test fails when the release path enables the budget lane
- **WHEN** a contributor sets `RUN_BUDGET_TESTS` or calls `test:budget` anywhere in `publish.yml`, in a reusable workflow it calls (today `_smoke.yml` or `_electron-build.yml`), or in a root script those workflows run (today `test`, `test:parallel`, `test:real-process`, `lint`, `build` or `postinstall`)
- **THEN** `npm test` SHALL fail with a message naming `RUN_BUDGET_TESTS` and the file, and citing change `schedule-release-rehearsal`

#### Scenario: Test passes on the corrected workflow
- **WHEN** all six contract clauses above are satisfied
- **THEN** `npm test` SHALL pass without warnings related to the release-gate contract

### Requirement: Production tags publish GitHub Releases (not draft)

The publish workflow SHALL classify version tags by shape and SHALL publish (not draft) GitHub Releases for production tags. A production tag matches the anchored regular expression `^v\d+\.\d+\.\d+$`. Any tag containing a hyphen-separated suffix (`-alpha.N`, `-beta.N`, `-rc.N`, etc.) is a pre-release tag and SHALL still create a draft so a maintainer can eyeball artifacts before flipping to published. `electron-updater` cannot resolve drafts via its default GitHub provider, so production releases MUST be published immediately for auto-update to function.

#### Scenario: Production tag publishes immediately

- **WHEN** a tag matching `^v\d+\.\d+\.\d+$` (for example `v1.2.3`) is pushed and the workflow's build and upload steps complete successfully
- **THEN** the GitHub Release SHALL be created with `draft: false` and `prerelease: false`
- **AND** `electron-updater` clients SHALL be able to resolve the release via the default GitHub provider

#### Scenario: Pre-release tag creates a draft

- **WHEN** a tag matching `^v\d+\.\d+\.\d+-[a-z]+(\.\d+)?$` (for example `v1.2.3-rc.1`) is pushed
- **THEN** the GitHub Release SHALL be created with `draft: true`
- **AND** the maintainer SHALL be able to flip the release to published manually after review

#### Scenario: Release-cut skill no longer assumes draft for production cuts

- **WHEN** a maintainer cuts a production release using the `release-cut` skill
- **THEN** the skill SHALL document that the resulting GitHub Release will be published (not drafted)
- **AND** any "edit the draft before publishing" affordance SHALL be moved to the pre-release flow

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

#### Scenario: Merged Windows metadata is verified against the installers

- **GIVEN** the merged `latest.yml` and the downloaded Windows installers
- **WHEN** the `.exe` names in its `files[]` differ from the `PI-Dashboard-Setup-*.exe` files present, or an entry's `sha512` or `size` does not match its file, or the root `version` differs from the release version, or `files[]` is not x64-first, or the root `path`/`sha512` differ from the first entry
- **THEN** the `github-release` job SHALL exit non-zero before the upload step and SHALL NOT publish the GitHub Release

#### Scenario: All metadata uploaded in one release-creation step

- **WHEN** the workflow creates the GitHub Release
- **THEN** every artifact (installers + `latest*.yml`) SHALL be attached in a single atomic step
- **AND** no second-stage workflow run SHALL edit the release after creation

### Requirement: macOS signing secrets present for production tags

The publish workflow SHALL fail fast on any production tag if any of the macOS signing/notarisation secrets (`CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`) is missing or empty. Auto-update on macOS depends on signing; releasing an unsigned macOS DMG bricks the update channel for every existing macOS installation.

#### Scenario: Missing signing secret on production tag fails workflow

- **GIVEN** the workflow triggers on a tag matching `^v\d+\.\d+\.\d+$`
- **WHEN** any of the listed signing secrets is unset or empty
- **THEN** the workflow SHALL exit non-zero before producing any macOS artifact
- **AND** the failure message SHALL name the missing secret(s)

#### Scenario: Missing signing secret on pre-release tag is a warning, not failure

- **GIVEN** the workflow triggers on a tag matching `^v\d+\.\d+\.\d+-`
- **WHEN** any of the listed signing secrets is unset
- **THEN** the workflow SHALL emit a warning and SHALL produce an unsigned DMG
- **AND** the resulting draft release SHALL clearly mark the macOS DMG as not-update-eligible

### Requirement: Nightly Knip pass reports, it does not gate

The whole-graph Knip scan SHALL run in the nightly workflow rather than the
per-PR `ci.yml`, so its runtime never sits on the PR path. Nightly runs after
merge and therefore SHALL be described as detection, not prevention; the
preventive gate lives in the `ship-it` enforcer step under `code-quality-loop`.

#### Scenario: Nightly runs Knip

- **WHEN** the nightly workflow executes
- **THEN** a Knip job runs the whole-graph scan
- **AND** its per-class counts are recorded in the job output

#### Scenario: PR CI does not run Knip

- **WHEN** `ci.yml` executes for a pull request
- **THEN** no Knip job runs

#### Scenario: Nightly regression is visible

- **WHEN** the nightly Knip job finds a class above its baseline
- **THEN** the job fails so the regression is visible in the nightly report
- **AND** the failure names the class and the delta

### Requirement: The Docker harness analyses the same tree

The Docker harness SHALL run the Knip pass over the same module graph the host
analyses. The image is otherwise a runtime-only subset, and a scan over a subset
silently reports fewer findings — measured, the unmodified image reported 13
unused files and 233 unused exports against the host's 10 and 227.

#### Scenario: The image carries every analysed tree

- **WHEN** the harness image is built
- **THEN** it contains `knip.json`, `knip-baseline.json`, `playwright.config.ts`,
  `.github/workflows`, `tests/`, `qa/`, `public/`, and `.pi/skills`
- **AND** it does NOT contain `.pi/settings.json`, which pins a host absolute
  path for its extension packages

#### Scenario: Harness and host agree on unused files

- **WHEN** the Knip pass is invoked inside the Docker harness
- **THEN** the set of unused files it reports equals the host's set exactly
- **AND** the ratchet passes inside the container

#### Scenario: Cross-environment scalar equality is not required

- **WHEN** comparing per-class counts between host and container
- **THEN** the `types` class MAY differ by a small margin attributable to the
  environment rather than the tree (measured: exactly one, with identical file
  hashes, identical TypeScript and `@types/react`, and each environment
  internally deterministic)
- **AND** the gate SHALL NOT assert exact scalar equality across environments,
  because that is not a property Knip has

### Requirement: CI gates OpenSpec main-spec integrity

The `ci` job in `.github/workflows/ci.yml` SHALL run
`openspec validate --specs --no-interactive` and SHALL fail the workflow when any
main spec under `openspec/specs/**` is invalid.

The repo already gates the openspec **version** (`scripts/verify-release-deps.mjs`)
but has never gated spec **content**. In that blind spot 80 of 546 main specs
drifted into unparseable states, hiding 384 requirement blocks. This gate closes
the loop: a change that archives into a corrupt main spec fails on `develop`
instead of accumulating undetected.

The gate SHALL be reproducible locally via an `npm run spec:validate` script
invoking the same command, so a contributor can reproduce a CI failure without
reading the workflow.

#### Scenario: Corrupt main spec fails CI

- **WHEN** a push or pull request targeting `develop` contains a main spec with a
  delta header, a missing `## Purpose`, or a missing `## Requirements`
- **THEN** the `ci` job SHALL fail
- **AND** the failure SHALL name the offending capability

#### Scenario: Clean spec tree passes

- **WHEN** every spec under `openspec/specs/**` satisfies the structural contract
- **THEN** the spec-integrity step SHALL exit zero and SHALL NOT block the PR

#### Scenario: Gate is reproducible locally

- **WHEN** a contributor runs `npm run spec:validate`
- **THEN** it SHALL invoke `openspec validate --specs --no-interactive`
- **AND** SHALL produce the same pass/fail verdict as CI

#### Scenario: Gate runs on the existing ci job

- **WHEN** `ci.yml` is inspected
- **THEN** the spec-integrity step SHALL live in the existing `ci` job rather
  than a new job, reusing its checkout and `pnpm install --frozen-lockfile`
- **AND** SHALL NOT add a separate required status check

### Requirement: The marketing site stays dependency-free

`site/` is a hand-written static page with a zero-dependency manifest: its
build (`node site/build.mjs`) is a copy + reference check, and the deploy
workflow runs no install step for the site itself — the root
`pnpm install --frozen-lockfile` in the deploy serves the neutral shell,
not the site. The Astro-era `site/package-lock.json` and its `npm ci`
drift failure class were deleted with the framework.

The site manifest SHALL declare no `dependencies`, `devDependencies`, or
`optionalDependencies`. Reintroducing one is permitted only as a complete
change: the dependency edit, an install strategy for the deploy workflow,
and a lockfile-drift guard MUST land in the same change. A bare manifest
edit that adds a dependency without that machinery is invalid.

#### Scenario: Site manifest declares no dependencies

- **GIVEN** `site/package.json`
- **WHEN** its dependency maps are inspected
- **THEN** `dependencies`, `devDependencies`, and `optionalDependencies`
  are all absent or empty

#### Scenario: Deploy workflow runs no site install

- **GIVEN** `.github/workflows/deploy-site.yml`
- **WHEN** its steps are inspected
- **THEN** no step runs an install scoped to the site (`npm ci`,
  `npm install`) and no step references a site lockfile
- **AND** the root `pnpm install --frozen-lockfile` remains, serving the
  neutral shell (already pinned by `pnpm-migration-contract.test.ts` X6)

### Requirement: CI uploads the vitest JSON report on every run
Every `ci.yml` and `nightly-tests.yml` job that runs vitest SHALL produce a vitest JSON report and SHALL upload it as a workflow artifact on success and on failure. This covers each unit shard, the real-process job, the packaging-scenarios job, and the nightly budget job. Artifact names SHALL be unique per job and shard, so a failed or retried timing test is attributable from the run page without log mining. A job that was cancelled before vitest wrote a report MAY upload nothing. A consumer SHALL report any job that the selection expected to run tests and that uploaded no report as having no report, and SHALL NOT treat it as passing. A shard with no assigned files is not expected to upload a report.

In `nightly-tests.yml`, a job rerun in a later attempt SHALL replace its earlier artifact of the same name, so the report reflects the latest attempt. The first attempt's failing tests SHALL survive in a separate attempt summary artifact.

#### Scenario: Artifact present on a red run
- **WHEN** a unit shard fails in CI
- **THEN** an artifact containing that shard's vitest JSON report SHALL be attached to the run

#### Scenario: Artifact present on a green run
- **WHEN** a unit shard passes in CI
- **THEN** the same per-shard artifact SHALL be attached

#### Scenario: Shard artifacts do not collide
- **WHEN** several unit shards run in one workflow run
- **THEN** each SHALL upload under a distinct artifact name and all SHALL be present

#### Scenario: Budget job uploads its report
- **WHEN** the nightly budget job runs, green or red
- **THEN** a `vitest-report-budget` artifact SHALL be attached to the run

#### Scenario: A rerun replaces the shard artifact
- **WHEN** nightly unit shard 2 fails on the first attempt and is rerun
- **THEN** the run SHALL hold one `vitest-report-unit-2` artifact, from the rerun
- **AND** the first attempt's failing tests SHALL remain readable from the attempt summary artifact

### Requirement: Sharded browser-E2E workflow runs on schedule, dispatch, and label

The project SHALL have a GitHub Actions workflow (`.github/workflows/ci-e2e-browser.yml`) that runs the `tests/e2e/` browser suite against the Docker harness on: `workflow_dispatch`; a nightly `schedule`; and `pull_request` targeting `develop` only when the PR carries the `e2e-browser` label. The workflow SHALL split the suite into a fixed number of shards, each shard on its own runner booting its own harness in managed mode, with a per-job time limit. Each shard SHALL upload a blob report and a final job SHALL merge them into one HTML report artifact. The workflow SHALL additionally carry a separate variant-harness leg on its own runner for any spec whose required harness environment cannot be a shared default, so such a spec is not silently skipped in every shard. The workflow SHALL be advisory: it SHALL NOT be a required status check, and the label-triggered PR run SHALL be `continue-on-error`. Concurrency SHALL be grouped per ref with in-progress runs cancelled.

#### Scenario: Nightly run shards the suite
- **WHEN** the schedule fires on `develop`
- **THEN** N shard jobs SHALL run in parallel, each invoking `playwright test --shard=<i>/<N>`
- **AND** each job SHALL boot its harness with `docker/test-up.sh` and tear it down with `docker/test-down.sh` regardless of outcome

#### Scenario: Unlabelled PR does not run the suite
- **WHEN** a pull request without the `e2e-browser` label is opened against `develop`
- **THEN** no `ci-e2e-browser` job SHALL run

#### Scenario: Labelled PR runs advisory
- **WHEN** the `e2e-browser` label is added to a pull request
- **THEN** the workflow SHALL run and a red shard SHALL NOT block the merge

#### Scenario: Merged report is published
- **WHEN** every shard job completes
- **THEN** one artifact SHALL contain the merged HTML report covering every shard

#### Scenario: Variant-harness spec runs on its own leg
- **WHEN** a spec is gated on a harness environment that cannot be the shared default
- **THEN** a dedicated job SHALL boot the harness with that environment and run the spec
- **AND** the spec SHALL NOT be left skipped in every shard

### Requirement: Repo-lint pins the browser-E2E workflow contract

A repo-lint test SHALL assert that `ci-e2e-browser.yml` declares the three triggers, the label gate, per-job `timeout-minutes`, a shard matrix whose size equals the `--shard` denominator in the run step, the always-teardown step, and no `push` trigger, so the cadence cannot drift silently.

#### Scenario: Removing the always-teardown step fails lint
- **WHEN** the `if: always()` teardown step is removed
- **THEN** the repo-lint test SHALL fail naming the workflow

### Requirement: Workflow build tools are declared dependencies

Every external Node.js package referenced from `.github/workflows/*.yml` — including but not limited to packages loaded via `node --import <pkg>`, `node --loader <pkg>`, `NODE_OPTIONS='--import <pkg>'`, or `npx <pkg>` — SHALL be declared in a workspace `package.json` (root or sub-package) so that `npm ci` resolves it. The publish workflow SHALL NOT rely on globally-installed packages on the GitHub Actions runner, except for the runner's preinstalled toolchain (Node.js, npm, git).

This requirement closes a class of "works on my machine" CI failures where a developer has the tool installed globally but the runner does not.

#### Scenario: New build-tool added in a future change
- **WHEN** a future workflow step is added that invokes `node --import <new-pkg>` or `npx <new-pkg>`
- **THEN** the change proposal SHALL also add `<new-pkg>` to a workspace `package.json`
- **AND** the change SHALL regenerate `package-lock.json` in the same commit

#### Scenario: Repo-lint enforcement (optional, future)
- **WHEN** a maintainer wants to enforce this requirement automatically
- **THEN** a repo-lint test MAY be added under `packages/shared/src/__tests__/` that greps `.github/workflows/*.yml` for `--import <pkg>` / `npx <pkg>` tokens and asserts each `<pkg>` resolves from the workspace root
- **AND** absence of such a lint SHALL NOT be a blocker for this change

### Requirement: Workflows declare explicit least-privilege token permissions

Every workflow under `.github/workflows/` SHALL declare the `GITHUB_TOKEN` permissions of every job explicitly. Either the workflow declares a top-level `permissions:` block, or every job in it declares a job-level `permissions:` block. No job SHALL run on the repository-default token scope.

The workflows that had no top-level `permissions:` block (`publish.yml`, `_electron-build.yml`, `_smoke.yml`, `ci-electron.yml`, `ci-smoke.yml`, `ci-e2e-electron.yml`, `ci-gateway-platform.yml`) SHALL each declare a top-level `permissions: contents: read`. Their existing job-level blocks SHALL remain unchanged, and a job that needs more than read SHALL declare it in a job-level block.

#### Scenario: Job on the default token fails repo-lint

- **WHEN** a workflow file has no top-level `permissions:` and at least one of its jobs has no job-level `permissions:`
- **THEN** the workflow-token-cache contract test SHALL fail, naming the workflow file and the job

#### Scenario: Newly scoped workflows default to read

- **WHEN** the contract test parses any of the seven listed workflows
- **THEN** its top-level `permissions` SHALL equal exactly `{contents: read}`, or the test SHALL fail naming the workflow

#### Scenario: Jobs that need write keep it via a job-level block

- **WHEN** `publish.yml` runs with a top-level `permissions: contents: read`
- **THEN** `tag-and-push`, `publish`, `github-release` and `runtime-release-assert` SHALL still run with `contents: write` from their job-level blocks
- **AND** `publish` SHALL still hold `id-token: write`, and `site-redeploy` SHALL still hold `actions: write`

### Requirement: Release-privileged jobs do not restore a dependency cache

A job's **effective permissions** are its job-level `permissions:`, else the workflow's top-level block; `write-all` counts as write on every scope. For a reusable callee they are the calling job's, evaluated per call site.

A job in any workflow, reusable callees included, is **release-privileged** when any of the following holds:

- its effective permissions grant `write` on any scope, or `id-token: write`;
- it can see a non-`GITHUB_TOKEN` secret: it references such a secret, it is a reusable-workflow call that passes `secrets:` (a mapping or `inherit`), or it declares an `environment:`;
- its output is attached to a release. Today: `publish.yml` `runtime-asset`, `publish.yml` `electron` and `jolteon-runtime.yml` `build`.

Today this classifies these `publish.yml` jobs: `tag-and-push`, `publish`, `github-release`, `runtime-release-assert`, `site-redeploy`, `discord-announce`, `runtime-asset` and `electron`; and `jolteon-runtime.yml` `build` and `publish`.

A release-privileged job SHALL NOT restore a cache. It SHALL NOT use any `actions/cache` action (cache, restore or save). None of its steps SHALL carry a non-empty value under a cache-enabling key — `cache`, `enable-cache`, `bundler-cache`, `cache-from`, `cache-to` — and expressions count as non-empty. Its dependency installs SHALL resolve from the registry; lockfile-only regeneration, which imports nothing from a store, remains allowed.

`_electron-build.yml` is the single exception. Every step there that carries a non-empty `cache` SHALL gate it on the `use_dependency_cache` input, so that caching is disabled unless the input is `true`. Such a gated step is exempt from the no-cache rule. In exchange:

- every release-privileged caller of `_electron-build.yml` SHALL pass the boolean `use_dependency_cache: false`;
- the input's default SHALL be `false`;
- `ci-electron.yml` and `nightly.yml` SHALL pass the boolean `true`.

In `publish.yml`, no job outside the ships-in-release list, and no reusable workflow called by one, SHALL upload an artifact whose name starts with `electron-`.

#### Scenario: Release job re-enabling the pnpm cache fails repo-lint

- **WHEN** `publish.yml` `publish` or `tag-and-push`, or the `_runtime-asset.yml` callee of `publish.yml` `runtime-asset`, has an `actions/setup-node` step with a non-empty `with.cache`
- **THEN** the workflow-token-cache contract test SHALL fail, naming the workflow, the job and the step

#### Scenario: A new write-scoped job with actions/cache fails repo-lint

- **WHEN** any workflow gains a job whose effective permissions include a `write` scope (including `write-all`), and that job uses `actions/cache`
- **THEN** the workflow-token-cache contract test SHALL fail

#### Scenario: Secrets in a cached job fail repo-lint

- **WHEN** a job references a non-`GITHUB_TOKEN` secret, or declares an `environment:`, and also restores a cache outside the `_electron-build.yml` gated exception
- **THEN** the workflow-token-cache contract test SHALL fail

#### Scenario: Release electron build must opt out of the dependency cache

- **WHEN** a release-privileged caller of `_electron-build.yml` (for example `publish.yml` `electron`, or any caller passing `secrets:`) omits `use_dependency_cache`, or passes anything other than the boolean `false`
- **THEN** the workflow-token-cache contract test SHALL fail

#### Scenario: Callee cache must stay input-gated and default closed

- **WHEN** a step in `_electron-build.yml` carries a non-empty `cache` not gated on `inputs.use_dependency_cache` (for example a literal `cache: pnpm`), or the input's default is not `false`
- **THEN** the workflow-token-cache contract test SHALL fail

#### Scenario: Dev callers keep the cache path exercised

- **WHEN** `ci-electron.yml` `build` or `nightly.yml` `electron` stops passing the boolean `use_dependency_cache: true`
- **THEN** the workflow-token-cache contract test SHALL fail

#### Scenario: Non-shipping job uploading a release-glob artifact fails repo-lint

- **WHEN** a `publish.yml` job outside the ships-in-release list, or `_smoke.yml`, uploads an artifact whose name starts with `electron-`
- **THEN** the workflow-token-cache contract test SHALL fail, naming the job and the ships-in-release list

#### Scenario: Unprivileged non-release jobs keep their cache

- **WHEN** read-only jobs restore the pnpm cache: `publish.yml` `ci-checks`, `publish.yml` `smoke` (`_smoke.yml`), `ci.yml` jobs, or the `ci-electron.yml` / `nightly.yml` calls to `_electron-build.yml` with `use_dependency_cache: true`
- **THEN** the workflow-token-cache contract test SHALL pass

#### Scenario: Jolteon build job restoring a cache fails repo-lint

- **WHEN** `jolteon-runtime.yml` `build` has a step with a non-empty `cache` key or uses `actions/cache` (for example a cargo registry cache)
- **THEN** the workflow-token-cache contract test SHALL fail, naming the workflow, the job and the step

### Requirement: The pi-requiring browser-E2E configurations each have a variant leg

`.github/workflows/ci-e2e-browser.yml` SHALL carry two variant-harness jobs, `e2e-team` and `e2e-identity-matrix`, that run the team configuration (`playwright.team.config.ts`) and the identity-matrix configuration (`playwright.identity-matrix.config.ts`) respectively. Each job SHALL use the shard matrix's job-level gate and its `continue-on-error` expression verbatim, so it runs exactly when the shard matrix runs and is advisory exactly where the shard matrix is; this requirement adds no trigger to the workflow. Each job SHALL install the `pi` CLI at the exact version the Docker harness image (`docker/Dockerfile`) pins — the single source of truth, not the package manifests' compatibility floor — rather than a floating latest. Each job SHALL build what its configuration needs before running specs, as explicit workflow steps rather than relying on package-manager pre-scripts: the web client for both, and additionally the team app for the team configuration. Each job SHALL run Playwright with an HTML reporter and upload that report as its own artifact (`playwright-report-team`, `playwright-report-identity-matrix`) on every outcome, including failure; the variant legs SHALL NOT be added to the merged shard report (`merge-report` keeps depending on the shard matrix and the browser-relay leg only), so a variant leg cannot break the merge.

A repo-lint test SHALL assert that both jobs exist, carry the shard matrix's gate and `continue-on-error` expression, install `pi` at the Dockerfile's pinned version, run their build steps before the Playwright step, upload their own HTML report, and declare `timeout-minutes`, so removing or weakening a leg is a lint failure rather than a silent coverage loss.

#### Scenario: The pi-requiring configurations each have a leg
- **WHEN** the shard matrix of the browser-E2E workflow runs
- **THEN** one job SHALL run the team configuration and one job SHALL run the identity-matrix configuration
- **AND** each SHALL install the `pi` CLI and build its prerequisites before running specs

#### Scenario: A red variant leg on a labelled PR does not block the merge
- **WHEN** a variant leg fails on a pull-request run
- **THEN** the job SHALL be `continue-on-error` on that run, as the shard matrix is

#### Scenario: The pi version is pinned to the harness image
- **WHEN** a `pi`-installing leg resolves the version to install
- **THEN** it SHALL use the version `docker/Dockerfile` pins
- **AND** the repo-lint test SHALL fail when the workflow literal and the Dockerfile literal differ

#### Scenario: Each variant leg publishes its own report
- **WHEN** a variant leg finishes, pass or fail
- **THEN** its HTML report SHALL be uploaded under its own artifact name
- **AND** the merged shard report job SHALL NOT depend on the variant legs

#### Scenario: Removing a variant leg fails lint
- **WHEN** the `e2e-team` or `e2e-identity-matrix` job is deleted from the workflow
- **THEN** the repo-lint test SHALL fail naming the missing job id

### Requirement: CI and publish workflows run on the supported Node line
Every GitHub Actions workflow that sets up Node.js SHALL set up Node.js 26 with
`actions/setup-node`, including the publish legs pinned to the Electron bundled Node major (which
moves to 26 with `BUNDLED_NODE_VERSION`) and the marketing-site workflows (`deploy-site.yml`
installs the root workspace, whose `engines.node` requires 26).

#### Scenario: Node 26 used in CI
- **WHEN** the CI workflow runs
- **THEN** it SHALL set up Node.js 26 using `actions/setup-node`

#### Scenario: No workflow sets up a refused Node line
- **WHEN** the repo-lint scans `.github/workflows/*.yml` for `node-version:` values
- **THEN** every value SHALL be `26` (or a `26.x` version)

### Requirement: Published packages carry no remote-tarball or git dependencies

No non-private workspace `package.json` SHALL declare a dependency (in `dependencies`, `devDependencies`,
`optionalDependencies` or `peerDependencies`) whose spec is an `http(s):` tarball URL, a `git:`/`git+…` URL, a
`github:`/`gitlab:`/`bitbucket:` reference, or a `user/repo` shorthand. `scripts/verify-release-deps.mjs` SHALL enforce
this offline in CI and the release workflow. Third-party code available only outside the registry SHALL be vendored
into the owning package with a `PROVENANCE.json` whose per-file sha512 digests are verified in CI.

#### Scenario: Remote tarball dependency is added

- **WHEN** a workspace `package.json` gains `"xlsx": "https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz"`
- **THEN** `verify-release-deps.mjs` exits non-zero naming the package, the dependency and the spec

#### Scenario: Vendored file is edited

- **WHEN** `packages/server/vendor/xlsx/xlsx.mjs` differs from the digest in `PROVENANCE.json`
- **THEN** `check-advisory-triage.mjs --xlsx` exits non-zero naming the file

### Requirement: Packed install succeeds under npm 12 defaults

The reusable smoke workflow `_smoke.yml` SHALL include a job that installs npm 12, asserts
`npm config get allow-remote` is `none`, and runs the standalone packed-tarball install smoke without overriding
`allow-remote` or `allow-git`. The job SHALL be part of the release gate that `publish.yml` consumes.

#### Scenario: Install on npm 12 defaults

- **WHEN** the packed workspace tarballs are installed with `allow-remote=none`
- **THEN** the install completes without `EALLOWREMOTE` and pi-dashboard bootstrap reaches ready

#### Scenario: Separately published package depends on a sibling not yet on npm

- **WHEN** a non-private package outside the root dependency closure depends on another such workspace package whose version is not on the npm registry
- **THEN** the smoke SHALL install that dependency from its packed tarball, because the same release publishes it
- **AND** a dependency on a private workspace package SHALL NOT be supplied from a tarball

### Requirement: Release runtime assets are built by one reusable workflow

The repository SHALL define the per-platform runtime-asset build once, in `.github/workflows/_runtime-asset.yml` (`on: workflow_call`, top-level `permissions: contents: read`, inputs `ref`, `version` and `registry_url`, the last defaulting to empty). Its single matrix SHALL list exactly the `{platform, arch}` pairs of `RUNTIME_ASSET_TARGETS`, each on a native runner. No step SHALL carry a cache-enabling key. This covers the dashboard runtime asset only. Third-party tool archives built by `jolteon-runtime.yml` follow their own requirement.

#### Scenario: Each target runs on its native runner
- **WHEN** `_runtime-asset.yml` is read
- **THEN** darwin-arm64 SHALL run on `macos-latest`, darwin-x64 on `macos-15-intel`, linux-x64 on `ubuntu-latest`, linux-arm64 on `ubuntu-24.04-arm` and win32-x64 on `windows-latest`

#### Scenario: Matrix drift from RUNTIME_ASSET_TARGETS fails repo-lint
- **WHEN** a `{platform, arch}` pair is added to or removed from `_runtime-asset.yml` without the same edit to `RUNTIME_ASSET_TARGETS`
- **THEN** `scripts/__tests__/runtime-release.test.mjs` SHALL fail

#### Scenario: A cache in the callee fails repo-lint
- **WHEN** any `_runtime-asset.yml` step carries `cache`, `enable-cache`, `bundler-cache`, `cache-from` or `cache-to`, or uses `actions/cache`
- **THEN** the workflow contract tests SHALL fail naming the step

#### Scenario: Retired runner label
- **WHEN** a non-comment line of `_runtime-asset.yml`, `_electron-build.yml` or `publish.yml` names `macos-14`
- **THEN** `publish-workflow-contract.test.ts` SHALL fail naming the file and line

### Requirement: The runtime-asset callee runs the release steps in both modes

Every `_runtime-asset.yml` leg SHALL build its asset on a pristine checkout of `ref`: `pnpm install --frozen-lockfile --ignore-scripts`, then `node --import tsx scripts/build-runtime-asset.mjs --version <version> --out dist-runtime` with `MACOSX_DEPLOYMENT_TARGET=13.0`, in release mode (empty `registry_url`) and rehearsal mode alike.

#### Scenario: Release mode uploads the asset
- **WHEN** `registry_url` is empty
- **THEN** the leg SHALL upload `dist-runtime/*` as `electron-runtime-<platform>-<arch>` with `if-no-files-found: error`

#### Scenario: Rehearsal mode publishes first, from a separate checkout
- **WHEN** `registry_url` is non-empty
- **THEN** the leg SHALL publish the workspaces with `NIGHTLY_VERSION` = `version` to `registry_url` from a second checkout, then set `npm_config_registry` to `registry_url` only after the pristine-tree install, and build there

#### Scenario: Rehearsal mode cannot upload
- **WHEN** the callee's upload step `if:` is anything other than `inputs.registry_url == ''`
- **THEN** the nightly workflow contract test SHALL fail naming the step

#### Scenario: No shell override and no soft failure
- **WHEN** any `_runtime-asset.yml` step carries a `shell:` key or `continue-on-error`
- **THEN** the nightly workflow contract test SHALL fail naming the step

#### Scenario: Release mode keeps its timeout
- **WHEN** the callee job's `timeout-minutes` is anything other than `${{ inputs.registry_url != '' && 60 || 45 }}`
- **THEN** `publish-workflow-contract.test.ts` SHALL fail

#### Scenario: Install flags are pinned
- **WHEN** the pristine-tree install drops `--frozen-lockfile` or `--ignore-scripts`, or the build step stops running `scripts/build-runtime-asset.mjs --version ${{ inputs.version }} --out dist-runtime`
- **THEN** `publish-workflow-contract.test.ts` SHALL fail

### Requirement: The release calls the runtime-asset callee in release mode

`publish.yml` `runtime-asset` SHALL call `_runtime-asset.yml` with `needs` including `publish`, `ref` = the resolved tag, `version` = the resolved version and no `registry_url`. `github-release` SHALL keep waiting for `runtime-asset` success.

#### Scenario: Release call keeps the release shape
- **WHEN** `publish.yml` `runtime-asset` stops calling `_runtime-asset.yml`, drops `publish` from `needs`, passes a `registry_url`, or passes a `ref` other than `${{ needs.resolve.outputs.tag }}` or a `version` other than `${{ needs.resolve.outputs.version }}`
- **THEN** `publish-workflow-contract.test.ts` SHALL fail naming the job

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

### Requirement: Jolteon runtime archives are built and published by a manual workflow
`.github/workflows/jolteon-runtime.yml` SHALL run only on `workflow_dispatch`, with no input. The upstream commit SHALL be a literal full 40-hex SHA in the workflow file (`env.UPSTREAM_SHA`, equal to the upstream checkout `ref`), so it changes only through a reviewed commit. It SHALL be checked before the upstream checkout. The `build` matrix SHALL equal `RUNTIME_ASSET_TARGETS` on the same native runners as `_runtime-asset.yml`, with top-level `contents: read`. Linux targets SHALL be static musl builds. No step SHALL use `shell:`.

#### Scenario: Matrix drift fails repo-lint
- **WHEN** a `{platform, arch}` pair differs between `jolteon-runtime.yml` and `RUNTIME_ASSET_TARGETS`
- **THEN** the Jolteon workflow contract test SHALL fail

#### Scenario: Dispatch input or symbolic commit refused
- **WHEN** the workflow declares a dispatch input, or its upstream commit is not one literal 40-hex SHA in both places
- **THEN** the Jolteon workflow contract test SHALL fail

### Requirement: The Jolteon release never becomes the latest release
The `publish` job (the only job with `contents: write`) SHALL re-verify each archive against its `.sha512` before upload. It SHALL publish them as GitHub Release `jolteon-runtime-<version>` (version `<upstream crate version>-g<sha7>`, no `+`) with `prerelease: true` and `make_latest: false`. It SHALL fail when that release already exists.

#### Scenario: Latest release unchanged
- **WHEN** the workflow publishes `jolteon-runtime-0.1.0-g211fdc4`
- **THEN** the repository's latest release is still the newest `v*` release

#### Scenario: Re-run does not overwrite
- **WHEN** the workflow is dispatched twice for the same upstream commit
- **THEN** the second `publish` job fails and the first release's assets are unchanged

### Requirement: The Windows pool job ends a hung test run itself
The `unit-windows` vitest step SHALL run under a deadline at least 10 minutes shorter than the job's `timeout-minutes`. Past the deadline the step SHALL print the running processes, kill the process tree it started and fail. Before the deadline the step SHALL keep the command's output and exit code. A leftover process SHALL NOT keep the step running after the command has ended.

#### Scenario: Hung run
- **WHEN** the test command is still running at the deadline
- **THEN** the output SHALL list the running processes
- **AND** the command and its descendants SHALL be killed
- **AND** the step SHALL exit with code 124

#### Scenario: Normal run
- **WHEN** the test command ends before the deadline with exit code 3
- **THEN** the step SHALL exit with code 3 and show the command's output

#### Scenario: Leftover process
- **WHEN** the command exits 0 and a process it started still holds the output open
- **THEN** the step SHALL end with exit code 0

### Requirement: Tests on the Windows pool kill only their own processes
A test helper that lists the descendants of a process SHALL count a process as a child only when it did not start before that parent, because Windows keeps the id of a dead parent and reuses process ids.

#### Scenario: Reused parent id
- **GIVEN** a running process whose recorded parent has exited
- **AND** a test process that later received the dead parent's id
- **WHEN** the descendants of the test process are listed
- **THEN** the older process SHALL NOT be listed
