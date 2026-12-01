# Design — rehearse-runtime-asset-matrix

## Context

The release `runtime-asset` job (`.github/workflows/publish.yml:606-647`) builds
`pi-dashboard-runtime-<v>-<platform>-<arch>.tgz` on five native runners. It runs
only on a tag, so its Windows failures (`tar`, `EXDEV`; v0.11.0 needed nine
publish attempts) surface at release time. The nightly rehearsal
(`.github/workflows/nightly.yml`, shipped by `schedule-release-rehearsal`) does
not run it.

### Spike evidence (2026-11-30, throwaway branch `spike/runtime-asset-matrix`, deleted)

The spike job checked out `github.sha`, ran a full `pnpm install`
(`--ignore-scripts` on linux-arm64 only), `pnpm run build`, `npm install -g
verdaccio@6.11.1`, `node scripts/nightly-verdaccio-serve.mjs`, `node
scripts/nightly-verdaccio-publish.mjs`, then `node --import tsx
scripts/build-runtime-asset.mjs --version <nightly> --out dist-runtime` with
`npm_config_registry=http://localhost:4873`.

| Run | Leg | Runner | Result | Job time | Asset build |
|---|---|---|---|---|---|
| 46533012276 | linux-x64 | ubuntu-latest | green | 6.1 min | 64 s |
| 46533012276 | linux-arm64 | ubuntu-24.04-arm | green | 4.8 min | 47 s |
| 46533012276 | darwin-x64 | macos-15-intel | green | 15.2 min | 107 s |
| 46533012276 | win32-x64 | windows-latest | green | 21.2 min | 781 s |
| 46533012276 | darwin-arm64 | macos-14 | **never started** | 0 | — |
| 46538885476 | darwin-arm64 | macos-15 (image `macos-15-arm64`) | green | 10.5 min | 93 s |

- Every green leg logged `[verify] lockstep`, `[materialize] first-party plugins`
  and `pi-dashboard-runtime-0.11.1-nightly.20261130.<sha7>-<p>-<a>.tgz (~214-224 MiB) sha512=…`.
- `npm view @blackbelt-technology/pi-dashboard-server@<nightly> --registry https://registry.npmjs.org`
  → `E404` for both nightly versions (no public write).
- The Windows leg took the GNU tar path (`scripts/build-runtime-asset.mjs:47-53`).
  `EXDEV` did not occur, so the copy fallback (`:119-130`) was **not** exercised.
- The `semver.valid` question on the nightly slug is closed: the stager accepted
  `0.11.1-nightly.20261130.bfc5b45`.

### Finding: `macos-14` is retired

GitHub rejects the job: *"The configuration 'macos-14-arm64-us-default' is not
supported"* (job 142251775141). The develop nightly electron leg
`electron / build (macos-14, …)` has been `cancelled` with the same annotation on every
run from 2026-11-24 to 2026-11-30 (e.g. job 141629845847, run 46352734292; issue #1206 open).
`macos-14` is still the darwin-arm64 runner in `publish.yml:615` and
`.github/workflows/_electron-build.yml:122`, so the next tag would fail its
darwin-arm64 electron and runtime-asset legs. Owner decision: fold the migration into this change, using
`macos-latest`.

## Goals / Non-Goals

Goals: build all five runtime assets every night with the release's own job
definition; move darwin-arm64 off `macos-14` in the release, electron and nightly paths;
keep the nightly's zero-public-write contract; close the no-bash-on-Windows lint
blind spots (flow-style and `fromJSON` matrices, `defaults.run.shell`, unnamed
steps, unscanned files) and fix the two cases they hide today (`ci.yml`
`blender-real`, three `_electron-build.yml` steps).

Non-goals: no change to `scripts/build-runtime-asset.mjs`, the stager or the
publish script; no upload of a rehearsal asset; no `npm@latest` in asset legs;
no change to the x64 macOS runner (`macos-15-intel`).

## Decisions

### D1 — One reusable workflow `_runtime-asset.yml` (owner choice: extract)

New `.github/workflows/_runtime-asset.yml`, `on: workflow_call`, top-level
`permissions: contents: read`, one job `build` holding the only copy of the matrix:

```yaml
strategy:
  fail-fast: false
  matrix:
    include:
      - { os: macos-latest,     platform: darwin, arch: arm64 }
      - { os: macos-15-intel,   platform: darwin, arch: x64 }
      - { os: ubuntu-latest,    platform: linux,  arch: x64 }
      - { os: ubuntu-24.04-arm, platform: linux,  arch: arm64 }
      - { os: windows-latest,   platform: win32,  arch: x64 }
```

Inputs: `ref` (string, required), `version` (string, required),
`registry_url` (string, default `''`). **No cache input. No step in the callee
carries a cache-enabling key** (decided in doubt cycle 1). The callee is
therefore cache-free in both modes, and the `_electron-build.yml` gated-cache
exception (ci-cd-pipeline "Release-privileged jobs do not restore a dependency
cache") stays the only one.

Two modes, selected by `registry_url`:

```mermaid
flowchart TD
  A["checkout inputs.ref → workspace root"] --> B{"registry_url != ''"}
  B -- "nightly" --> C["checkout inputs.ref → path: pub"]
  C --> D["pub: pnpm install --frozen-lockfile (+ --ignore-scripts on linux-arm64); pnpm run build"]
  D --> E["npm i -g verdaccio@6.11.1; nightly-verdaccio-serve.mjs; nightly-verdaccio-publish.mjs (working-directory pub)"]
  E --> F["root: pnpm install --frozen-lockfile --ignore-scripts"]
  B -- "release" --> F
  F --> G{"registry_url != ''"}
  G -- "nightly" --> H["node one-liner appends npm_config_registry=registry_url to GITHUB_ENV"]
  H --> I["root: node --import tsx scripts/build-runtime-asset.mjs --version --out dist-runtime"]
  G -- "release" --> I
  I --> J{"registry_url == ''"}
  J -- "release" --> K["upload-artifact electron-runtime-platform-arch"]
  J -- "nightly" --> L["end, no upload"]
```

Steps (the `if:` lines are exact):

| # | Step | `if:` | Notes |
|---|---|---|---|
| 1 | `actions/checkout@v4` `ref: inputs.ref` | — | root = asset tree |
| 2 | `actions/checkout@v4` `ref: inputs.ref`, `path: pub` | `inputs.registry_url != ''` | publisher tree |
| 3 | `pnpm/action-setup@v4` | — | |
| 4 | `actions/setup-node@v4` `node-version: 26` | — | no `cache` key |
| 5 | `pnpm install --frozen-lockfile` + `--ignore-scripts` on linux-arm64, `working-directory: pub`, env `NODE_OPTIONS: --max-old-space-size=6144` and `npm_config_store_dir: ${{ runner.temp }}/pnpm-store-pub` | `inputs.registry_url != ''` | mirrors the spike job and `_electron-build.yml:167,194`. `prepare` runs the client vite build, which hit an OOM on macos-latest (`ci.yml:492-494`) |
| 6 | `pnpm run build`, `working-directory: pub`, same `NODE_OPTIONS` | `inputs.registry_url != ''` | |
| 7 | `npm install -g verdaccio@6.11.1` | `inputs.registry_url != ''` | same pin as `nightly.yml` and `_electron-build.yml:321` |
| 8 | `node scripts/nightly-verdaccio-serve.mjs`, `working-directory: pub`, env `REGISTRY: inputs.registry_url` | `inputs.registry_url != ''` | |
| 9 | `node scripts/nightly-verdaccio-publish.mjs`, `working-directory: pub`, env `REGISTRY`, `NIGHTLY_VERSION: inputs.version`, `GITHUB_SHA: github.sha` | `inputs.registry_url != ''` | `NIGHTLY_VERSION` is required: without it the script computes its own slug (`scripts/nightly-verdaccio-publish.mjs:171-190`), which can differ from `inputs.version` |
| 10 | `pnpm install --frozen-lockfile --ignore-scripts` | — | the release install (`publish.yml:636`) |
| 11 | `node -e "require('fs').appendFileSync(process.env.GITHUB_ENV, 'npm_config_registry=' + process.env.REGISTRY + '\n')"`, env `REGISTRY` | `inputs.registry_url != ''` | runs after step 10, so the root install keeps the default registry; pwsh-safe, the same form as `_electron-build.yml:341` |
| 12 | `node --import tsx scripts/build-runtime-asset.mjs --version ${{ inputs.version }} --out dist-runtime`, env `MACOSX_DEPLOYMENT_TARGET: '13.0'` | — | see D4 |
| 13 | `actions/upload-artifact@v4` name `electron-runtime-${{ matrix.platform }}-${{ matrix.arch }}`, `path: dist-runtime/*`, `retention-days: 90`, `if-no-files-found: error` | `inputs.registry_url == ''` | the release upload (`publish.yml:641-647`) |

Release mode runs steps 1, 3, 4, 10, 12 and 13, which are the steps of
`publish.yml:622-647` today. Step 12 also gets the new `MACOSX_DEPLOYMENT_TARGET`
env. No step has a `shell:` key or
`continue-on-error`. On Windows every `run:` uses the default `pwsh`, and all
of them are plain `node`/`pnpm`/`npm` invocations. Job `timeout-minutes: ${{ inputs.registry_url != '' && 60 || 45 }}`.
Release mode keeps the 45 minutes of `publish.yml:621`. Rehearsal mode adds the
publisher work (the longest spike leg was 21.2 min).

Callers:
- `publish.yml` `runtime-asset` becomes `uses: ./.github/workflows/_runtime-asset.yml`,
  with `needs: [resolve, publish]`, `if:` and `permissions: contents: read` unchanged,
  and a block-style `with:` (`ref: ${{ needs.resolve.outputs.tag }}`,
  `version: ${{ needs.resolve.outputs.version }}`). It passes no `registry_url`. `github-release` keeps `needs.runtime-asset.result == 'success'`.
- `nightly.yml` gets a new job `runtime-asset`: `needs: [resolve]` (never
  `verify-publish`), `uses: ./.github/workflows/_runtime-asset.yml`, block-style `with:`
  (`ref: ${{ github.sha }}`, `version: ${{ needs.resolve.outputs.version }}`,
  `registry_url: http://localhost:4873`). The job is added to `report.needs`
  (`nightly.yml:245`). Both callers use a block-style `with:`, because `${{`
  inside a flow mapping is invalid YAML, and because the nightly loopback check
  (`nightly-workflow-contract.test.ts:238-241`) is line-based
  (`registry_url\s*:\s*(\S+)\s*$`).

Why not copy the job (the alternative): copying means two definitions plus an
equality pin. The owner chose a single definition. Cost: the release job's
structure changes. D5 rehearses release mode before the merge.

### D2 — The clean tree (owner choice: reinstall)

The publisher work (full install, build, Verdaccio, publish, all of which
mutate `package.json` files and `pnpm-lock.yaml`,
`scripts/nightly-verdaccio-publish.mjs:192-205`) runs in the `pub/` checkout.
The workspace root stays a pristine `inputs.ref` checkout and runs exactly the
release install and build. Verdaccio storage (`.github/verdaccio/config.yml:14`,
`storage: ./storage`) is relative to the config, so it lives under `pub/`.
No Actions cache is restored. The `pub/` install uses its own pnpm store
(`npm_config_store_dir` = `$RUNNER_TEMP/pnpm-store-pub`, step 5; the variable
is set only on that nightly-only step, so it is never empty). The root install
therefore runs against the runner's default store, which is cold, exactly as
in the release.

Gaps that remain against the release, stated:
- the `pub/` tree is different on purpose (bumped versions, regenerated lock)
  and never feeds the asset build;
- the D1/D2 layout (two checkouts, separate store) was not part of the spike,
  which used a single tree. It is first exercised by the D5 dispatch;
- the runtime lock resolves from Verdaccio URLs, not npmjs URLs;
- the tree is `github.sha` on develop, not a tag;
- `EXDEV` was not hit in the spike, so the copy fallback
  (`scripts/build-runtime-asset.mjs:119-130`) stays unproven until a runner
  produces a cross-device rename;
- the darwin-arm64 leg is proven on the `macos-15` label. `macos-latest` is
  first exercised by the D5 nightly dispatch.

Windows path length: `pub/` adds 4 characters to the publisher's paths, while
the asset build runs at the root, as in release mode. The D5 dispatch is the
check.

### D3 — no-bash lint: new files, flow-style matrices, job-level defaults (owner choice)

`packages/shared/src/__tests__/no-bash-on-windows.test.ts` today:
- scans only `WORKFLOW_FILES` (`:47-56`: `publish.yml`, `ci.yml`, `nightly-tests.yml`, `_smoke.yml`);
- finds Windows jobs only from block-style `- os:` + `platform:` lines
  (`extractMatrixPlatforms`, `:92-111`) or a literal `runs-on: windows-*` (`:268-272`);
- checks only a step's own `shell:`.

It therefore misses three real cases:
- the flow-style release matrix (`publish.yml:619`; after D1 it lives in `_runtime-asset.yml`);
- `ci.yml` `blender-real` (`:489-505`): `defaults: run: shell: bash` and
  `matrix: os: [ubuntu-latest, macos-latest, windows-latest]`. Bash runs on
  windows-latest today, which violates the base requirement;
- `_electron-build.yml` (not scanned; its matrix is `fromJSON` of a JSON string
  built in a `run:` step, `:121-127`). Three steps run `shell: bash` with no
  `if:` on both win32 legs: "Sync inter-package dep specifiers", "Regenerate
  pnpm-lock.yaml with bumped versions" and "Verify lockfile matches workspace
  versions" (`:257-267`). The base ci-cd-pipeline "Publish workflow on version
  tags" requirement already forbids bash on its Windows-reachable steps.

Extensions:
1. `WORKFLOW_FILES` gains `.github/workflows/nightly.yml`,
   `.github/workflows/_runtime-asset.yml` and `.github/workflows/_electron-build.yml`.
2. A job is Windows-reachable when any of these holds: a block- or flow-style
   matrix entry has `platform: win32`, any matrix `os` value (block entry, flow
   entry or flow sequence) matches `windows-*`, `runs-on` names `windows-*`, or
   the matrix (or a key of it) is an expression such as `fromJSON(...)`. An
   expression matrix cannot be resolved statically, so it counts as
   Windows-reachable, and only an `if:` exemption clears a bash step there.
3. The effective shell of a step is its own `shell:`, else the job's
   `defaults.run.shell`, else the workflow's `defaults.run.shell`. Bash from any
   of these counts.
4. A step is exempt when its `if:` excludes Windows: the existing
   `matrix.platform` filters, `runner.os != 'Windows'`, or `matrix.os`
   comparisons that together exclude every Windows `os` value of that job's
   matrix. The lint computes this from the job's actual `os` values. Example:
   with `os: [ubuntu-latest, macos-latest, windows-latest]`, `matrix.os !=
   'windows-latest'` is exempt. With a second Windows label in the list, it is
   not.
5. Step extraction (`extractSteps`, `:126-163`) starts a step on any list item
   at step indent (`- name:`, `- uses:`, `- run:`, `- if:`, …), not only on
   `- name:`. Today unnamed steps are invisible, for example `blender-real`'s
   `- if: … run: pnpm install` and the unnamed `- run:` / `- uses:` steps of
   the release job that D1 moves.

### D3b — Fix `ci.yml` `blender-real` (owner choice: in this change)

Drop the job's `defaults: run: shell: bash`, and rewrite each bash `run:` as
node-native, so that it runs the same in bash and pwsh:
- gate step: the `git fetch` / `git diff --name-only` / `grep -qE` logic moves
  to a node script (`scripts/blender-real-gate.mjs`). The script writes
  `run=true|false` to `GITHUB_OUTPUT` and keeps the same regex and notice. The
  regex gains `scripts/blender-real-gate\.mjs$` and
  `scripts/assert-blender-real-executed\.mjs$`, so a change to either script
  selects the legs that run it;
- "Locate the runtime cache": one `node -e` that writes both `dir=` and `key=`
  to `GITHUB_OUTPUT`;
- vitest step: split into two steps, one command each (the pwsh wrapper
  propagates only the last native command's exit code, while bash runs with
  `-e`). A `node -e "fs.mkdirSync(...,{recursive:true})"` step creates
  `${{ runner.temp }}/pi-test-home`. The vitest step then runs `npx vitest run
  --project @blackbelt-technology/pi-dashboard-blender`, with `HOME` set in its
  step `env:`. **Rule:** every rewritten `run:` holds exactly one command;
- assert step: the heredoc body moves to `scripts/assert-blender-real-executed.mjs` (both get rows in `scripts/AGENTS.md`).

The behaviour stays the same on all three OSes. On Windows, Node's
`os.homedir()` reads `USERPROFILE`, so the `HOME` override was already a no-op
there under bash. Moving `HOME` from an inline `export` before `npx` to the step `env:` gives
the `npx` process the same `HOME` on Linux/macOS. Verified by the
`blender-real` legs on the PR (the PR diff touches `ci.yml`, so the gate
selects them).

### D3c — Drop `shell: bash` from three `_electron-build.yml` steps (owner choice: in this change)

The three steps listed in D3 each run one command (`node scripts/sync-versions.js`,
`pnpm install --lockfile-only`, `node scripts/verify-lockfile-versions.mjs`).
They lose their `shell: bash` key and run in the default shell: bash on
Linux/macOS, pwsh on Windows. No other change. Verified by the D5 nightly
dispatch (electron legs, both win32 legs included) and by `ci-electron.yml` on
the PR when it is dispatched.

### D4 — `macos-14` → `macos-latest` (owner choice)

`macos-latest` replaces `macos-14` in `_runtime-asset.yml` (new) and
`_electron-build.yml:122`, plus the comments at `:911-913` ("runner OS
(14/15)" → "runner OS (15+)"). `publish.yml:615` goes away with D1.
`macos-latest` is arm64 and currently resolves to macOS 15. It moves without
notice.

Floor guards:
- electron bundle: unchanged (`MACOSX_DEPLOYMENT_TARGET=13.0`, `otool` minos
  check, canary; electron-build-pipeline "macOS deployment target is pinned");
- runtime asset: today it has no floor guard. The stager runs `npm ci` with
  install scripts (`packages/server/src/runtime-overlay/runtime-stager.ts:199`), so a native
  module compiled from source would take the runner's macOS as its floor. Step
  12 now exports `MACOSX_DEPLOYMENT_TARGET=13.0` (a no-op on non-darwin legs).
  The asset still has no post-build minos check. That is a stated residual,
  not fixed here.

Specs, docs and the `qa/tests/09-electron-mac-launch.sh:31` header comment that
name `macos-14` as the arm64 runner, or "macOS 14/15" as the runner OS, are
updated.

### D5 — Pre-merge verification of both modes

- Nightly mode: dispatch `nightly.yml` on the worktree branch
  (`gh workflow run nightly.yml --ref <branch>`; `workflow_dispatch` exists).
  The dispatch writes only the step summary (the dispatch rule of
  `nightly-report.mjs`). Pass: five green `runtime-asset` legs, each logging
  the asset sha512; the darwin-arm64 leg on `macos-latest`; no
  `electron-runtime-*` artifact on the run; npmjs `E404` for the nightly
  server version; electron darwin-arm64 leg green on `macos-latest`.
- Release mode: `publish.yml` cannot be dispatched safely, because a dispatch
  publishes. On a throwaway branch, a temporary
  `.github/workflows/tmp-runtime-asset-release-mode.yml` with
  `on: push: branches: [<throwaway>]` and `permissions: contents: read` calls
  `_runtime-asset.yml` with `ref: ${{ github.sha }}`, `version: <latest
  published version>` and no `registry_url`. The asset resolves from npmjs and
  uploads as a run artifact only. No release, no tag. The branch is deleted
  afterwards and never merged, so no repo-lint scans the temporary file.

### D6 — Contract pins (repo-lint, vitest)

| Pin | File |
|---|---|
| `_runtime-asset.yml` matrix `{platform,arch}` set == `RUNTIME_ASSET_TARGETS` (moved from the `publish.yml` slice, `scripts/__tests__/runtime-release.test.mjs:70-75`) | `runtime-release.test.mjs` |
| `publish.yml` `runtime-asset`: `uses:` the callee, `needs` contains `publish`, `with.ref` == `${{ needs.resolve.outputs.tag }}`, `with.version` == `${{ needs.resolve.outputs.version }}`, `if:` == `${{ !cancelled() && needs.publish.result == 'success' }}`, no `registry_url`. Callee: root install step is exactly `pnpm install --frozen-lockfile --ignore-scripts`; build step runs `scripts/build-runtime-asset.mjs --version ${{ inputs.version }} --out dist-runtime`; upload name starts `electron-runtime-`, `if-no-files-found: error`; no step carries a cache key (replaces `publish-workflow-contract.test.ts:761-766`) | `publish-workflow-contract.test.ts` |
| callee `timeout-minutes` is exactly `${{ inputs.registry_url != '' && 60 || 45 }}` | `publish-workflow-contract.test.ts` |
| `TOP_READ_FILES` gains `_runtime-asset.yml` (rule 0, `workflow-token-cache-contract.test.ts:58-66`). The existing per-call-site rule 1 covers the callee under the release call (`:114`) | `workflow-token-cache-contract.test.ts` |
| nightly `runtime-asset` (checked on the parsed YAML, not lines): `uses:` the callee, `needs` excludes `verify-publish`, `with.registry_url` non-empty loopback, `with.ref` == `${{ github.sha }}`. Callee: upload `if:` is exactly `inputs.registry_url == ''`; the `pub/` install step sets `npm_config_store_dir` and the root install step does not; no step has `shell:` or `continue-on-error`. E60 callee set becomes `_electron-build.yml`, `_runtime-asset.yml`, `_smoke.yml` (`nightly-workflow-contract.test.ts:275-279`) | `nightly-workflow-contract.test.ts` |
| no non-comment line names `macos-14` in `_runtime-asset.yml`, `_electron-build.yml` or `publish.yml` (a text scan; the `_electron-build.yml` matrix is a JSON string inside `run:`, `:121-127`) | `publish-workflow-contract.test.ts` |
| D3 extensions, each with a failing fixture: a flow-style win32 entry, an `os:` flow sequence with `windows-latest`, a job-level `defaults.run.shell: bash`, a workflow-level one, an unnamed `- run:` step with `shell: bash`, a `matrix.os` exemption that misses one Windows label, and a `fromJSON` matrix with an ungated bash step | `no-bash-on-windows.test.ts` |

## Risks / Trade-offs

- **Release path restructured.** The tag run is the first production use. Mitigation: the D5
  release-mode run, the D6 pins, and the steps kept in their order.
- **`macos-latest` drift.** The image changes without a PR. Mitigation: the electron floor guards,
  `MACOSX_DEPLOYMENT_TARGET` on the asset build, and the nightly electron and
  runtime-asset legs, which surface a break the next morning. Residual: no
  minos check on the asset.
- **No cache.** Each nightly leg fetches its dependencies twice (pub and root).
  Spike install times with cache were 13-256 s. Without cache, expect a few
  more minutes per leg. In exchange, no new CodeQL `cache-poisoning` pattern
  and no second gated-cache exception.
- **`blender-real` rewrite.** It touches a job outside the release path. Mitigation:
  behaviour-preserving node rewrites, verified by its own legs on the PR.
- **Cost.** About 58 runner-minutes a night from the spike timings (two macOS legs, 10.5 and
  15.2 min), plus the uncached installs.
- **Active change collateral.** `openspec/changes/macos-notarization/design.md:5`
  names `macos-14`. It is not edited here; its owner rebases.

## Migration / Compatibility / Rollback

CI only, with no runtime, protocol or data change. Rollback is one revert of the
implementation commit. The revert restores the inline `publish.yml` job, the
`macos-14` lines (broken again), the bash `blender-real`, and every pin listed
in D6, together. A partial rollback (deleting only the nightly job while `report.needs`
still names it) fails the "needs names unknown job" rule
(`nightly-workflow-contract.test.ts:193`) and the callee pins, as intended.
