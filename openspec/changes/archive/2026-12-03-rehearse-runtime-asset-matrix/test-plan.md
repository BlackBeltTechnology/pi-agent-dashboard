# Test Plan — rehearse-runtime-asset-matrix

Stage: design   Generated: 2026-11-30

Abbreviations: **NV** = `specs/nightly-verification/spec.md`, **CP** = `specs/ci-cd-pipeline/spec.md`,
**EB** = `specs/electron-build-pipeline/spec.md`, **QC** = `specs/electron-qa-coverage/spec.md`, **D#** = `design.md` decision.
Level `L1` = vitest (mutation rows: the real file text with one edit, fed to the same checker the real-file case uses);
`ci` = a workflow-level command run by ship-it before merge (`gh workflow run` / `gh run view` / `gh api`); `—` = manual-only
(a live post-merge event that no pre-merge run can produce).
"Callee" = `.github/workflows/_runtime-asset.yml`. "Nightly job" = `nightly.yml` `runtime-asset`. "Release job" = `publish.yml` `runtime-asset`.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | CP "one reusable workflow" — matrix == `RUNTIME_ASSET_TARGETS` | EP (valid) | L1 | automated | real callee | `runtime-release.test.mjs` | callee `{platform,arch}` set sorted equals `RUNTIME_ASSET_TARGETS` sorted (5 pairs); test passes |
| E2 | CP "Matrix drift" | BVA (n−1) | L1 | automated | callee text with the `win32, arch: x64` row removed | matrix-equality check | assertion fails; diff shows `win32-x64` missing |
| E3 | CP "Matrix drift" | BVA (n+1) | L1 | automated | callee text plus `- { os: windows-11-arm, platform: win32, arch: arm64 }` | matrix-equality check | assertion fails; diff shows extra `win32-arm64` |
| E4 | CP "Each target runs on its native runner" | decision table (5 pairs → os) | L1 | automated | real callee | os-per-target check | darwin-arm64→`macos-latest`, darwin-x64→`macos-15-intel`, linux-x64→`ubuntu-latest`, linux-arm64→`ubuntu-24.04-arm`, win32-x64→`windows-latest`; swapping two `os` values fails naming both targets |
| E5 | CP "release calls the callee in release mode" | EP (valid) | L1 | automated | real `publish.yml` | `publish-workflow-contract.test.ts` | release job: `uses: ./.github/workflows/_runtime-asset.yml`, `needs` ⊇ `publish`, `with.ref` == `${{ needs.resolve.outputs.tag }}`, `with.version` == `${{ needs.resolve.outputs.version }}`, `if` == `${{ !cancelled() && needs.publish.result == 'success' }}`, no `registry_url`; `github-release` still needs `runtime-asset` and checks `needs.runtime-asset.result == 'success'` |
| E6 | CP "Release call keeps the release shape" | EP (invalid ref) | L1 | automated | release job `with.ref: ${{ github.sha }}` | release-call check | fails naming `runtime-asset` and `ref` |
| E7 | CP "Release call keeps the release shape" | EP (invalid mode) | L1 | automated | release job gains `registry_url: http://localhost:4873` | release-call check | fails naming `runtime-asset` and `registry_url` |
| E8 | CP "Release call keeps the release shape" | EP (invalid needs) | L1 | automated | release job `needs: [resolve]` | release-call check | fails naming `runtime-asset` and `publish` |
| E9 | D6 caller `if:` pin | EP (invalid if) | L1 | automated | release job `if: ${{ always() }}` | release-call check | fails naming `runtime-asset` and `if` |
| E10 | CP "Install flags are pinned" | decision table (flag dropped) | L1 | automated | callee root install `pnpm install --frozen-lockfile` (no `--ignore-scripts`); separately `pnpm install --ignore-scripts` (no `--frozen-lockfile`) | callee step check | each variant fails naming the missing flag |
| E11 | CP "Install flags are pinned" | EP (invalid build line) | L1 | automated | callee build step `--out dist` | callee step check | fails naming `build-runtime-asset.mjs` step |
| E12 | CP "Release mode uploads the asset" | EP (invalid upload) | L1 | automated | callee upload `if-no-files-found: warn`; separately `name: runtime-${{ matrix.platform }}-${{ matrix.arch }}` | callee step check | each variant fails naming the upload step |
| E13 | CP "A cache in the callee fails repo-lint" | EP per cache key | L1 | automated | callee `setup-node` with `cache: pnpm`; separately an `actions/cache@v4` step | `publish-workflow-contract.test.ts` callee no-cache check | each variant fails naming the step |
| E14 | CP MODIFIED "Release-privileged jobs…" scenario 1 (callee of release job) | per-call-site privilege | L1 | automated | callee `setup-node` with `cache: pnpm` | `workflow-token-cache-contract.test.ts` `checkWorkflows` | a rule-1 violation for `_runtime-asset.yml` reached via `publish.yml:runtime-asset` (ships-in-release) |
| E15 | D6 `TOP_READ_FILES` | EP (missing block) | L1 | automated | callee without top-level `permissions:` | `workflow-token-cache-contract.test.ts` | rule-0 violation naming `_runtime-asset.yml`; the real file passes |
| E16 | CP "Release mode keeps its timeout" | BVA on expression | L1 | automated | callee `timeout-minutes: 60`; separately `${{ inputs.registry_url != '' && 60 || 60 }}` | callee timeout check | each fails; the real `${{ inputs.registry_url != '' && 60 || 45 }}` passes |
| E17 | CP "Retired runner label" | EP (label present) | L1 | automated | `_electron-build.yml` JSON matrix line with `"os":"macos-14"` | `macos-14` text scan | fails naming `_electron-build.yml` and the line number |
| E18 | CP "Retired runner label" | EP (comment exempt) | L1 | automated | a full-line comment `# was macos-14` added to `publish.yml` | `macos-14` text scan | passes (full-line comments skipped) |
| E19 | NV "nightly SHALL build every release runtime asset…" | EP (valid) | L1 | automated | real `nightly.yml` + callees | `nightly-workflow-contract.test.ts` E60 | callee set == `["_electron-build.yml", "_runtime-asset.yml", "_smoke.yml"]`; `rehearsalViolations` == `[]` |
| E20 | NV "…independent of the npm canary" | EP (invalid needs) | L1 | automated | nightly job `needs: [resolve, verify-publish]` | `rehearsalViolations` | a violation naming `runtime-asset` and `verify-publish` |
| E21 | NV "resolve … from its own loopback Verdaccio" | EP (public registry) | L1 | automated | nightly job `registry_url: https://registry.npmjs.org` | `rehearsalViolations` | violation naming `runtime-asset` and the registry value |
| E22 | NV / CP "Rehearsal mode cannot upload" (input side) | BVA (empty string) | L1 | automated | nightly job with `registry_url` removed; separately `registry_url: ''` | `rehearsalViolations` | each fails: `registry_url` must be non-empty loopback |
| E23 | NV look-alike host | EP (spoof) | L1 | automated | nightly job `registry_url: http://localhost.evil.com:4873` | `rehearsalViolations` | violation naming the value |
| E24 | D1 block-style `with:` (parsed, not line-matched) | EP (flow mapping) | L1 | automated | nightly job `with: { ref: abc, version: 1.0.0-nightly.20260101.abcdef0, registry_url: https://registry.npmjs.org }` (no `${{`) | `rehearsalViolations` | violation naming `registry_url` (parsed YAML catches the flow form) |
| E25 | NV `ref` = `github.sha` | EP (invalid ref) | L1 | automated | nightly job `ref: ${{ github.ref }}` | `rehearsalViolations` | violation naming `runtime-asset` and `ref` |
| E26 | NV "…SHALL be listed in report.needs" | EP (missing) | L1 | automated | `report.needs` without `runtime-asset` | `rehearsalViolations` | `report: needs is missing job runtime-asset` |
| E27 | CP "Rehearsal mode cannot upload" (callee side) | EP (invalid if) | L1 | automated | callee upload `if: always()`; separately no `if:` | `rehearsalViolations` | each fails naming the upload step |
| E28 | CP "No shell override and no soft failure" | decision table | L1 | automated | callee step with `continue-on-error: true`; separately `shell: pwsh`; separately `shell: bash` | `rehearsalViolations` | each fails naming the step |
| E29 | D2 store isolation | decision table | L1 | automated | `pub/` install step without `npm_config_store_dir`; separately the root install step with `npm_config_store_dir` | `rehearsalViolations` | each fails naming the step |
| E30 | NV zero-public-write (callee safety scan) | EP (forbidden cmd) | L1 | automated | callee with an added `run: npm publish --workspaces` | existing callee safety scan | violation naming `_runtime-asset.yml` `npm publish` |
| E31 | CP no-bash "flow-style Windows matrix entry" | EP | L1 | automated | fixture job with `- { os: windows-latest, platform: win32, arch: x64 }` and a step `shell: bash`, no `if:` | no-bash checker | fails naming workflow, job, step |
| E32 | CP no-bash "Job-level default bash on an os list" | EP | L1 | automated | fixture job `defaults: run: shell: bash`, `matrix: os: [ubuntu-latest, windows-latest]`, step `- run: echo hi` | no-bash checker | fails naming the step line |
| E33 | CP no-bash effective shell (workflow-level) | EP | L1 | automated | fixture workflow-level `defaults: run: shell: bash`, job `runs-on: windows-latest`, step without `shell:` | no-bash checker | fails naming the step |
| E34 | CP no-bash "An unnamed step is scanned" | EP | L1 | automated | fixture Windows job step `- run: node x.js` + `shell: bash` (no `name:`) | no-bash checker | fails naming job and step line |
| E35 | CP no-bash `matrix.os` exemption | BVA (1 vs 2 Windows labels) | L1 | automated | fixture `os: [ubuntu-latest, windows-latest]` + step `if: matrix.os != 'windows-latest'` + `shell: bash`; then the same with `os: [ubuntu-latest, windows-latest, windows-2022]` | no-bash checker | first passes; second fails naming the step |
| E36 | CP no-bash `runner.os` exemption | EP | L1 | automated | fixture Windows job step `if: runner.os != 'Windows'` + `shell: bash` | no-bash checker | passes |
| E37 | CP no-bash "An expression matrix counts as Windows-reachable" | decision table | L1 | automated | fixture `matrix: ${{ fromJSON(needs.x.outputs.m) }}`, step `shell: bash` (a) no `if:`, (b) `if: matrix.platform == 'darwin'` | no-bash checker | (a) fails naming the step; (b) passes |
| E38 | CP no-bash real files (incl. `_electron-build.yml`, `nightly.yml`, callee, `ci.yml` `blender-real`) | EP (valid) | L1 | automated | real workflow files | `no-bash-on-windows.test.ts` | no violation; `WORKFLOW_FILES` contains all 7 paths |
| E39 | D3b gate script | decision table (event × diff) | L1 | automated | `EVENT=pull_request`, fake diff `packages/blender/src/a.ts` | `scripts/blender-real-gate.mjs` with an injected git runner | `GITHUB_OUTPUT` file ends `run=true` |
| E40 | D3b gate script | decision table | L1 | automated | `EVENT=pull_request`, fake diff `docs/x.md` only | gate script | `run=false` written; stdout contains `::notice::diff does not touch packages/blender or its inputs; real-runtime leg skipped` |
| E41 | D3b gate regex extension | EP | L1 | automated | `EVENT=pull_request`, fake diff `scripts/assert-blender-real-executed.mjs` | gate script | `run=true` |
| E42 | D3b gate script | EP (non-PR) | L1 | automated | `EVENT=push` | gate script | `run=true`; the git runner was never called |
| E43 | D3b assert script | EP (valid) | L1 | automated | `test-results/vitest.json` with `…/real-binary.test.ts` and `…\\real-lifecycle.test.ts` (backslash path), every assertion `passed` | `scripts/assert-blender-real-executed.mjs` | exit 0; stdout `real-runtime suites executed` |
| E44 | D3b assert script | BVA (0 passed / 1 skipped) | L1 | automated | `real-lifecycle.test.ts` with 0 passed; separately 3 passed + 1 `skipped` | assert script | exit 1; stderr names `real-lifecycle.test.ts: passed=0 notPassed=…` / `passed=3 notPassed=1` |
| E45 | D3b assert script | EP (missing file entry) | L1 | automated | report without `real-binary.test.ts` | assert script | exit 1; stderr names `real-binary.test.ts: passed=0 notPassed=0` |
| E46 | CP "Rehearsal mode publishes first" + NV, reporter view | EP (leg failed) | L1 | automated | fake jobs list with `runtime-asset / build (windows-latest, win32, x64)` `failure` (scheduled run) | `nightly-report.mjs --jobs-only` via the existing fake-GitHub harness | issue body `### Failed jobs and legs` lists `runtime-asset / build (windows-latest, win32, x64)` |
| E47 | NV / Finding (unsupported runner) | EP (cancelled) | L1 | automated | fake jobs list with `runtime-asset / build (macos-latest, darwin, arm64)` `cancelled` | reporter | the leg is listed as not green; the run is red |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | D1 timeout (rehearsal) | threshold | ci | automated | the X1 nightly dispatch, 5 runtime-asset legs | every leg `completedAt − startedAt` < 60 min (`gh run view --json jobs`); record per-leg minutes in the PR description | one dispatch |
| P2 | D1 timeout (release mode) | threshold | ci | automated | the X4 release-mode run, 5 legs | every leg < 45 min | one run |

### Frontend-quirk

None (no UI surface).

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | NV "All five targets are rehearsed", "Windows leg runs the archive path without bash"; D5 | live rehearsal | ci | automated | none (fault surface: real runners, `macos-latest`, `pub/` layout, separate store) | `gh workflow run nightly.yml --ref <worktree-branch>` | 5 `runtime-asset / build (…)` legs `success`; darwin-arm64 leg runs on `macos-latest` (job `labels`); each log has `[verify] lockstep`, `[materialize] first-party plugins` and `pi-dashboard-runtime-<nightly>-<p>-<a>.tgz (… MiB) sha512=` |
| X2 | NV "Rehearsal asset is never shipped" | live rehearsal | ci | automated | — | after X1 | `gh api repos/<o>/<r>/actions/runs/<id>/artifacts --jq '.artifacts[].name'` lists no name starting `electron-runtime-` |
| X3 | NV "Asset resolves only from the loopback registry" | live rehearsal | ci | automated | — | after X1 | `npm view @blackbelt-technology/pi-dashboard-server@<nightly> version --registry https://registry.npmjs.org` exits non-zero with `E404` |
| X4 | CP "runtime-asset callee runs the release steps in both modes" (release mode); D5 | live rehearsal | ci | automated | none (fault surface: restructured release path) | throwaway branch with `tmp-runtime-asset-release-mode.yml` (`on: push`) calling the callee with `ref: ${{ github.sha }}`, `version: <npm view @blackbelt-technology/pi-dashboard-server version>`, no `registry_url` | 5 legs `success`; 5 artifacts named `electron-runtime-<platform>-<arch>`, each holding one `.tgz` and its `.sha512`; branch deleted afterwards (`git ls-remote origin <branch>` empty) |
| X5 | CP no-bash on `_electron-build.yml` (D3c), EB "CI build matrix" | live rehearsal | ci | automated | `shell: bash` removed from 3 steps | the X1 dispatch (electron job) | `electron / build (windows-latest, win32, x64, …)` and the win32-arm64 leg `success`; their "Sync inter-package dep specifiers" step log shows no `bash` shell line; darwin-arm64 electron leg `success` on `macos-latest` |
| X6 | D3b `blender-real` node-native | live CI | ci | automated | bash default removed | PR CI (diff touches `ci.yml`, gate selects the legs) | `blender-real` on ubuntu-latest, macos-latest and windows-latest `success`; each "Assert…" step prints `real-runtime suites executed` |
| X7 | D4 docs/specs migration | grep | ci | automated | — | `git grep -n "macos-14" -- . ':!openspec/changes/archive' ':!docs/qa/archived-proposal-smoke-inventory.md' ':!CHANGELOG.md' ':!Prompt stories' ':!scripts/__tests__' ':!qa/packer' ':!qa/Makefile' ':!qa/README.md' ':!openspec/changes/macos-notarization' ':!openspec/changes/rehearse-runtime-asset-matrix' ':!openspec/specs'` (main specs sync at archive) | no output |
| X8 | NV "A failing asset leg reddens the night" (live) | live observation | — | manual-only | — | first scheduled `nightly.yml` run after merge | `gh run list --workflow nightly.yml --event schedule --limit 1` shows the 5 runtime-asset legs; if all jobs are green, issue #1206 is closed by `report` |
| X9 | CP "release calls the callee" (production) | live observation | — | manual-only | — | the next `v*` tag | `publish.yml` `runtime-asset / build (…)` 5 legs `success`; the GitHub Release lists 5 `pi-dashboard-runtime-<v>-<p>-<a>.tgz` + `.sha512` assets; electron darwin-arm64 leg ran on `macos-latest` |

---

## Coverage summary

- Requirements covered: 14/14 delta requirements (NV 2 ADDED; CP 3 ADDED + 4 MODIFIED; EB 2 MODIFIED, which are runner label text covered by E4/E17/X5/X7/X9; QC 2 MODIFIED, which are label/OS text covered by X7 and the header-comment task)
- Scenarios by class: edge 47 · perf 2 · frontend 0 · error 9
- Scenarios by level: L1 47 · ci 9 · — 2
- Scenarios by disposition: automated 56 · manual-only 2

## New infra needed

- `no-bash-on-windows.test.ts`: the checker must be callable on fixture YAML strings (today it loops over real files at describe time). This is a refactor inside the test file. No new harness.
- `scripts/blender-real-gate.mjs`: needs an injectable git runner (or `--diff-file` input) so that E39–E42 run without a git remote.
