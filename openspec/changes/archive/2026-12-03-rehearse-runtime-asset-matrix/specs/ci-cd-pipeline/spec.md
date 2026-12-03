## ADDED Requirements

### Requirement: Release runtime assets are built by one reusable workflow

The repository SHALL define the per-platform runtime-asset build once, in `.github/workflows/_runtime-asset.yml` (`on: workflow_call`, top-level `permissions: contents: read`, inputs `ref`, `version` and `registry_url`, the last defaulting to empty). Its single matrix SHALL list exactly the `{platform, arch}` pairs of `RUNTIME_ASSET_TARGETS`, each on a native runner. No step SHALL carry a cache-enabling key.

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

## MODIFIED Requirements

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

### Requirement: Release-privileged jobs do not restore a dependency cache

A job's **effective permissions** are its job-level `permissions:`, else the workflow's top-level block; `write-all` counts as write on every scope. For a reusable callee they are the calling job's, evaluated per call site.

A job in any workflow, reusable callees included, is **release-privileged** when any of the following holds:

- its effective permissions grant `write` on any scope, or `id-token: write`;
- it can see a non-`GITHUB_TOKEN` secret: it references such a secret, it is a reusable-workflow call that passes `secrets:` (a mapping or `inherit`), or it declares an `environment:`;
- its output is attached to a release. Today: `publish.yml` `runtime-asset` and `publish.yml` `electron`.

Today this classifies these `publish.yml` jobs: `tag-and-push`, `publish`, `github-release`, `runtime-release-assert`, `site-redeploy`, `discord-announce`, `runtime-asset` and `electron`.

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

### Requirement: Repo-lint test enforces the no-bash-on-Windows invariant
The repository SHALL contain an automated test (`packages/shared/src/__tests__/no-bash-on-windows.test.ts`) that parses the relevant workflow YAML files (at least `publish.yml`, `ci.yml`, `nightly-tests.yml`, `_smoke.yml`, `nightly.yml`, `_runtime-asset.yml` and `_electron-build.yml`) and fails when any step whose effective shell is bash is reachable on a Windows runner. A job is Windows-reachable when a block- or flow-style matrix entry has `platform: win32`, any matrix `os` value (entry or flow sequence) matches `windows-*`, `runs-on` names `windows-*`, `runs-on` reads a matrix key (`${{ matrix.<key> }}`) and any value of that key matches `windows-*`, or the matrix is an expression (for example `fromJSON(...)`), which counts as Windows-reachable. A step's effective shell is its own `shell:`, else the job's `defaults.run.shell`, else the workflow's. A step is any list item under `steps:`, named or not. An `include` entry merges only into the original axis combinations; otherwise it is a separate configuration (a later entry never overwrites an appended one). A step whose `if:` excludes every Windows configuration of its job is not reachable; an `if:` outside the recognised grammar (including an unparenthesized `!a == b`, which GitHub binds as `(!a) == b`) counts as reachable. The test SHALL run as part of `npm test` so a future workflow refactor cannot silently violate the invariant.

#### Scenario: Test fails when a Windows-reachable bash step is added
- **WHEN** a contributor adds a step with `shell: bash` and an `if:` filter that includes Windows variants (or no filter at all)
- **THEN** `npm test` SHALL fail with a message that names the step and cites change `eliminate-bash-on-windows-runners`

#### Scenario: Test passes when all bash steps are POSIX-gated
- **WHEN** every `shell: bash` step in the workflow is gated by an `if:` filter that excludes Windows
- **THEN** `npm test` SHALL pass without warnings related to the bash-on-Windows invariant

#### Scenario: Test ignores `ci.yml` steps that don't match a Windows matrix
- **WHEN** the CI workflow runs on `ubuntu-latest` only (no Windows matrix)
- **THEN** its `shell: bash` steps are NOT flagged because they are unreachable on Windows by definition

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
- **WHEN** the repo-lint scans `ci.yml` `blender-real`
- **THEN** it SHALL pass, because the job has no bash default and every step is node-native

### Requirement: Update-metadata files attached to GitHub Release

The publish workflow SHALL attach `latest.yml`, `latest-mac.yml`, and `latest-linux.yml` to the GitHub Release alongside the installer artifacts produced by the corresponding matrix variants. The metadata files SHALL be uploaded in the same `softprops/action-gh-release` invocation (or equivalent) as the installers so atomicity is preserved — partial uploads (installer present, metadata missing) SHALL fail the workflow.

#### Scenario: Workflow fails if metadata missing for a platform that produced an installer

- **GIVEN** the Windows matrix variant produced an NSIS `.exe`
- **WHEN** the upload step runs and `latest.yml` is not present in the artifacts directory
- **THEN** the workflow SHALL exit non-zero and SHALL NOT publish the release

#### Scenario: macOS metadata merges arm64 and x64 entries

- **GIVEN** both `macos-15-intel` (x64) and `macos-latest` (arm64) matrix variants completed
- **WHEN** the workflow uploads macOS artifacts
- **THEN** a single `latest-mac.yml` SHALL be uploaded whose `files[]` array references both DMGs

#### Scenario: All metadata uploaded in one release-creation step

- **WHEN** the workflow creates the GitHub Release
- **THEN** every artifact (installers + `latest*.yml`) SHALL be attached in a single atomic step
- **AND** no second-stage workflow run SHALL edit the release after creation
