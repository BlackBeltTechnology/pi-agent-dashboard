# Proposal: purge-low-signal-tests

## Why

The suite is 4,669 test files / ~60k tests; a local `npm test` takes ~22 min and is flaky. A swarm classification of every file plus per-file timings (`inventory.md`) shows the time is concentrated, not spread: 44 files that each run ≥15 s carry 46% of summed file time, and one file, `scripts/__tests__/async-semantics-mutation.test.mjs`, carries 11% (503 s). Most of those files are real integration signal, so the fix for them is placement, not deletion.

The same pass found files that give no useful signal: assertions on SKILL.md/docs wording, implementation-text greps, mock call-shape echoes, type-guaranteed shapes, trivial DOM echoes. Each costs import/setup overhead and breaks on refactors without catching bugs.

A slow tier already exists (`scripts/test-selection/slow-tier.json`, `affected-test-selection` "Slow-tier tests are a deliberate, visible deselection"), but it holds one file, PR `full` mode still runs it, and local `npm test` and the release gate run it every time.

## What Changes

- **Grow the slow tier.** Up to 20 more files join `slow-tier.json` (inventory S02–S21), each admitted only with an isolated median ≥ 10 s and at least one executed assertion (design D3).
- **Slow tier leaves local `npm test`.** `test:parallel` passes the manifest to vitest as command-line `--exclude`s from a new `scripts/slow-tier-args.mjs`, unless `RUN_SLOW_TESTS=1` (design D1–D2). Vitest configs are not edited, so the selector index and the real-process phase rules stay as they are. A `test:slow` script runs the tier on demand.
- **Slow tier leaves PR CI** except a slow-tier file the PR itself edits: the selector drops the tier in `full` mode too unless `--include-slow-tier` (nightly only) is given, and the `ci:full` label path passes the PR base so an edited file is still kept (design D4, owner decision). Dispatch, selector failure and the unenumerated fallback run the whole tier (fail open). CI and nightly shards set `RUN_SLOW_TESTS=1` (the selector decides); the release gate (`publish.yml` `ci-checks`) sets it, keeping `ci-cd-pipeline`'s "full suite except the budget lane" (design D5).
- **Guard it.** `scripts/check-slow-tier-lane.mjs`, blocking in the `ci.yml` `ci` job: the files dropped by the exclusion SHALL equal the manifest exactly, and entries meet the constraints (design D6).
- **Delete 39 verified low-signal test files** (inventory rows with status `delete`). Funnel: 152 high-confidence swarm DELETEs → 108 after excluding `migrate-budget-assertions` inventory files, perf/budget files and structural pins → 84 after an independent verifier → 78 after removing files active changes or specs name → 39 after three doubt-review cycles (real signal, sole verifier of a main-spec scenario, guards, quarantined regressions, type-seam pins, unverified copy/policy pins; `reviews/`). Plus their `AGENTS.md` rows / sidecars and named live references (design D7). Archived OpenSpec changes keep their references.

Not in this change: wall-clock/perf budget tests. `migrate-budget-assertions` (active, planned) moves every budget assertion to the nightly budget lane; no file in its inventory is touched here.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `parallel-test-execution`: ADDED "The default local lane runs no slow-tier file", "Only CI shards, the release gate and `test:slow` set `RUN_SLOW_TESTS`", "A blocking check proves the slow-tier exclusion", "Slow-tier manifest entries satisfy the entry constraints"; MODIFIED "Real-process tests run in a dedicated low-concurrency phase" (`npm test` skips slow-tier files).
- `affected-test-selection`: MODIFIED "Slow-tier tests are a deliberate, visible deselection" (both modes, `--include-slow-tier`, admission rule), "Maintainers can force a full run" (label-forced full keeps only edited slow-tier files; dispatch runs all).
- `ci-cd-pipeline`: MODIFIED "Release-gate runs lint+test+build and smoke before publish" (`ci-checks` test step sets `RUN_SLOW_TESTS: "1"`).

## Impact

- New: `scripts/slow-tier-args.mjs`, `scripts/check-slow-tier-lane.mjs` + tests. Changed: root `package.json` (`test:parallel`, `test:slow`), `scripts/test-selection/decide.mjs`, `scripts/select-affected-tests.mjs`, `slow-tier.json`, `timings.json`; `.github/workflows/ci.yml`, `nightly-tests.yml`, `publish.yml`; workflow contract tests pinning those steps; `.pi/skills/ci-troubleshoot/SKILL.md`; `packages/client/vitest.node-tests.ts`; `scripts/commit-windows-parity.sh`; 39 deleted test files with their AGENTS rows; comment pointers in surviving tests; `docs/` (DocScribe).
- Local `npm test`: up to ~1,300 s of summed file time (S rows, before admission) leaves the default lane; wall-clock gain smaller (parallel files) — measured before/after in task 5.3.
- Release gate and nightly keep running the tier; `test:coverage`/`test:watch` unchanged.
- Rollback: revert. Removing a manifest entry restores the file everywhere.
- Related: `migrate-budget-assertions` — no file overlap; both MODIFY `parallel-test-execution` "Real-process tests run in a dedicated low-concurrency phase": the change archived second rebases its block (design Risks, task 6.1); `test-trust-audit` (archived; structural pins kept).

## Non-Goals

- No per-test trims (1,358 files flagged TRIM stay for later).
- No perf/budget moves, no flake fixes, no change to vitest configs.

## Discipline Skills

- `doubt-driven-review`: deleting tests and taking files out of PR CI are policy steps; reviewed during planning.
- `security-hardening`, `performance-optimization`, `observability-instrumentation`, `systematic-debugging`: not expected; the change moves and deletes tests and adds no endpoint, secret or data path.
