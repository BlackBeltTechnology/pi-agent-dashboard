# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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

