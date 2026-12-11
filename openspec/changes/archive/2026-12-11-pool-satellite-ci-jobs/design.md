# Design

## Context

See proposal.md (Why). Current wiring:

- `select` (`ci.yml:39-89`) writes `selection.json` and outputs `mode`, `has_real_process` and `ci_scenarios`. It drives:
  - `unit`: 4 ubuntu shards on Node 26 (`ci.yml:282-363`);
  - `real-process`;
  - `ci-scenarios`.
- `unit` already installs things conditionally (`steps.shard.outputs.empty`, and the plugin-boundary `grep assigned.txt` at `ci.yml:327-334`). It falls back to `--shard=N/4` when the selection is unenumerated (`ci.yml:340-347`), and it runs vitest through `test:parallel`, a POSIX script (`package.json:72`).
- Package fallback (`scripts/test-selection/decide.mjs:218-227`) selects every test under `packages/<p>/` for any changed file there that no graph reaches. That covers `.py` files and a package's own `.pi/skills/`. The redaction suite reads `packages/video-production/.pi/skills/footage-redaction/scripts/redact.py`, because `parents[2]` of the test file is the package (`packages/video-production/tests/redaction/test_redact.py:17`).
- The always-run layer selects a test whose graph holds no in-repo module (`graph.mjs:59-61`, `decide.mjs:207-211`).
- `unenumeratedFull()` (`scripts/select-affected-tests.mjs:116-135`) builds the fallback selection. `budgetFiles` there come from a filename scan.
- `verify-executed.mjs`:
  - `assignedFor()` (`:22-29`) maps job keys to files and throws on unknown keys;
  - its strict mode is used only for `budget` (`:82`);
  - it skips checking when the selection is unenumerated (`:74`), except for `budget`.
- `check-result.mjs expectedJobs()` knows only `unit`, `real-process` and `ci-scenarios`.
- `blender-real` today (`ci.yml:546-631`):
  - runs the whole blender project (`--project @blackbelt-technology/pi-dashboard-blender`) with `BLENDER_WASM_E2E=1`;
  - uses node-native steps, an isolated `HOME` and a direct `node node_modules/vitest/vitest.mjs` entry;
  - sets `NODE_OPTIONS=--max-old-space-size=6144`;
  - caches the runtime keyed by OS and pin integrity;
  - uploads a vitest report.
- `assert-blender-real-executed.mjs:13` names the two real suites, `real-binary.test.ts` and `real-lifecycle.test.ts`. `real-binary.budget.test.ts` is a budget file, excluded by `packages/blender/vitest.config.ts:8-9`.
- Today's `music-pytest` (`ci.yml:489-510`) builds one `uv venv -p 3.14` with music `requirements-core.txt`, `pytest`, `python-docx`, `pypandoc`, `Pillow` and `PyYAML`, and runs all three suites in it.
- The vitest `testTimeout` is 30 s for music, omni and video. `document-converter` sets none, so the default 5 s applies.

## Goals / Non-Goals

**Goals:**
- Every satellite test flows through `select`.
- A macOS or Windows runner starts only for a non-empty OS pool.
- No environment-gated test can go green by skipping in CI.
- Local `npm test` and the publish gate stay green without Python.

**Non-Goals:**
- Shard count and balancing algorithm.
- Nightly macOS and Windows lanes.
- `docker-plugin-load`.

## Decisions

### D1 — One pytest wrapper per owning package (durable)

**Context:** the pytest suites live in four packages. CI ran them as one job with one shared venv.

**Choice:** a vitest file in each package:

| Wrapper | Dependencies | Notes |
|---|---|---|
| `packages/music-production/src/__tests__/pytest-quick-tier.test.ts` | `requirements-core.txt` + ffmpeg (`test_edit.py:138`) | ignores `tests/test_analysis_deep.py` |
| `packages/video-production/src/__tests__/pytest-redaction.test.ts` | stdlib + ffmpeg | |
| `packages/document-converter/src/__tests__/pytest-engine.test.ts` | inline `--with python-docx pypandoc Pillow PyYAML` | |
| `packages/omni-embed/src/__tests__/pytest-quick-tier.test.ts` | `requirements-core.txt` | |

Each wrapper:
- calls the shared helper (D2) with its tests dir, dependencies and deep-tier deselect list;
- runs `uv run --no-project --python 3.14 --with pytest [--with-requirements <file> | --with <pkgs>] pytest -q -rs <abs tests dir> --ignore=<abs deep-tier path>`, with cwd at the repo root;
- uses an explicit per-test timeout of 10 min.

Wrappers build paths with `path.join(pkgRoot, …)` and never write `../`-relative string literals, because the selector strips leading `../` from literals (`decide.mjs extractLocations`) and `"../../tests"` would name the root `tests/` dir.

`--no-project` keeps `omni-embed`'s `pyproject.toml` and `uv.lock` out of play. Nothing is written into the tree.

The helper fails on a non-zero exit, and on any `SKIPPED` line in the `-rs` summary.

**Rejected:**
- One central wrapper plus a `triggers.json` glob. Package fallback already reaches every input, the package's own `.pi/skills/` included.
- A Python selection layer. It would add a layer for something the existing layers already cover.
- New `requirements-core.txt` files for video and doc-converter. An inline list inside the package is selected by the same package fallback, with no new file.

### D2 — Shared helper keeps wrappers out of the always-run layer

`packages/shared/src/test-support/run-pytest.ts` (new). It lives under shared test-support, not `scripts/test-selection/`, because that directory is a global input (`decide.mjs:51`) and every edit there would force a full run.

Importing the helper gives each wrapper's graph an in-repo module, so the always-run layer skips it. The helper:
- builds the uv command;
- checks for `uv` (and for ffmpeg when asked);
- skips with a reason when the toolchain is missing and `PI_PYTEST_REQUIRED` is unset;
- fails when the toolchain is missing and `PI_PYTEST_REQUIRED=1`;
- sets `UV_CACHE_DIR` and `UV_PYTHON_INSTALL_DIR` under `os.tmpdir()/pi-uv-cache`. `test:parallel` replaces `HOME` per run (`package.json:72`), so uv's default cache would be cold every time. A stable tmpdir path mirrors the Blender runtime cache (`pi-blender-wasm-test-cache`), and CI caches it with `actions/cache`.

Even so, `packages/shared` sits under package fallback, so a `packages/shared` change that no graph reaches selects all four wrappers. That cost is accepted.

### D3 — Conditional toolchain in `unit`

**Gated steps.** These run when `assigned.txt` names a `pytest-*.test.ts` wrapper, or when the selection is unenumerated:
- `astral-sh/setup-uv`;
- an apt `ffmpeg` install.

The Blender runtime cache uses the same pattern, gated on any `packages/blender/` test. It is both of today's steps (`ci.yml:585-595`): `Locate the runtime cache` (pin-integrity key) and `actions/cache@v4`. The uv cache (`pi-uv-cache`) gets its own `actions/cache` step under the wrapper gate.

**Every shard.** The vitest step sets `PI_PYTEST_REQUIRED=1` and `BLENDER_WASM_E2E=1`. Both are inert unless a matching file is assigned.

### D4 — OS pool fed by a package manifest (durable)

**Context:** Blender's three-OS coverage was a user decision (add-blender-wasm-mcp), and it covers the whole package, not only the real suites. The ubuntu pool cannot host macOS or Windows.

**Choice:**
- `scripts/test-selection/os-pool.json` holds `{ "packages": ["packages/blender"], "alsoWhenChanged": [".github/workflows/ci.yml"] }`. `.github` is covered-elsewhere, so without `alsoWhenChanged` an edit to the OS jobs themselves would never run them.
- `decide.mjs` adds `osPool`. When any test of a manifest package is selected, or an `alsoWhenChanged` file is in the diff, the pool holds every test of that package except budget files and the slow-tier files this run deselected. This is whole-package coverage, as `blender-real --project` gives today.
- `unenumeratedFull` fills `osPool` from a filename scan, as it does for `budgetFiles`. When `loadData()` throws, `select-affected-tests.mjs:228-233` builds a fallback, and that fallback also gets the scanned `packages/blender` pool.
- `select` adds one output, `os_pool`: true when the pool is non-empty, the selection is unenumerated or data loading failed. macOS and Windows share one list, so one flag is enough.

**Two plain jobs, `unit-macos` and `unit-windows`.** Each:
- has job-level `if: needs.select.outputs.os_pool == 'true'` and `timeout-minutes: 45`;
- carries `NODE_OPTIONS=--max-old-space-size=6144` and no `RUN_SLOW_TESTS` (parallel-test-execution allows it only in CI shards, the release gate and `test:slow`);
- has no `defaults.run.shell` and no composite action;
- runs node-native steps only:
  1. checkout, pnpm, setup-node 26, install;
  2. `actions/download-artifact` `test-selection`;
  3. the runtime cache (locate step plus `actions/cache`);
  4. an isolated `HOME` made with `mkdirSync`;
  5. `node scripts/test-selection/assigned.mjs selection.json os-pool assigned.txt`;
  6. vitest through a direct entry with `BLENDER_WASM_E2E=1`: `node node_modules/vitest/vitest.mjs run --project <manifest package name>` with the files from `assigned.txt`, read by node, never `test:parallel`;
  7. `verify-executed os-pool`;
  8. upload of `vitest-report-unit-<os>` with `if: always()`.

Keeping `--project` per manifest package matches today's command and avoids resolving every root project config on macOS and Windows.

Unenumerated early return: `assignment()` in `scripts/test-selection/assigned.mjs:22` exempts `ci-scenarios` and `budget`; it adds `os-pool`. Then `assignedFor()` in `verify-executed.mjs:23-29` gains the `os-pool` key, and its header comment lists it.

**Rejected:**
- Keeping the in-job gate. It still starts a runner to decide, which is the cost being removed.
- A matrix job. A job-level `if` cannot read `matrix`.
- Only the two real suites in the pool. That would drop today's macOS and Windows unit coverage of the package (user decision: keep it).

### D5 — Strict executed-check per file

`scripts/test-selection/env-gated.json` holds literal paths, no globs:
- the 4 wrappers;
- `packages/blender/src/__tests__/real-binary.test.ts`;
- `packages/blender/src/__tests__/real-lifecycle.test.ts`.

`verify-executed.mjs` reads `env-gated.json` from the checkout (it already runs in the job's checkout; the list does not travel through `selection.json`). `verifyExecuted` applies strict rules to any assigned file on the list, in every lane. A data test asserts that each entry exists and is not a `*.budget.test.*` file. `assert-blender-real-executed.mjs` is then redundant; its cases are ported, then it is deleted.

Gap: unenumerated unit shards run `--shard` with no assignment, so the strict rule cannot apply there. That stays an accepted gap, as it is today for every non-budget lane.

### D6 — Aggregate

- `check-result.mjs expectedJobs()` gains `unit-macos` and `unit-windows`, both equal to `osPool.length > 0 || unenumerated`.
- `ci-result.needs` drops `music-pytest`, `omni-pytest` and `blender-real`, and adds the two OS jobs.

### D7 — Nightly (ubuntu only)

In full mode the nightly unit lanes are assigned the wrappers and the Blender suites. They gain the D3 steps:
- uv and ffmpeg;
- the Blender cache;
- `BLENDER_WASM_E2E=1` and `PI_PYTEST_REQUIRED=1`.

No OS lanes, no new `select` outputs and no new `--expected` entries in nightly.

## Seams under test

- `decide.mjs decide()` selection output (existing): catches an `osPool` holding the selected non-budget files under manifest packages, full-mode fill and an empty pool. Misses the workflow `if:` wiring.
- `select-affected-tests.mjs unenumeratedFull()` plus its CLI outputs (existing, through `select-affected-tests-cli.test.mjs`): catches the unenumerated `osPool` scan, `os_pool=true` and the audit-summary line. Misses runner behaviour.
- `check-result.mjs checkResult()` (existing): catches a skipped empty pool being green, a skipped or failed non-empty pool being red, and unenumerated expecting both. Misses real `needs` shapes beyond fixtures.
- `assigned.mjs assignment()` (existing): catches the unenumerated `os-pool` exemption writing the scanned list. Misses the workflow step that consumes it.
- `verify-executed.mjs verifyExecuted()` / `assignedFor()` (existing): catches strict failure for env-gated files in non-budget lanes, the `os-pool` key and the unenumerated exemption. Misses whether the toolchain step ran.
- `run-pytest.ts` (new; one helper the four wrappers share): catches a missing uv skipping without the flag and failing with it, a pytest non-zero exit failing, and a pytest SKIPPED line failing. Misses real pytest behaviour, which the wrappers cover.
- Workflow contract tests (existing files, extended or rewritten): catch the removed jobs staying gone, the conditional steps, the OS jobs gated at job level on `select`, `ci-result.needs`, report upload, the exact `select` outputs and the nightly env. They miss runtime behaviour on real runners.
- Selector graph tests (existing): catch a `.py`-only diff selecting its package wrapper, and a docs-only diff not selecting it (D2).

## Risks / Trade-offs

- [develop pushes no longer always run macOS and Windows; today `blender-real-gate.mjs:31-36` returns `run=true` on every push] → accepted: develop pushes are selected by the `BEFORE` diff like PRs, which is the goal of this change. Nightly ubuntu still runs every Blender test.
- [Blender WASM real suites and pytest lengthen ubuntu shards; `timings.json` has no blender entries] → add measured timings after the first `ci:full` run (task 5.1) and check shard spread.
- [A developer with `uv` installed runs the wrappers in local `npm test`, about 2 min for music, because the flag only decides skip-versus-fail when the toolchain is missing] → accepted per the user's choice. If it hurts, a later change can add the wrappers to `slow-tier.json`, but that would also deselect them from non-dispatch CI runs (affected-test-selection slow-tier requirement), so it is not done here.
- [The unenumerated fallback pays for uv, ffmpeg and the Blender cache on every shard] → this is rare (selector failure) and is a full run anyway.
- [Strict per-file check versus an intentional per-OS `skipIf` in a real suite] → audit both real suites before listing them (task 1.1).
- [The OS jobs wait for `select`] → only runs that need them are delayed. Today's `blender-real` does a full checkout plus install anyway.
- [A branch ruleset names a removed check] → task 4.2 checks rulesets.

## Migration Plan

Ship it in one PR labelled `ci:full`, so the first run exercises every lane. Rollback is a revert; no state migrates.
