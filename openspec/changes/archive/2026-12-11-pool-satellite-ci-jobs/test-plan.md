# Test Plan — pool-satellite-ci-jobs

Stage: design   Generated: 2026-12-10

Level note: the configured L1 glob is `packages/*/**/__tests__/*.test.ts`. Selector tests live in `scripts/__tests__/*.test.mjs`, which no configured level covers. Rows tagged `L1 (scripts)` are remapped from L1 to the existing selector test home `scripts/__tests__/`, where every `select-affected-tests*` test already lives.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | OS-bound packages … macOS and Windows pool | EP | L1 (scripts) | automated | index with 3 non-budget tests and 1 `real-binary.budget.test.ts` under `packages/blender`; diff touches a module only `jobs.test.ts` reaches | `decide()` in affected mode | `osPool` holds the 3 non-budget blender tests (not the budget file); `jobs.test.ts` is in a unit shard |
| E2 | OS-bound packages … (alsoWhenChanged) | EP | L1 (scripts) | automated | same index; diff = `[".github/workflows/ci.yml"]` | `decide()` | `osPool` holds the 3 non-budget blender tests |
| E3 | OS-bound packages … / Python wrappers not always-run | EP | L1 (scripts) | automated | diff = `["docs/ci.md"]` | `decide()` | `osPool` is `[]`; no `pytest-*.test.ts` file is in any shard |
| E4 | Budget files never enter the OS pool (full mode, slow tier) | BVA | L1 (scripts) | automated | full mode; `slow-tier.json` lists one blender test; selector run without `--include-slow-tier` | `decide()` | `osPool` excludes the slow-tier file and the budget file |
| E5 | An unenumerated selection still fills the OS pool | state-transition | L1 (scripts) | automated | selector forced unenumerated (vitest startup error fixture) | CLI run, then `assignment(selection,"os-pool")` | `selection.osPool` = filename-scanned non-budget blender tests; output `os_pool=true`; `assigned.txt` lists them (not empty, not whole suite) |
| E6 | Python quick-tier suites run as selected pool tests | EP | L1 (scripts) | automated | diff = `["packages/music-production/scripts/edit.py"]` | `decide()` (graph fixture) | music `pytest-quick-tier.test.ts` selected; omni/video/doc-converter wrappers not selected |
| E7 | Python quick-tier suites … (package `.pi/`) | EP | L1 (scripts) | automated | diff = `["packages/video-production/.pi/skills/footage-redaction/scripts/redact.py"]` | `decide()` | `pytest-redaction.test.ts` selected |
| E8 | Aggregate treats OS-pool jobs as conditional | decision-table | L1 (scripts) | automated | (osPool empty, unit-macos skipped) · (osPool 3, skipped) · (osPool 3, failure) · (unenumerated, skipped) | `checkResult()` | ok · problem "unit-macos: skipped but the selection expected it to run" · problem "unit-macos: failure" · problem names unit-macos |
| E9 | Every shard proves it ran … (env-gated strict) | decision-table | L1 (scripts) | automated | report: env-gated `real-binary.test.ts` with 2 skipped cases in `unit-2`; non-gated file with 1 skip in `unit-2`; any file with a skip in `budget` | `verifyExecuted()` | fail naming `real-binary.test.ts` · pass · fail (budget unchanged) |
| E10 | Every shard proves it ran … (os-pool key) | state-transition | L1 (scripts) | automated | selection with `osPool: [a,b]`; and an unenumerated selection | `assignedFor("os-pool")`, `main` for `os-pool` | returns `[a,b]`; unenumerated still checks files (no early return); unknown key still throws |
| E11 | Environment-gated list integrity | EP | L1 (scripts) | automated | `scripts/test-selection/env-gated.json` | data test | every entry exists on disk, is a literal path (no `*`), none matches `*.budget.test.*` |
| E12 | Pytest wrappers required only where CI asks | decision-table | L1 | automated | `uv` absent × `PI_PYTEST_REQUIRED` unset/`1`; ffmpeg absent (requested) × flag unset/`1` | `runPytest()` | unset → vitest skip with reason naming `uv` / `ffmpeg`; `1` → throws naming `uv` / `ffmpeg` |
| E13 | Python quick-tier suites … (command shape) | EP | L1 | automated | `{ testsDir, requirements, ignore:[deep], ffmpeg:true }` | `runPytest()` with a fake `uv` on PATH recording argv and env | argv contains `--no-project`, `--python 3.14`, `--with pytest`, `--with-requirements <abs>`, absolute tests dir, `--ignore=<abs deep>`; env has `UV_CACHE_DIR` and `UV_PYTHON_INSTALL_DIR` under `os.tmpdir()/pi-uv-cache`; cwd = repo root |
| E14 | ci-cd "CI workflow on push and PR" + OS jobs (D4) | EP | L1 | automated | parsed `.github/workflows/ci.yml` | contract test | `unit-macos`/`unit-windows`: job `if` reads `needs.select.outputs.os_pool`; `timeout-minutes: 45`; no `RUN_SLOW_TESTS`; download `test-selection`; vitest via `node node_modules/vitest/vitest.mjs run --project`; no `test:parallel`; report upload `if: always()`; `select.outputs` keys = `ci_scenarios, has_real_process, mode, os_pool`; `ci-result.needs` ⊇ {unit-macos, unit-windows, ci-scenarios} and has no `music-pytest`/`omni-pytest`/`blender-real` |
| E15 | Conditional toolchain in `unit` (D3) | EP | L1 | automated | parsed `ci.yml` `unit` job | contract test (rewritten `ci-music-pytest.test.ts`, `ci-omni-pytest.test.ts`) | `setup-uv`, apt ffmpeg and the `pi-uv-cache` cache step carry an `if` referencing the `pytest-` grep or unenumerated; both Blender cache steps gated on `packages/blender/`; vitest step env has `PI_PYTEST_REQUIRED: "1"` and `BLENDER_WASM_E2E: "1"`; the four wrapper files exist |
| E16 | ci-cd "every vitest job uploads a report" | EP | L1 | automated | `ci-vitest-report-artifact.test.ts` cases | contract test | `unit-macos` and `unit-windows` upload `vitest-report-unit-macos` / `-unit-windows` on success and failure |
| E17 | Nightly (D7) | EP | L1 | automated | parsed `nightly-tests.yml` | `nightly-tests-workflow-contract.test.ts` | unit lanes have uv, ffmpeg, both Blender cache steps, `BLENDER_WASM_E2E=1`, `PI_PYTEST_REQUIRED=1`; no job runs on `macos-*`/`windows-*` |
| E18 | Python quick-tier suites … (real wrapper) | EP | L1 | automated | uv + ffmpeg present; `PI_PYTEST_REQUIRED=1` | `vitest run packages/music-production/src/__tests__/pytest-quick-tier.test.ts` | passes; pytest summary shows 0 skipped and no `test_analysis_deep.py` node ids |

### Performance

_None: the specs carry no latency or throughput threshold for this change._

### Frontend-quirk

_None: the change has no UI surface._

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | A pytest failure fails the shard | fault-injection (abort) | L1 | automated | fake `uv` exits 1 with `FAILED tests/test_x.py::test_a` on stdout | `runPytest()` | throws; message contains `FAILED tests/test_x.py::test_a` |
| X2 | A pytest skip fails the wrapper | fault-injection | L1 | automated | fake `uv` exits 0 with `SKIPPED [1] tests/test_edit.py:138: ffmpeg not found` | `runPytest()` | throws naming `tests/test_edit.py:138` |
| X3 | Unreadable selection data never empties the OS pool | fault-injection (abort) | L1 (scripts) | automated | fixture data dir with malformed `os-pool.json` | CLI run | `mode: full`, reason names the data error; `os_pool=true`; `osPool` = scanned non-budget `packages/blender` tests |
| X4 | Environment-gated tests cannot pass by skipping (OS pool) | fault-injection | L1 (scripts) | automated | `os-pool` report where `real-lifecycle.test.ts` executed 0 cases (JSPI unavailable) | `verify-executed` `main` for `os-pool` | exit 1 naming `real-lifecycle.test.ts` |
| X5 | Rollout: every lane on a `ci:full` PR | state-transition | ci | automated | PR labelled `ci:full` | CI run | 4 unit shards, `unit-macos`, `unit-windows`, `ci-result` all `success`; the 4 wrappers and 2 real suites appear executed in the vitest reports |
| X6 | An empty OS pool starts no runner | state-transition | ci | automated | docs-only commit on the PR | CI run | `unit-macos` and `unit-windows` conclusion `skipped` with no runner assigned; no unit shard log contains `setup-uv`; `ci-result` `success` |
| X7 | Python-only edit selects its wrapper | state-transition | ci | automated | `.py`-only commit under `packages/omni-embed/` | CI run | `test-selection` lists the omni wrapper as the only `pytest-*` file; `setup-uv` runs on exactly 1 shard; both OS jobs `skipped` |

---

## Coverage summary

- Requirements covered: 11/11 (delta: 8 ADDED + 1 MODIFIED in affected-test-selection; MODIFIED in ci-cd-pipeline ×2, parallel-test-execution, blender-mcp-server via E14/E16 and the contract rows)
- Scenarios by class: edge 18 · perf 0 · frontend 0 · error 7
- Scenarios by level: L1 9 · L1 (scripts) 13 · ci 3
- Scenarios by disposition: automated 25 · manual-only 0

## New infra needed

- None. Config gap only: `tests.levels` has no level whose glob covers `scripts/__tests__/*.test.mjs`. The `L1 (scripts)` rows use the existing selector test home.
