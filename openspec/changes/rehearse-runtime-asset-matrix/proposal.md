# Proposal

## Why

The Windows `runtime-asset` leg of `publish.yml` has failed in real releases (`tar -czf` failure, `EXDEV: cross-device link not permitted`; v0.11.0 needed nine publish attempts). The job runs only on a tag, so its failures show up at release time. The nightly rehearsal (`schedule-release-rehearsal`) does not run this job.

A spike on 2026-11-30 showed that the rehearsal mechanism (loopback Verdaccio publish, then `build-runtime-asset.mjs` against it) works on all five targets (see `design.md`, Spike evidence). The spike ran single-tree and used the `macos-15` label, so the final layout and `macos-latest` are verified by a pre-merge dispatch (design D5). It also found that GitHub no longer schedules `macos-14`: "The configuration 'macos-14-arm64-us-default' is not supported". The develop nightly electron darwin-arm64 leg has been cancelled every night since 2026-11-24. `publish.yml` and `_electron-build.yml` still target `macos-14`, so the next tag would fail its darwin-arm64 electron and runtime-asset legs.

This change was split out of `schedule-release-rehearsal` (owner decision B2, split clause).

## What Changes

- **New reusable workflow `.github/workflows/_runtime-asset.yml`** (`on: workflow_call`). It holds the only copy of the runtime-asset matrix, which equals `RUNTIME_ASSET_TARGETS` (`scripts/lib/runtime-release.mjs`). Inputs are `ref`, `version` and `registry_url` (default empty). No step uses a dependency cache, in either mode.
  - **Release mode** (empty `registry_url`) runs the steps of today's release job: checkout, `pnpm install --frozen-lockfile --ignore-scripts` with no cache, `scripts/build-runtime-asset.mjs`, then upload as `electron-runtime-<platform>-<arch>`.
  - **Rehearsal mode** first publishes the nightly version to a loopback Verdaccio from a second checkout (`path: pub`). It then runs the same install and build on the pristine root checkout, with `npm_config_registry` pointing at the loopback registry, and does not upload. Both trees fetch from the network.
- **`publish.yml` `runtime-asset`** becomes a `uses:` call of the callee (`ref`/`version` from `resolve`, no `registry_url`). `needs`, `if`, `permissions` and the `github-release` gate are unchanged.
- **`nightly.yml` gets a new `runtime-asset` job.** It calls the callee with `ref: github.sha` and `registry_url: http://localhost:4873`. It needs only `resolve`, not `verify-publish`, and is added to `report.needs`.
- **Runner migration: `macos-14` → `macos-latest`** for darwin-arm64 in `_runtime-asset.yml` and `_electron-build.yml`. The electron floor guards (13.0) keep guarding the floating image. The asset build also exports `MACOSX_DEPLOYMENT_TARGET=13.0`.
- **Repo-lint**:
  - `no-bash-on-windows.test.ts` scans `nightly.yml` and `_runtime-asset.yml`. It also parses flow-style matrices and `os:` lists, and treats job- and workflow-level `defaults.run.shell` as the step's shell.
  - `workflow-token-cache-contract.test.ts` adds `_runtime-asset.yml` to its explicit-permissions list.
  - `runtime-release.test.mjs` pins the callee matrix to `RUNTIME_ASSET_TARGETS`.
  - `publish-workflow-contract.test.ts` pins the release call, the callee's install and build lines, the absence of a cache, and the absence of `macos-14`.
  - `nightly-workflow-contract.test.ts` pins the nightly call and the "no upload in rehearsal mode" rule.
- **Fix `_electron-build.yml` bash on Windows**: three single-command steps (`sync-versions`, `--lockfile-only`, `verify-lockfile-versions`) drop `shell: bash`. The lint now scans this file, and treats its `fromJSON` matrix as Windows-reachable.
- **Fix `ci.yml` `blender-real`**: the extended lint exposes it running `defaults: run: shell: bash` on windows-latest. Its steps become node-native (two small scripts in `scripts/`, one command per `run:`), and the bash default is dropped.
- **Docs**: `docs/release-process.md` and `.pi/skills/ci-troubleshoot/references/release-pipeline.md` now list the Windows `tar` path as covered by the nightly. The `EXDEV` copy fallback stays listed as not exercised (the spike never hit a cross-device rename), together with the other stated gaps. Every non-archived page that lists the darwin-arm64 runner names `macos-latest`. Archived material, such as `docs/qa/archived-proposal-smoke-inventory.md` and `openspec/changes/archive/`, stays as it is.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `nightly-verification`: ADDED, the nightly builds every release runtime asset against its own loopback registry. The job is reported and does not depend on the npm canary.
- `ci-cd-pipeline`: ADDED, the runtime-asset reusable workflow, its two modes and the release call. MODIFIED, "Release-privileged jobs do not restore a dependency cache" (the release-cache scenario now names the callee), "Repo-lint test enforces the no-bash-on-Windows invariant" (new files incl. `_electron-build.yml`, flow-style and `fromJSON` matrices, `os:` lists, `defaults.run.shell`, unnamed steps), "No `shell: bash` on Windows-runnable workflow steps" (covers every scanned file) and "Update-metadata files attached to GitHub Release" (runner names).
- `electron-build-pipeline`: MODIFIED, "CI build matrix" and "macOS deployment target is pinned" (`macos-latest` for arm64).
- `electron-qa-coverage`: MODIFIED, "macOS Electron launch smoke exercises the real main process in CI" (the arm64 runner is `macos-latest`) and "macOS launch smoke is documented as boot-proof, not floor-proof" (runner OS is macOS 15 or later).

## Spike result (planning gate: mechanism passed; layout verified pre-merge, design D5)

- Run 46533012276: linux-x64, linux-arm64, darwin-x64 (`macos-15-intel`) and win32-x64 green. darwin-arm64 on `macos-14` was never scheduled.
- Run 46538885476: darwin-arm64 on `macos-15` (arm64) green.
- Every green leg logged `[verify] lockstep`, `[materialize] first-party plugins` and the asset sha512. `npm view …server@<nightly>` on npmjs → `E404`. The throwaway branch is deleted.

## Non-Goals

- No change to `scripts/build-runtime-asset.mjs`, `runtime-stager.ts` or `scripts/nightly-verdaccio-publish.mjs`.
- No upload or release of a rehearsal asset.
- No `npm@latest` in the runtime-asset legs. Both modes keep the runner's npm.
- No change to the x64 macOS runner (`macos-15-intel`) or to `ci-gateway-platform.yml`.
- No edit to the active change `macos-notarization`, whose design names `macos-14`. Its owner rebases.

## Discipline Skills

- `security-hardening`: the release job moves into a callee that must stay cache-free and must never upload in rehearsal mode, and the zero-public-write contract is kept.
- `doubt-driven-review`: the release job is restructured before its next production use. The fidelity gaps of the rehearsal are stated, not implied.
- `observability-instrumentation`: the asset legs must appear by name in the `nightly` report.

## Impact

- Workflows: `.github/workflows/_runtime-asset.yml` (new), `publish.yml`, `nightly.yml`, `_electron-build.yml` (runner label + three bash steps), `ci.yml` (`blender-real`). `scripts/lib/runtime-release.mjs` (the `RUNTIME_ASSET_TARGETS` comment now names `_runtime-asset.yml`). Scripts: `scripts/blender-real-gate.mjs` and `scripts/assert-blender-real-executed.mjs` (new, with rows in `scripts/AGENTS.md`). QA: the `qa/tests/09-electron-mac-launch.sh` header comment.
- Tests: `scripts/__tests__/runtime-release.test.mjs` and, under `packages/shared/src/__tests__/`, `publish-workflow-contract.test.ts`, `workflow-token-cache-contract.test.ts`, `nightly-workflow-contract.test.ts` and `no-bash-on-windows.test.ts`.
- Specs: `nightly-verification`, `ci-cd-pipeline`, `electron-build-pipeline`, `electron-qa-coverage`.
- Docs: `docs/release-process.md`, `.pi/skills/ci-troubleshoot/references/release-pipeline.md`, `README.md`, `docs/electron-build-methods.md`, `docs/electron-session.md`, `docs/electron-session.agent.md`, `docs/plan/electron-app.md`, `docs/plan/electron-app.agent.md`, `docs/faq.md`, and the `.github/workflows/*.AGENTS.md` rows.
- Cost: about 58 runner-minutes per night (spike timings), plus the uncached installs.
- Rollback: revert the implementation commit. The callee, its callers and the pins revert together.
- Depends on `schedule-release-rehearsal` (archived 2026-11-23, satisfied).
