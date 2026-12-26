# ci.md — CI test selection

Affected-test selection in CI. Change: speed-up-ci-affected-tests.

## Overview

`.github/workflows/ci.yml`. Triggers: `push` develop, `pull_request` develop, `workflow_dispatch`. Jobs run parallel. Wall time = slowest job, not sum. Superseded PR runs cancelled (`concurrency` group per PR number).

```mermaid
flowchart TD
  select["select"]
  ci["ci — guards, lint, typecheck, Biome, build (no tests)"]
  u1["unit 1/4"]
  u2["unit 2/4"]
  u3["unit 3/4"]
  u4["unit 4/4"]
  st["stress — PR only"]
  rp["real-process — gated by has_real_process"]
  sc["ci-scenarios — gated by ci_scenarios"]
  dp["docker-plugin-load"]
  um["unit-macos — if os_pool"]
  uw["unit-windows — if os_pool"]
  res["ci-result — aggregate"]
  select --> u1
  select --> u2
  select --> u3
  select --> u4
  select --> st
  select --> rp
  select --> sc
  select -->|os_pool| um
  select -->|os_pool| uw
  ci --> res
  u1 --> res
  u2 --> res
  u3 --> res
  u4 --> res
  st --> res
  rp --> res
  sc --> res
  dp --> res
  um --> res
  uw --> res
```

Jobs:

- `select` — runs `scripts/select-affected-tests.mjs`. Writes `selection.json`. Outputs `mode`, `has_real_process`, `ci_scenarios`. Uploads artifact `test-selection`.
- `ci` — guards, lint, typecheck, Biome, build. No tests.
- `unit` — vitest, 4 shards. Matrix `[1, 2, 3, 4]`. `SHARD_COUNT = 4` exported from `scripts/test-selection/decide.mjs`. Matrix length must equal `SHARD_COUNT`. Runs `node scripts/test-run.mjs pnpm run test:parallel …`: local slot/load gate, machine-load record. Pull requests rerun failed unchanged files once — see Pull request rerun-once.
  - `PLUGIN_BOUNDARY_BASE` — `pull_request` only. Set to the merge commit's first parent SHA (base snapshot of the checked-out tree, never the moving base tip) when shard `assigned.txt` names `plugin-boundary-real-tree.test.mjs` or selection not enumerated. Step: parent 1 read via `git cat-file -p HEAD`, `git fetch --depth=1 origin <sha>`. Wrapper reads `<ref>:scripts/plugin-boundary-allowlist.json` → `--debt-base`. Read fails → run fails (fail closed). Unset (local, push, nightly) → debt comparison skipped.
  - `PLUGIN_BOUNDARY_STRICT` — `1` → gate `--strict`. `ci.yml`: `push` only (develop). `nightly-tests.yml`: always.
  - Expected RED: develop push + nightly while `fix` debt rows remain (intended, D1). Rollback: drop the `PLUGIN_BOUNDARY_STRICT` env lines.
- `real-process` — phase `packages/server/vitest.real-process.config.ts`. Own runner — never concurrent with unit shards. `maxWorkers` 2 + one CI retry from config.
- `ci-scenarios` — packaging scenarios, `RUN_CI_SCENARIOS=1`. Gated files only, never whole `scripts` project. `npm pack` / `npm publish --dry-run` CPU spike starves 5s-timeout tests → held out. Runs `pnpm run test:ci-scenarios <files>`. Gated files in this job: `scripts/__tests__/coverage-report.test.mjs`, `shared-heavy-files.test.mjs`, `client-isolate-gate.test.mjs` (`RUN_CI_SCENARIOS=1`).
- `docker-plugin-load` — boots image, asserts browser plugin loads (`scripts/verify-docker-plugin-load.mjs`). Required check, every PR + develop push.
- `unit-macos` / `unit-windows` — OS pool. Job-level `if: needs.select.outputs.os_pool == 'true'`, 45 min. Node-native steps only, no composite action. Runs `assigned.mjs … os-pool` files via `node node_modules/vitest/vitest.mjs run --project <manifest pkg>`, then `verify-executed os-pool`. Uploads `vitest-report-unit-<os>` (always). Pool source: `scripts/test-selection/os-pool.json` (see Durable decisions D4).
  - `unit-windows` vitest runs under `scripts/test-selection/with-deadline.mjs 20`. Past 20 min: prints process list, kills tree, exits 124. Reason: job killed by own `timeout-minutes` loses its log. See change: fix-ci-hang-and-e95.
- Pytest quick tiers run inside `unit` shards as vitest wrappers (see Durable decisions D1). No standalone pytest job.
- `unit` toolchain gating (D3): `pool` step sets `ffmpeg=true` when assigned names `pytest-*.test.ts` wrapper, `footage-redaction.test.ts`, or selection unenumerated → apt `ffmpeg`. `pytest=true` when assigned names `pytest-*.test.ts` or unenumerated → `setup-uv`, `actions/cache` `pi-uv-*`. `blender=true` when assigned names `packages/blender/` or unenumerated → Blender runtime cache. vitest env: `BLENDER_WASM_E2E=1`, `PI_PYTEST_REQUIRED=1`.
- `stress` — pull requests only. Repeats changed unit test files under CPU + disk load — see Stress check.
- `ci-result` — aggregate. `needs` all above. Runs `scripts/test-selection/check-result.mjs`. On pull requests also downloads `rerun-record-unit-*` and checks rerun records — see Pull request rerun-once.

Baseline before change (runs 36753089286, 36474511507): 44–50 min wall. Serial `pnpm test` 28–33 min. `test:ci-scenarios` 11–12 min. Full suite 32.3 file-min.

## Durable decisions

### D1 — One pytest wrapper per owning package

Wrapper files (vitest, run in unit shards):
- `packages/music-production/src/__tests__/pytest-quick-tier.test.ts` — `requirements-core.txt` + ffmpeg; ignores `tests/test_analysis_deep.py`.
- `packages/document-converter/src/__tests__/pytest-engine.test.ts` — inline `--with python-docx pypandoc Pillow PyYAML`.
- `packages/omni-embed/src/__tests__/pytest-quick-tier.test.ts` — `requirements-core.txt`.

Not a pytest wrapper, not a D2 caller:
- `packages/video-production/src/__tests__/footage-redaction.test.ts` — plain vitest, real ffmpeg encode, no Python. Skips real encode when `ffmpeg`/`ffprobe` absent. Uses neither `uv` nor `PI_PYTEST_REQUIRED`. CI strictness from `scripts/test-selection/env-gated.json` (D5). Replaces removed pytest redaction wrapper.

Each wrapper calls shared helper D2. Command: `uv run --no-project --python 3.14 --with pytest … pytest -q -rs -p no:cacheprovider <abs tests dir> --ignore=<abs deep path>`, cwd repo root, env `PYTHONDONTWRITEBYTECODE=1`.
- Timeout: uv `SIGKILL`ed at run timeout (default 10 min − 15 s). No pytest child outlives the vitest test.
Build paths with `path.join(pkgRoot, …)`. Never `../` string literals: `decide.mjs extractLocations` strips leading `../`, which turns `"../../tests"` into root `tests/`.
Nothing written to tree, by three guards:
- `--no-project`: package `pyproject.toml` / `uv.lock` (`omni-embed`) not read.
- `-p no:cacheprovider`: no `.pytest_cache`.
- `PYTHONDONTWRITEBYTECODE=1`: no `__pycache__`.

### D2 — Shared helper

`packages/shared/src/test-support/run-pytest.ts`. Not under `scripts/test-selection/` (global input → full run on every edit).
- Checks `uv`. `ffmpeg` + `ffprobe` checked too when asked (music suite; missing → skip).
- Missing toolchain → skip with reason. `PI_PYTEST_REQUIRED=1` → fail.
- Fails on non-zero exit or any `SKIPPED` line.
- `UV_CACHE_DIR`, `UV_PYTHON_INSTALL_DIR` → `os.tmpdir()/pi-uv-cache`. Stable across `test:parallel` `HOME` swaps. CI caches via `actions/cache`.

### D4 — OS pool fed by package manifest

- `scripts/test-selection/os-pool.json`: `{"packages":["packages/blender"],"alsoWhenChanged":[".github/workflows/ci.yml"]}`.
- `decide()` → `osPool`: every non-budget, non-slow-tier-removed test of a triggered manifest package. Whole-package coverage.
- Unenumerated or `loadData()` failure → filename-scan pool.
- `select` output `os_pool`: true when pool non-empty, unenumerated, or data failed.
- Jobs `unit-macos`, `unit-windows` (see Overview).
- `assigned.mjs … os-pool` throws when pool required (`enumerated: false` or `osPoolForced`) and filename scan finds no files. Fail closed: never green empty pool job.
- Rejected: in-job gate (still pays runner start); matrix job (job-level `if` cannot read `matrix`); real suites only (drops macOS/Windows unit coverage of package).

### D5 — Strict executed-check

`scripts/test-selection/env-gated.json`: literal per-file list. Zero assertions or any skipped → fail. Covers 3 pytest wrappers + `packages/video-production/src/__tests__/footage-redaction.test.ts` + `packages/blender/src/__tests__/real-binary.test.ts`, `real-lifecycle.test.ts`. Applies in every lane, incl. unenumerated `--shard` fallback: env-gated files in that shard's vitest report held to strict rule.

### D6 — PR rerun-once (durable decision 4, change: prevent-flaky-tests)

Owner accepted the risk (rerun can hide a bug) to cut false red builds. Rerun only excusing few unchanged files keeps pressure on real defects; records make every excuse traceable.

**Refuses, shard stays red** — `scripts/rerun-failed-tests.mjs` `refusal()`:
- event not `pull_request`
- selection missing, `enumerated: false`, or `base`/`changed` unknown
- report missing or names no failed file
- more than 3 failed files in the shard
- error count outside tests `null` (unknown) or `> 0`
- failed file is in `selection.changed`
- pull request changes `scripts/test-selection/env-gated.json`
- failed file is in `scripts/test-selection/env-gated.json`

**Rerun pass conditions** — whole failed files, same workflow step/env, own report folder `test-results/rerun` (`PI_TEST_REPORT_DIR`), exit 0 plus all hold:
- every requested file in rerun report, status `passed`
- at least one test passed in each file
- every first-run passed/failed test (by `fullName` + count) appears passed on rerun
- zero errors outside tests on rerun

**Limits.** Max 3 excused files per shard; `ci-result` sums across shards, fails above 3.

**Rejected.** Rerun only to label (build stays red; no fewer false reds). Vitest `retry` (same process, little trace, forbidden by `parallel-test-execution`). Rerun on `develop` pushes (red should stay visible).

**Remaining risks.** Real fault in unchanged test excused: race introduced by PR production code, or changed test disturbing another via shared files. Record tracks both; nightly runs full suite.

## PR rerun-once

`scripts/rerun-failed-tests.mjs --pull-request --shard <n> --exit-code <c>` in the `unit` vitest step on pull requests. Writes `rerun-record.json`; `--start-record --shard <n>` writes `incomplete` before tests.

- Same step env, incl. `RUN_SLOW_TESTS=1`.
- Rerun command: `pnpm run test:parallel <failed files>` with `PI_TEST_REPORT=1`, `PI_TEST_REPORT_DIR=test-results/rerun`.
- Refusal list + pass conditions: D6.
- Each excused file emits `::warning` `flaky: <file> failed, then passed on a rerun`; job summary table `File | First failure | Machine`.
- Shard exits 1 on refusal or rerun problem; record status still `complete` with `problem`.

Records (`scripts/test-selection/rerun-record.mjs`, `check-result.mjs`):
- `ci-result` reads records on `pull_request` only; tolerates no records; expects one per unit shard that ran tests (`selection.shards` non-empty, or all 4 when `enumerated: false`).
- Newest attempt per shard counts (`rerun-record-unit-<shard>-attempt-<attempt>`).
- Missing, unreadable, or `incomplete` record → red. Total excused > 3 → red.
- Repeated manual workflow re-run can go green; earlier attempts stay on record.

Artifacts:
- `rerun-record-unit-<n>-attempt-<a>` — `rerun-record.json`, 90 days, `overwrite: true`, `if-no-files-found: error`. Uploaded `incomplete` before tests and `complete` with `always()` after. Also uploaded for green shards on PRs.
- `host-load-unit-<n>-attempt-<a>` — `test-results/host-load.json`, 14 days, `if: always()`, `continue-on-error: true`, missing file warns.

## Local run gate and machine load

`scripts/test-run.mjs` wraps `npm test` locally and unit shards in CI. Exit code = command's; gate/load never change result.

Slot (`scripts/lib/test-slot.mjs`):
- One full local run per machine. Loopback port `127.0.0.1:28417` (`PI_TEST_GATE_PORT`); OS frees port on holder death, no lock file.
- Holder replies one JSON line: tool, PID, test process group, worktree, start time. Untrusted: size/time limited, validated, control chars removed.
- Refusals → warn, run without slot: port owned by another program; no reply after 3 tries (~5 s each); listening not allowed. Connection refused/reset/closed with no data = holder just ended, retry.
- Wait limits: same holder 60 min (`PI_TEST_GATE_HOLDER_LIMIT_MS`, 3600000), total 3 h (`PI_TEST_GATE_TOTAL_LIMIT_MS`, 10800000). Limit restarts when holder changes. Status line at once and every 30 s.
- Holder death (`kill -9`): watchdog kills tests; new run waits ≤ 10 s for old process group to stop, only checks liveness. Fixed constant `OLD_TESTS_LIMIT_MS` in `scripts/lib/test-slot.mjs`.

Calm wait (`waitForCalm`):
- After slot, before tests. Busy when CPU ≥ 80% over 3 s (`PI_TEST_GATE_MEASURE_MS` 3000) or memory pressure high (macOS level ≥ 2; Linux `/proc/pressure/memory` `some avg10` ≥ 10%).
- Limit 3 min (`PI_TEST_GATE_CALM_LIMIT_MS`); then warns and starts.
- `CI`, `PI_TEST_GATE=off`, nested run (`PI_TEST_RUNNER_ACTIVE`) skip slot + calm wait. Nested run only starts its command, keeps outer reports.
- `npm run test:stress` takes slot via shared module; skips calm wait.
- Other env: `PI_TEST_GATE_REPLY_MS` (5000), `PI_TEST_STOP_GRACE_MS` (10000) — grace after SIGINT/SIGTERM before `scripts/test-run.mjs` kills own tests.

Load record (`scripts/lib/machine-load.mjs`, `test-results/host-load.json`):
- One sample every 2 s. Missing value stored as `null`, never 0.
- Overloaded limits: macOS memory pressure level ≥ 2; Linux memory PSI `some avg10` ≥ 10%; Linux CPU PSI `some avg10` ≥ 60%; macOS CPU used outside run ≥ 25% of cores; sample timer ≥ 500 ms late.
- CPU busy % never overloads alone; recorded only.
- Run deletes old reports + `outside-errors.json` first, enables reports via `PI_TEST_REPORT=1`.
- `scripts/vitest-outside-errors.mjs` also moves reports of vitest runs started by tests to `os.tmpdir()/pi-nested-reports-<pid>`; own reports never overwritten by inner run.
- After failure, per failed file compare samples in its time range, widened one sample: overloaded / not overloaded / unknown.
- `[test-run]` log lines (stderr/stdout) after red run: `<file> (<start> to <end>): the machine was overloaded while this file ran: <reasons>`; or `the machine was not overloaded while this file ran`; or `machine load while this file ran is unknown`. States load, not cause.

## Stress check

`.github/workflows/ci.yml` `stress` job + `scripts/stress-tests.mjs`. Change: prevent-flaky-tests (decision 5).

Job:
- `if: github.event_name == 'pull_request'`, `needs: select`, `runs-on: ubuntu-latest`, `timeout-minutes: 25`.
- Permissions `contents: read`, `pull-requests: read` (job block replaces workflow permissions; both needed).
- Plan step `node scripts/stress-tests.mjs --plan --selection selection.json` writes `work=true|false` to `GITHUB_OUTPUT`; always writes job summary; ends success unless check fails.
- Check step `node scripts/stress-tests.mjs --selection selection.json`. Failed round → job red → `ci-result` red.
- `--report-only` stays script flag: failures become warnings, exit 0. Unused in CI.
- Reads `stress:skip` label live from PR API; unreadable labels → warning, check runs. Add label + re-run job skips without new push.

Files:
- Changed test files assigned to unit shards (`selection.changed` ∩ `selection.shards`, test-file suffix).
- Left out + listed: slow tier, `env-gated.json`, deleted files, files not run by unit shards.
- Changed files unknown (no `base`, `enumerated: false`) → warns, no file tested, passes.

Rounds:
1. One round without load; a failure fails the check. File running no test left out + listed.
2. Up to 10 rounds under load (`PI_STRESS_ROUNDS`), all tested files per round; each round own JSON report under `test-results/stress/`. Load = CPU workers (`PI_STRESS_CPU_WORKERS`, default 2 × cores) + one disk writer, stopped on script exit/signal.
3. Stop at 10 min (`PI_STRESS_LIMIT_MS`); round in progress not counted.
- Round fails on requested file not passed, missing/unreadable report, requested file missing from report, or error outside test. Only requested files count (vitest may run substring siblings).
- Failure exit 1; script `--report-only` turns failures into warnings, exit 0 (unused in CI). Fewer than 3 completed rounds with no failure → warning, exit 0.
- Calibration (2026-12-27): 3 CI runs, 44 stable files passed 5/8/5 completed rounds; test with 500 ms wait limit failed 10 of 10.
- Artifact `vitest-report-stress` — `test-results/stress`, 14 days, `overwrite: true`, `if: always() && work == 'true'`.



## Selection layers

Decision function: `scripts/test-selection/decide.mjs`, `decide()`. Pure, no I/O. Layer order = precedence. First layer selecting a file gets recorded (`selected[file] = layer`).

```mermaid
flowchart TD
  diff["changed files — git diff --no-renames"] --> forced{"forced full?"}
  forced -->|"workflow_dispatch / ci:full label / --full"| full["mode: full"]
  forced -->|no| glob{"global input changed?"}
  glob -->|yes| full
  glob -->|no| unmap{"unmapped file outside packages/?"}
  unmap -->|yes| full
  unmap -->|no| aff["mode: affected"]
  aff --> layers["graph + open-edge + always + path-literal + package-fallback + trigger-map"]
  layers --> slow{"slow-tier file, not edited?"}
  slow -->|yes| out["deselect, log"]
  slow -->|no| out2["keep"]
```

### full

Full mode selects every test. Triggers:

- Forced: `workflow_dispatch` (always full). PR label `ci:full` — takes effect next push. `--full` flag.
- Global input changed:
  - `pnpm-lock.yaml`, root `package.json`
  - any `vitest.*` config — incl. `vitest.workers.ts`, `vitest.budget-exclude.ts`, `packages/server/vitest.real-process-files.ts`
  - any `tsconfig*.json`
  - every project `setupFiles` / `globalSetup` entry (collected from resolved vitest projects)
  - `scripts/select-affected-tests.mjs`
  - `scripts/test-selection/**` except `timings.json`
- Unmapped file outside `packages/` — no trigger match, not covered-elsewhere.

### affected

`affected = graph ∪ open-edge ∪ always ∪ path-literal ∪ package-fallback ∪ trigger-map − slow-tier`

- `graph` — test file changed, or reached local module changed. Graph = vitest SSR transform graph. Built over root config AND `packages/server/vitest.real-process.config.ts`. Aliases, workspace `exports → src/`, per-project plugins resolve exactly as at run time. Per-module transform tolerance: module fails transform → recorded leaf (`leafErrors`), importer keeps other edges. Example leaf: `monaco-setup.ts` (`monaco-editor` entry unresolvable). Stock `vitest --changed` aborts whole walk on first error.
- `open-edge` — test or reached module holds computed (non-literal) `import()` → any change in that module's location selects the test.
- `always` — zero local deps → runs on every diff. ~183 files.
- `path-literal` — test source holds string literal naming a top-level entry or `packages/<p>`. Leading `./` / `../` stripped. Template literal counts up to first `${`. Heuristic only ever adds.
- `package-fallback` — unreached changed file under `packages/<p>/` → selects tests under `packages/<p>/` + tests whose graph enters it. `packages/<p>/package.json` change scoped same — package fallback, not full.
- `trigger-map` — `scripts/test-selection/triggers.json`. Glob → test globs. Matches EVERY changed file — reached or not, inside or outside `packages/`. Only adds. Covers readers graph + literal layers miss: repo-wide scanners (`packages/**`, `scripts/**` → all `scripts/__tests__`), `**/*.md` → dox-byte-gate, repo-hygiene (AGENTS.md byte cap), skill-frontmatter; `biome.json`, `knip*.json`. Unreached outside-`packages/` file with a trigger hit → not unmapped.
- `trigger-only` — `scripts/test-selection/trigger-only.json`. Skips the always-run layer for listed files. Other layers still select them. Listed file no other layer selects → `triggerOnlySkipped` in `selection.json`, row "trigger-only skips" in `select` summary. Existence + slow-tier overlap checked by `scripts/__tests__/test-selection-data.test.mjs` (`loadData()` shape-only; missing file → fail-open full run).
  - Listed: `plugin-boundary-real-tree.test.mjs`, `check-plugin-boundary-literals.test.mjs`, `check-flows-boundary.test.mjs`, `check-subagent-boundary.test.mjs`. Selected by `packages/**` / `scripts/**` diffs (trigger map + path literals). `docs/`, `openspec/`, `.github/`-only diffs skip them.
- `slow-tier` — `scripts/test-selection/slow-tier.json`. Entries + admission: see `## Slow tier`. Applied LAST, over every layer. Re-included when edited. Deselection logged.

### covered-elsewhere

`scripts/test-selection/covered-elsewhere.json`. Top-level locations only (`docs`, `openspec`, `tests`, …). Changed file there → adds nothing beyond always-run + literal readers.

### Phase routing

- Packaging scenarios: test source reads `process.env.RUN_CI_SCENARIOS` → runs only in `ci-scenarios`. Flag false only for OpenSpec-only diff (`changed.every(f => f.startsWith("openspec/"))`).
- Real-process phase files → `real-process` only.
- Rest → unit shards. Greedy longest-processing-time assignment over `scripts/test-selection/timings.json`. Unknown file weighs median of known timings.

## Fail-safe rules

Selector must never let CI run fewer tests. Every failure path → `mode: full`, exit 0.

- Selector error → full.
- Push base all-zero SHA (new branch) → full.
- Base not ancestor of head (force-push) → full.
- Missing base → full.
- Enumeration failure → `enumerated: false`. Unit shards fall back to `vitest --shard=n/4`. `ci-scenarios` keeps gated-file scan (no vitest needed).
- Diff = `git diff --no-renames`. Rename reports both sides. Deletions listed — test reading old path still selected.
- Each job runs `scripts/test-selection/verify-executed.mjs`. Assigned file absent from vitest JSON report → red. Filter matching nothing never reads green.
- Empty shard skips steps. Job succeeds.
- `ci-result` red when: `select` failed, any job failed/cancelled, expected job skipped. `skipped` counts success only for conditional job the selection did not expect (empty unit matrix, no real-process files, scenarios flag off).
- No `labeled` PR trigger. Label could otherwise publish fake-green `ci-result` — no new selection computed.

## Audit

Evidence of what a run skipped:

- `select` job summary (`GITHUB_STEP_SUMMARY`): mode, reason, per-layer counts, trigger-only skips, unmapped list, leaf errors, open edges, slow-tier deselections, no-timing share.
- Artifact `test-selection`: `selection.json` — file→layer map, shard assignment, `realProcess`, `ciScenariosFiles`. 14-day retention.
- Per-job vitest JSON reports: `vitest-report-unit-<n>`, `vitest-report-real-process`, `vitest-report-ci-scenarios`, `vitest-report-stress`. Uploaded `if: always()` — red run keeps its report. `overwrite: true` so a second attempt does not fail on an existing artifact name.
- PR rerun records: `rerun-record-unit-<n>-attempt-<a>` (90 days) — `incomplete` then `complete`, newest attempt wins. `host-load-unit-<n>-attempt-<a>` (14 days) — `test-results/host-load.json`. See PR rerun-once.

## Nightly safety net

`.github/workflows/nightly-tests.yml`. Cron `0 3 * * *` + `workflow_dispatch`. Full sharded suite incl. slow tier + `budget` job (see Budget lane).

`report` job — `scripts/test-selection/nightly-report.mjs`:

- failing files per job
- expected jobs with no report (cancelled/infra — never counted passing)
- bisect range since last green SCHEDULED develop run. Dispatch run never anchors.

Scheduled red → open/update single `nightly-tests` issue. Green → comment + close. First attempt red → deferred to one rerun (see Nightly rerun-once).

Emits `test-timings` artifact. Refresh `scripts/test-selection/timings.json` by hand from it — not committed automatically.

Trade-off: regression missed by selection surfaces in next nightly, not on the merge.

## Nightly rehearsal reporter (`nightly.yml`)

Reporter serves two workflows: `nightly-tests.yml` (default modes) and `nightly.yml` (`--jobs-only`). See change: schedule-release-rehearsal.
`nightly.yml` `report` job: `node scripts/test-selection/nightly-report.mjs --jobs-only --no-close-on-rerun --label nightly --name "Nightly Verdaccio build"`.
Flags:
- `--jobs-only`: verdict from `NEEDS_JSON`. No reports, no `timings.json`, no bisect-anchor query.
- `--label <label>`: issue label. Read only in jobs-only mode. Default `nightly-tests`.
- `--name <text>`: name in step-summary heading, headline, issue title, close comment. Read only in jobs-only mode.
- `--no-close-on-rerun`: re-run attempt never closes. Read only in jobs-only mode.
Verdict:
- Red: any needed job not `success`. `skipped` counts red.
- Red: `NEEDS_JSON` unset, empty, invalid JSON, or empty object.
- Failed-job list: `failure`, `cancelled`, `timed_out` from jobs API.
`nightly` issue rules:
- Scheduled, attempt 1, red: opens or updates the issue.
- Scheduled, attempt 1, green: comments and closes the issue.
- Scheduled, attempt >1, red: comments on open issue, or opens it if none. Body untouched.
- Scheduled, attempt >1, green: no issue call. Step summary only.
- Re-run never closes the issue.
- Dispatch (`GITHUB_EVENT_NAME` not `schedule`): step summary only. No issue call.
- Failed issue call: run summary `Issue call failed: <error>`, `::error::` annotation, exit 1.
- Recover failed issue call: re-run the `report` job.
- `nightly` label reserved for reporter. Open issue with that label adopted; closed on green.
Platform assumption unverified: re-run of scheduled run keeps `GITHUB_EVENT_NAME` `schedule`.
Check on first re-run after merge: `gh run view <id> --attempt 2 --json event` (design T-B18).

## Budget lane (`*.budget.test.*`)

Timing / size / memory budget tests. Blocking runs must never collect them.

### Contract

- File name: `*.budget.test.*` (code ext). `isBudgetFile()` in `scripts/test-selection/decide.mjs`: `/\.budget\.test\.[cm]?[jt]sx?$/`.
- `vitest.budget-exclude.ts` (repo root) exports `BUDGET_TEST_EXCLUDE` = `["**/*.budget.test.*"]`, or `[]` when `RUN_BUDGET_TESTS === "1"`. Imports nothing.
- `vitest.workers.ts` re-exports it. Parallel configs import via `vitest.workers`.
- 39 vitest config files reference `BUDGET_TEST_EXCLUDE`. 36 spread it (`...BUDGET_TEST_EXCLUDE`) into `test.exclude`.
- Serial-project configs (`deck3d`, `kb-extension`, `mockup-loop`, `electron`) import it from `../../vitest.budget-exclude` only. No `PARALLEL_MAX_WORKERS` edge.
- Root project `packages/electron/vitest.budget.config.ts` (name `electron-budget`, include `src/**/*.budget.test.ts`) collects electron budget files under `test:budget`.
- 179 `*.budget.test.*` files.
- Only `npm run test:budget` sets `RUN_BUDGET_TESTS=1`. Runs `vitest run --no-file-parallelism --passWithNoTests .budget.test.` (root config).
- Lane-judging scripts never set it.

### Selector

- `decide()` drops budget files from unit shards, `real-process` and `ci-scenarios` lists.
- Budget list = filename scan of `git ls-files` (`scanBudgetFiles()`), not the vitest index. Output: `selection.json` `budgetFiles`.
- Assigned via `assigned.mjs <selection> budget`.

### Blocking check (`ci` job)

- Step: `node scripts/check-budget-lane.mjs`. Never sets `RUN_BUDGET_TESTS`.
- Fails (exit 1) when:
  - `vitest list --filesOnly` (root, and `packages/server/vitest.real-process.config.ts`) lists a budget file.
  - tracked budget file sits in no root-config project that excludes it with the budget entry.
  - static include/exclude judgement disagrees with vitest collection (matcher drift).
- `GITHUB_ACTIONS` set → each finding also `::error file=<path>::`.
- `--root <dir>` → fixture tree (tests only).

### Nightly `budget` job (`nightly-tests.yml`)

- `runs-on: ubuntu-latest`, `needs: select`, `timeout-minutes: 45`. Measured run 46872249771: 20.2 min serial. 2 × 20.2 rounded up to 5 = 45. Below `unit` 50 → D and watchdog W unchanged (see Nightly rerun-once). Above 50 would move both.
- Serial: `pnpm run test:budget <assigned files>`, `BLENDER_WASM_E2E=1`.
- Job env `PLAYWRIGHT_BROWSERS_PATH=/home/runner/.cache/ms-playwright`. `test:budget` runs under throwaway `HOME`; without it chromium-gated budget files self-skip → strict verify red.
- Setup: `pnpm install --frozen-lockfile`, Playwright chromium, asserts `packages/client/dist/index.html`, blender runtime cache.
- Empty assignment still runs (`--passWithNoTests`) → always uploads `vitest-report-budget`.
- `verify-executed.mjs … budget` strict: zero-assertion or skipped assigned file → red.
- In `report` `needs` and `--expected` list.

### Blocking assertion guard (`ci` job)

- Step "Budget assertion guard": `node scripts/check-budget-assertions.mjs`. Blocking, exit 1 on finding.
- Also run by ship-it step 4.4 and by `npm test` (`scripts` wrapper test: strict whole-tree, exit 0, no baseline file).
- Finds upper-bound assertions on clock / memory readings in blocking test files. Readings: `performance.now`, `Date.now`, `new Date()` arithmetic, `process.hrtime`, `process.uptime`, `process.memoryUsage`, `getHeapStatistics`, `process.resourceUsage`, `rssBytes`, `startLagMonitor`.
- Scope: git-tracked `*.test.{ts,tsx,mts,mjs,js}` minus `tests/e2e/`, `qa/`, `**/fixtures/**`, `*.budget.test.*`.
- Strict mode: `::error file=<path>,line=<n>::` per hit. With `GITHUB_STEP_SUMMARY`: `### Budget assertions in blocking lanes: <n>` + table.
- `--warn`: exit 0, `::warning` annotations. Mode kept; no CI step uses it.
- `--list`: every hit; allow-listed ones show entry + reason. Exit 0.
- Escape routes:
  - `LIVENESS_ALLOW`: 21 entries. Key = file + caseTitle + normalized assertion. Reason names spawned process and timeout. Must match exactly one hit; else finding.
  - `// budget-exempt: <reason>` marker. Refused on durations / memory. 2 in tree.
  - `MEASUREMENT_GATES`: `KB_MEASURE`, `DECK3D_GPU_MEASURE`.
  - `DECK3D_GPU_MEASURE=1`: gates `packages/deck3d/src/render/__tests__/p1-build-budget.gpu.test.ts`. GPU-host bound; `ubuntu-latest` has no GPU. Moved out of nightly budget lane. See change: calibrate-nightly-budgets-to-runner.
- Fix for a hit: move test to `*.budget.test.*` (nightly lane), or assert behaviour not time.
- Not detected: measurements in helpers, child processes, aliased readings, hand-thrown failures, Promise.race timeouts.
- See change: migrate-budget-assertions.

### Concurrency: `nightly-tests.yml` has none

- No `concurrency` group, workflow or job level. Intentional.
- GitHub keeps one pending run per group; a queued run cancels the pending one.
- Group would let a 03:00 cron or a dispatch displace the other: night with no report, no rerun.
- Dispatch + scheduled runs may overlap: jobs on separate VMs; only `schedule` writes the issue; `test-timings` per run.

## Nightly rerun-once

Flaky-tolerant red night. Change: stabilize-blocking-test-lanes (D7).

Files:

- `.github/workflows/nightly-tests.yml` — attempts 1 and 2, `report` job.
- `.github/workflows/nightly-tests-rerun.yml` — `workflow_run` rerun.
- `.github/workflows/nightly-tests-watchdog.yml` — backstop.
- `scripts/test-selection/nightly-report.mjs` — reporter.

### Flow

1. Attempt 1 `report`: `nightly-report.mjs --defer-first-attempt`.
2. Writes `reports/attempt-1.json` = `{deferred, failingTests, failedJobs, noReport}`.
3. `deferred = true` only when all hold:
   - night is red.
   - event `schedule`.
   - `nightly-tests-rerun.yml` and `nightly-tests-watchdog.yml` both `state: active`.
   - reporter ran at or before 04:05 UTC (`DEFER_DEADLINE_UTC_MINUTE` = 245) on the run's UTC creation date.
4. Uploads artifact `nightly-attempt-1` (`attempt-1.json`, 30 days). Attempt 1 only.
5. Deferred → no issue written yet; step summary says `RED — first attempt deferred`.
6. `nightly-tests-rerun.yml` (`workflow_run`, completed `Nightly tests`):
   - runs when conclusion `failure` or `cancelled`, `run_attempt == 1`, event `schedule`, branch `develop`.
   - downloads `nightly-attempt-1`; `jq -e '.deferred == true'`.
   - `true` → `gh run rerun <id> --failed`.
   - missing or unparsable record → job red (exit 1); watchdog covers.
   - `permissions: {}` top; job `actions: write` only. No checkout, no cache.
   - runs default-branch copy of the file.
7. Attempt 2 `report`: `--previous previous` reads the record. Download `continue-on-error`.
8. Attempt 2 record missing: attempt 1 not a red scheduled run → note only. Otherwise → forced red, note `first-attempt record unavailable — passed-on-rerun not computed`.
9. Attempt 2 writes the issue: red → create/update; green → comment + close.

### Passed on rerun (flaky)

Section in issue body (red) and close comment (green). Only when a list is non-empty.

- Tests: failed on attempt 1, not failing on rerun. File-level failure (no assertion) passes when whole file no longer fails. Job must have a report on rerun.
- Jobs: not `success` on attempt 1 (failed, or no report), `success` on rerun, every related shard reported.

### Watchdog (`nightly-tests-watchdog.yml`)

- Cron `47 7 * * *` (07:47 UTC) + `workflow_dispatch` (`--dry-run`: prints only).
- Latest scheduled develop run not `success`, and no open `nightly-tests` issue names its run URL → opens/updates issue. Reason: `rerun not performed or not reported`.
- Run started more than 24 h ago → nothing.
- Run still in progress at 07:47 → reported red. Later green → its report closes issue.
- Permissions: `contents: read`, `issues: write`, `actions: read`.

### Worst-case timing

Inputs: `select` 15, `unit` 50, `real-process` 30, `ci-scenarios` 40, `budget` 10, `report` 10, `rerun` 5 (`timeout-minutes`). `budget` = 45 < `unit` 50 → longest test job unchanged.

- A = attempt length = `select` + longest test job + `report` = 15 + 50 + 10 = 75 min.
- C = 03:00 UTC cron.
- D = deferral deadline 04:05 UTC (245) = C + 15 + 50.
- E = worst-case rerun end = D + `report` + R + A = 245 + 10 + 5 + 75 = 05:35 UTC.
- W = watchdog 07:47 UTC = E + 2 h 12 min.
- Contract test (`nightly-tests-workflow-contract.test.ts`) asserts `D ≥ C + select + longest test job` and `W ≥ D + report + R + A + 120 min`, from parsed workflows + exported constant.
- Not measured: GitHub schedule start delay, `workflow_run` delivery, rerun job queue time.
- Attempt 1 reporter past D (UTC creation date, next day included): no defer, reports itself.
- Manual re-run: outside bound; writes issue as own report only.

### Reporter flags (`nightly-report.mjs`)

- `--reports <dir>` (required in report mode): reads `vitest-report-<job>/*.json`; writes `timings.json`.
- `--expected <k1,k2,…>` (required in report mode): jobs with no report count red.
- `--defer-first-attempt`: attempt-aware. Attempt 1 writes `attempt-1.json`; attempt ≥ 2 reads `--previous`.
- `--previous <dir>`: dir holding `attempt-1.json`.
- `--watchdog`: reads no reports; checks latest scheduled run.
- `--dry-run`: with `--watchdog`, no issue write.
- `--jobs-only`: `nightly.yml` `report` job. Verdict from `NEEDS_JSON`. Ignores all other mode flags.
- `--label <label>`, `--name <text>`, `--no-close-on-rerun`: jobs-only mode only. See Nightly rehearsal reporter.
- Usage error (missing `--reports`/`--expected`) → exit 1.
- Env: `NEEDS_JSON`, `GITHUB_RUN_ATTEMPT`, `GITHUB_EVENT_NAME`, `GITHUB_STEP_SUMMARY`.

## Slow tier (`scripts/test-selection/slow-tier.json`)

Slow files stay out of the default lane. Change: purge-low-signal-tests (D2, D3, D5, D6).

- Admission (D3): test file, median ≥10 s run alone, ≥1 assertion.
- Manifest: JSON array of repo-relative posix paths. 19 entries. Source of truth: `scripts/test-selection/slow-tier.json` (not copied here).
- Run scope:
  - Local `npm test`: switch unset → tier excluded.
  - PR (affected, global-input full, `ci:full`): only slow files the diff edits.
  - Nightly, `ci.yml` `workflow_dispatch`, release gate (`publish.yml`): all slow files.
  - `npm run test:slow`: all 19 files / 720 tests, ~10 min.
- Entry constraints (`scripts/check-slow-tier-lane.mjs`, blocking `ci` job, after budget lane check):
  - git-tracked
  - not `*.budget.test.*`
  - not listed in `packages/server/vitest.real-process-files.ts`
  - does not read `process.env.RUN_CI_SCENARIOS`
  - project-relative path unique across vitest projects
  - `*.test.*` / `*.spec.*`, exists, no whitespace or glob char (`slow-tier-args.mjs`)
- Exclusion on command line only, never in a vitest config. Selector test index keeps seeing every file.
- `scripts/slow-tier-args.mjs`:
  - default: prints `--exclude <project-relative path>` pairs
  - `RUN_SLOW_TESTS=1`: prints nothing
  - `--list`: prints manifest entries, switch ignored
  - invalid manifest: stderr, exit 1, `vitest` never starts (fail closed)
- `npm run test:parallel`: `SLOW_ARGS=$(node scripts/slow-tier-args.mjs) && … vitest run $SLOW_ARGS`.
- `npm run test:slow`: `FILES=$(node scripts/slow-tier-args.mjs --list) && RUN_SLOW_TESTS=1 … vitest run $FILES`.
- `RUN_SLOW_TESTS=1` set ONLY in:
  - `ci.yml` unit-shard step `vitest (assigned files)`
  - `nightly-tests.yml` step `vitest (assigned files)`
  - `publish.yml` `ci-checks` step `pnpm test (failed files re-run once)`
  - `npm run test:slow`
  - `scripts/check-slow-tier-lane.mjs` children (both states)
- Selection (`scripts/select-affected-tests.mjs`):

| Mode | Slow files kept |
|---|---|
| `--full --include-slow-tier` (nightly; `ci.yml` `workflow_dispatch`) | all |
| affected PR, global-input full, `ci:full` (`--full --base … --merge-base`) | only slow files the diff edits |
| failure-forced full (unresolvable base, graph build error, bad rule file) | all (fail open) |

- Audit: `slowTierDeselected` list + `counts.slowTierDeselected`.
- Repro of slow file from shard: `RUN_SLOW_TESTS=1 pnpm run test:parallel <file>`.

## Local reproduction

```sh
node scripts/select-affected-tests.mjs --base origin/develop --merge-base --out /tmp/selection.json
```

~7 s.

## Maintaining selection data

- Outside-packages input read via dynamic path → add `triggers.json` entry.
- `scripts/__tests__/test-selection-data.test.mjs` rejects stale entries: trigger glob matching no tracked file, trigger test glob matching no test, covered-elsewhere entry non-top-level or nonexistent, slow-tier entry not an existing test file.
- Slow-tier addition needs measured duration in PR.

## Collection completeness

`packages/shared/src/__tests__/test-collection-completeness.test.ts`.

- Every test-bearing `packages/*` dir → collected by root `vitest.config.ts` `test.projects`, or listed in its `EXCLUDED` map with reason.
- `EXCLUDED`: `electron` (only `vitest.build-contract.config.ts` runs under root runner; rest depend on ambient PATH/mocks never wired up), `pi-forms-bpmn` (no package-root vitest config; tests belong to nested non-workspace project).
- Five packages (36 files) sat outside root `projects` before the change. Selector inherits blind spot — selects from projects vitest resolves.
- No per-file quarantine. Collected package red → fix files, or exclude whole package.
