# Tasks

Every test task below comes from `test-plan.md`, cited by row id. Tests marked "remapped L1 → scripts/__tests__" are there because the configured L1 glob does not cover the selector tests' existing home.

## 1. Strict executed-check for environment-gated files

Blocked by: none

- [x] 1.1 Audit `packages/blender/src/__tests__/real-binary.test.ts` and `real-lifecycle.test.ts` for any intentional per-platform `skipIf`. Exclude or split any suite that has one (design Risks). Then add `scripts/test-selection/env-gated.json` with the two literal paths. Verify with the test in 1.2.
- [x] 1.2 Test, seam: env-gated data (remapped L1 → scripts/__tests__). Exemplar: `scripts/__tests__/test-selection-data.test.mjs`. The `env-gated.json` entries are checked. → every entry exists, is a literal path and does not match `*.budget.test.*` (test-plan #E11).
- [x] 1.3 Implement strict-per-file in `scripts/test-selection/verify-executed.mjs` (D5). It reads `env-gated.json` from the checkout. Verify with 1.4.
- [x] 1.4 Test, seam: `verifyExecuted()` (remapped L1 → scripts/__tests__). Exemplar: `scripts/__tests__/budget-lane.test.mjs`. Three report cases are checked:
  - env-gated `real-binary.test.ts` with 2 skipped cases in `unit-2` → fails naming it;
  - a non-gated file with 1 skip in `unit-2` → passes;
  - a skip in `budget` → still fails.

  (test-plan #E9)
- [x] 1.5 Port the cases from `scripts/__tests__/assert-blender-real-executed.test.mjs` into the verify-executed tests. Verify they pass; the old files are deleted in 4.1.
- [x] 1.6 Update the `scripts/test-selection/AGENTS.md` rows (`env-gated.json`, `verify-executed.mjs`). Verify with the dox byte gate test.

## 2. Python quick tier runs as pooled wrappers

Blocked by: 1

- [x] 2.1 Implement `packages/shared/src/test-support/run-pytest.ts` (D1, D2):
  - the uv command with `--no-project`, `--python 3.14`, `--with pytest`, the dependencies, absolute paths and `--ignore`;
  - cwd at the repo root;
  - `UV_CACHE_DIR` and `UV_PYTHON_INSTALL_DIR` under `os.tmpdir()/pi-uv-cache`;
  - the toolchain checks, with skip or throw depending on `PI_PYTEST_REQUIRED`;
  - throws on a non-zero exit or a `SKIPPED` summary line.

  Verify with 2.2 to 2.5.
- [x] 2.2 Test, seam: `run-pytest.ts`, L1, in `packages/shared/src/test-support/__tests__/run-pytest.test.ts`. Exemplar: `packages/shared/src/test-support/__tests__/slow-git-shim.test.ts` (fake binary on PATH). Cases: `uv` absent, and ffmpeg absent when requested, each with `PI_PYTEST_REQUIRED` unset and with `1`. → unset: vitest skip with a reason naming `uv` / `ffmpeg`; `1`: throws naming `uv` / `ffmpeg` (test-plan #E12).
- [x] 2.3 Test, seam: `run-pytest.ts`, L1, same file. Exemplar: `packages/shared/src/test-support/__tests__/slow-git-shim.test.ts`. Input: `{ testsDir, requirements, ignore:[deep], ffmpeg:true }`, with a fake `uv` that records argv and env. → argv has `--no-project`, `--python 3.14`, `--with pytest`, `--with-requirements <abs>`, the absolute tests dir and `--ignore=<abs deep>`; env `UV_CACHE_DIR` and `UV_PYTHON_INSTALL_DIR` are under `os.tmpdir()/pi-uv-cache`; cwd is the repo root (test-plan #E13).
- [x] 2.4 Test, seam: `run-pytest.ts`, L1, same file. Exemplar: `packages/shared/src/test-support/__tests__/slow-git-shim.test.ts`. The fake `uv` exits 1 and prints `FAILED tests/test_x.py::test_a`. → throws with a message containing that line (test-plan #X1).
- [x] 2.5 Test, seam: `run-pytest.ts`, L1, same file. Exemplar: `packages/shared/src/test-support/__tests__/slow-git-shim.test.ts`. The fake `uv` exits 0 and prints `SKIPPED [1] tests/test_edit.py:138: ffmpeg not found`. → throws naming `tests/test_edit.py:138` (test-plan #X2).
- [x] 2.6 Add `@blackbelt-technology/pi-dashboard-shared` as a devDependency of `music-production` and `omni-embed`. Verify `pnpm install --frozen-lockfile` after the lockfile update, and the Biome undeclared-dependency check.
- [x] 2.7 Add the four wrappers from the D1 table. Each wrapper:
  - sets its own dependencies, its ffmpeg need (music and video) and its deep-tier ignore list (music ignores `tests/test_analysis_deep.py`);
  - sets a 10-min per-test timeout;
  - builds paths with `path.join(pkgRoot, …)`, never with `../` literals.

  Then append the four wrappers to `env-gated.json`. Verify with 1.2 and 2.8.
- [x] 2.8 Test, seam: wrapper run, L1, `packages/music-production/src/__tests__/pytest-quick-tier.test.ts` itself. Exemplar: `packages/music-production/src/__tests__/` (an existing package test). Run `PI_PYTEST_REQUIRED=1 npx vitest run <wrapper>` with uv and ffmpeg present. → passes; the pytest summary shows 0 skipped and no `test_analysis_deep.py` node ids (test-plan #E18).
- [x] 2.9 Test, seam: selector graph (remapped L1 → scripts/__tests__). Exemplar: `scripts/__tests__/select-affected-tests-graph.test.mjs`. Diff `["packages/music-production/scripts/edit.py"]` → the music `pytest-quick-tier.test.ts` is selected, and the omni, video and doc-converter wrappers are not (test-plan #E6).
- [x] 2.10 Test, seam: selector graph (remapped L1 → scripts/__tests__). Exemplar: `scripts/__tests__/select-affected-tests-graph.test.mjs`. Diff `["packages/video-production/.pi/skills/footage-redaction/scripts/redact.py"]` → `pytest-redaction.test.ts` is selected (test-plan #E7).
- [x] 2.11 Update `ci.yml` `unit` (D3):
  - add `astral-sh/setup-uv`, the apt `ffmpeg` step and the `pi-uv-cache` `actions/cache` step, gated on `assigned.txt` naming a `pytest-*.test.ts` wrapper or on an unenumerated selection;
  - set `PI_PYTEST_REQUIRED=1` on the vitest step.

  Verify with 2.12.
- [x] 2.12 Test, seam: workflow contract, L1. Rewrite `packages/shared/src/__tests__/ci-music-pytest.test.ts` and `ci-omni-pytest.test.ts`. Exemplar: `packages/shared/src/__tests__/ci-affected-selection-contract.test.ts`. Against the parsed `ci.yml` `unit` job:
  - `setup-uv`, ffmpeg and the uv cache steps carry an `if` on the `pytest-` grep or on unenumerated;
  - the vitest env has `PI_PYTEST_REQUIRED: "1"`;
  - the four wrapper files exist.

  (test-plan #E15, Python half)
- [x] 2.13 Update the package `AGENTS.md` rows and READMEs that name `music-pytest` or `omni-pytest` (`music-production`, `omni-embed`, `video-production`, `document-converter`), and add rows for the new wrappers and `run-pytest.ts`. Verify that `grep -rn 'music-pytest\|omni-pytest' packages/*/README.md packages/*/AGENTS.md` returns nothing stale.

## 3. Blender package runs in the ubuntu pool and in the macOS/Windows pool

Blocked by: 1

- [x] 3.1 Add `scripts/test-selection/os-pool.json` (D4 shape). Add it to the strict set in `loadData()` (`scripts/select-affected-tests.mjs:66`) and to the fixture data dirs of `select-affected-tests-cli.test.mjs`. Implement `osPool` in `decide.mjs`. Add the `os-pool.json` row to `scripts/test-selection/AGENTS.md`. Verify with 3.2 to 3.5.
- [x] 3.2 Test, seam: `decide()` (remapped L1 → scripts/__tests__). Exemplar: `scripts/__tests__/select-affected-tests.test.mjs`. Index: 3 non-budget tests plus `real-binary.budget.test.ts` under `packages/blender`; the diff reaches only `jobs.test.ts`. → `osPool` holds the 3 non-budget tests, and `jobs.test.ts` is in a unit shard (test-plan #E1).
- [x] 3.3 Test, seam: `decide()` (remapped L1 → scripts/__tests__). Exemplar: `scripts/__tests__/select-affected-tests.test.mjs`. Same index; diff `[".github/workflows/ci.yml"]`. → `osPool` holds the 3 non-budget blender tests (test-plan #E2).
- [x] 3.4 Test, seam: `decide()` (remapped L1 → scripts/__tests__). Exemplar: `scripts/__tests__/select-affected-tests.test.mjs`. Diff `["docs/ci.md"]`. → `osPool` is `[]` and no `pytest-*.test.ts` is in any shard (test-plan #E3).
- [x] 3.5 Test, seam: `decide()` (remapped L1 → scripts/__tests__). Exemplar: `scripts/__tests__/select-affected-tests.test.mjs`. Full mode, with `slow-tier.json` listing one blender test, without `--include-slow-tier`. → `osPool` excludes the slow-tier file and the budget file (test-plan #E4).
- [x] 3.6 Implement in `scripts/select-affected-tests.mjs`:
  - the `unenumeratedFull()` filename scan;
  - the `loadData()` failure fallback with the scanned pool;
  - the `os_pool` output and the `osPool` audit-summary line.

  Add `os-pool` to the `assignment()` exemption (`scripts/test-selection/assigned.mjs:22`) and to `assignedFor()` plus the header comment in `verify-executed.mjs`. Update the exact-outputs assertion in `ci-affected-selection-contract.test.ts:59-61` to add `os_pool`. Verify with 3.7 to 3.9.
- [x] 3.7 Test, seam: `unenumeratedFull()`/CLI plus `assignment()` (remapped L1 → scripts/__tests__). Exemplar: `scripts/__tests__/select-affected-tests-cli.test.mjs`. Selector forced unenumerated (vitest startup error fixture), then `assignment(selection,"os-pool")`. → `osPool` = the scanned non-budget blender tests, `os_pool=true`, and `assigned.txt` lists them (not empty, not the whole suite) (test-plan #E5).
- [x] 3.8 Test, seam: CLI (remapped L1 → scripts/__tests__). Exemplar: `scripts/__tests__/select-affected-tests-cli.test.mjs`. Fixture data dir with a malformed `os-pool.json`. → `mode: full` with the reason naming the data error, `os_pool=true`, and `osPool` = the scanned non-budget `packages/blender` tests (test-plan #X3).
- [x] 3.9 Test, seam: `assignedFor()` / `verify-executed` main (remapped L1 → scripts/__tests__). Exemplar: `scripts/__tests__/budget-lane.test.mjs`.
  - Selection `osPool: [a,b]` and an unenumerated selection, with `assignedFor("os-pool")` → returns `[a,b]`, unenumerated still checks the files, and an unknown key still throws (test-plan #E10).
- [x] 3.10 Test, seam: `verify-executed` main (remapped L1 → scripts/__tests__). Exemplar: `scripts/__tests__/budget-lane.test.mjs`. An `os-pool` report where `real-lifecycle.test.ts` executed 0 cases (JSPI unavailable). → exit 1 naming `real-lifecycle.test.ts` (test-plan #X4).
- [x] 3.11 Implement `unit-macos` and `unit-windows` in `check-result.mjs expectedJobs()` (D6). Verify with 3.12.
- [x] 3.12 Test, seam: `checkResult()` (remapped L1 → scripts/__tests__). Exemplar: `scripts/__tests__/select-affected-tests-cli.test.mjs`. Inputs and expected results:
  - empty pool, `unit-macos` skipped → ok;
  - pool of 3, skipped → problem "unit-macos: skipped but the selection expected it to run";
  - pool of 3, failure → problem "unit-macos: failure";
  - unenumerated, skipped → problem naming `unit-macos`.

  (test-plan #E8)
- [x] 3.13 Update `ci.yml`:
  - in `unit`, set `BLENDER_WASM_E2E=1` on the vitest step and add both Blender runtime cache steps (locate plus `actions/cache`), gated on `assigned.txt` naming a `packages/blender/` test or on unenumerated;
  - add the `unit-macos` and `unit-windows` jobs exactly as in D4;
  - add both jobs to `ci-result.needs`.

  Verify with 3.14 to 3.16.
- [x] 3.14 Test, seam: workflow contract, L1. Extend `packages/shared/src/__tests__/ci-affected-selection-contract.test.ts`. Exemplar: the file itself. Against the parsed `ci.yml`, `unit-macos` and `unit-windows`:
  - gate at job level on `needs.select.outputs.os_pool`;
  - set `timeout-minutes: 45` and no `RUN_SLOW_TESTS`;
  - download `test-selection`;
  - run `node node_modules/vitest/vitest.mjs run --project`, never `test:parallel`;
  - upload the report with `if: always()`.

  Also check the `select` outputs = `ci_scenarios, has_real_process, mode, os_pool`. Rewrite E11 (`:243-244`) to check that `ci-result.needs` ⊇ {`unit-macos`, `unit-windows`, `ci-scenarios`} (test-plan #E14).
- [x] 3.15 Test, seam: workflow contract, L1, same file. Exemplar: `packages/shared/src/__tests__/ci-affected-selection-contract.test.ts`. `unit` job: both Blender cache steps gated on `packages/blender/`, and the vitest env has `BLENDER_WASM_E2E: "1"` (test-plan #E15, Blender half).
- [x] 3.16 Test, seam: workflow contract, L1. Extend `packages/shared/src/__tests__/ci-vitest-report-artifact.test.ts` `cases`. Exemplar: the file itself. → `unit-macos` and `unit-windows` upload `vitest-report-unit-macos` / `-unit-windows` on success and on failure (test-plan #E16). Also run `no-bash-on-windows.test.ts` and verify it passes with `unit-windows` present.

## 4. Remove the satellite jobs

Blocked by: 2, 3

- [x] 4.1 Delete:
  - the `music-pytest`, `omni-pytest` and `blender-real` jobs and their `ci-result.needs` entries;
  - `scripts/blender-real-gate.mjs` and `scripts/__tests__/blender-real-gate.test.mjs`;
  - `scripts/assert-blender-real-executed.mjs` and its test.

  Update:
  - `scripts/check-budget-assertions.mjs:99`;
  - `scripts/__tests__/select-affected-tests-cli.test.mjs:356`;
  - the `vitest.config.ts:104-107` comments;
  - the job list in `ci-affected-selection-contract.test.ts:105`;
  - the `timings.json` key for a renamed contract test;
  - the `scripts/AGENTS.md` and `scripts/__tests__/AGENTS.md` rows.

  Verify that `grep -rn 'blender-real-gate\|assert-blender-real-executed\|music-pytest\|omni-pytest\|blender-real' .github scripts packages docs .pi openspec/specs` returns only intentional history mentions (for example `pi-blender-real-` in `packages/blender/src/__tests__/helpers/real-binary-session.ts:17`), and that `npm test` is green. The contract half is covered by 3.14 (test-plan #E14: no removed job in `ci-result.needs`).
- [x] 4.2 Check repository rulesets for the removed checks: `gh api repos/{owner}/{repo}/rulesets`, then each ruleset's required checks. Verify none names a removed job; if one does, switch it to `ci-result`.
- [x] 4.3 Update the `nightly-tests.yml` unit lanes (D7): uv, ffmpeg, both Blender cache steps, `BLENDER_WASM_E2E=1` and `PI_PYTEST_REQUIRED=1`. Add no OS lanes. Verify with 4.4.
- [x] 4.4 Test, seam: workflow contract, L1. Extend `packages/shared/src/__tests__/nightly-tests-workflow-contract.test.ts`. Exemplar: the file itself. Against the parsed `nightly-tests.yml`: the unit lanes have uv, ffmpeg, both Blender cache steps, `BLENDER_WASM_E2E=1` and `PI_PYTEST_REQUIRED=1`, and no job runs on `macos-*` or `windows-*` (test-plan #E17).
- [x] 4.5 Update the `.github/workflows/ci.yml.AGENTS.md` and `.github/workflows/AGENTS.md` rows, and the job taxonomy in `.pi/skills/ci-troubleshoot`. Verify with the dox byte gate and skill-frontmatter tests.
- [x] 4.6 DocScribe:
  - rewrite the `docs/ci.md` Overview (mermaid job graph, job list) and the `docs/blender-wasm.md` CI section for the pooled wrappers and the OS pool;
  - promote durable decisions D1 (per-package pytest wrappers) and D4 (OS pool fed by a package manifest).

  Verify that `docs/` no longer names the removed jobs.

## 5. Integration

Blocked by: 4

- [x] 5.1 Test, ci level (`.github/workflows/ci.yml`): push the PR with the `ci:full` label. → the 4 unit shards, `unit-macos`, `unit-windows` and `ci-result` are all `success`, and the 4 wrappers and 2 real suites appear as executed in the vitest reports (test-plan #X5). Record the Blender and wrapper durations in `scripts/test-selection/timings.json` and check the shard spread.
- [x] 5.2 (deferred to post-merge verification on the first matching develop push — a PR diff always selects `full` here; user decision) Test, ci level (`.github/workflows/ci.yml`): push a docs-only commit. → `unit-macos` and `unit-windows` conclude `skipped` with no runner, no unit shard log contains `setup-uv`, and `ci-result` is `success` (test-plan #X6).
- [x] 5.3 (deferred to post-merge verification on the first matching develop push — a PR diff always selects `full` here; user decision) Test, ci level (`.github/workflows/ci.yml`): push a `.py`-only commit under `packages/omni-embed/`. → `test-selection` lists the omni wrapper as the only `pytest-*` file, `setup-uv` runs on exactly one shard, and both OS jobs are `skipped`. The `packages/**` trigger still selects `scripts/__tests__/*` (test-plan #X7).
