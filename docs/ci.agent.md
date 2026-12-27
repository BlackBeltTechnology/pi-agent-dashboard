# ci.md — index

Pull-only condensed map. Source: docs/ci.md.

## Selection

- Decision: `scripts/test-selection/decide.mjs` `decide()`. Layers: graph, open-edge, always, path-literal, package-fallback, trigger-map. `slow-tier` applied last.
- Phase routing: packaging → `ci-scenarios` (`RUN_CI_SCENARIOS=1`); `real-process` files → `real-process`; rest → unit shards (LPT over `timings.json`).
- Full mode: `workflow_dispatch`, `ci:full` label, `--full`, global input change, unmapped file outside `packages/`.
- Fail-safe: selector error → `mode: full`, exit 0. Assigned file missing from vitest JSON → red.

## Budget lane

- `*.budget.test.*` → `BUDGET_TEST_EXCLUDE` (`vitest.budget-exclude.ts`; re-exported by `vitest.workers.ts`) unless `RUN_BUDGET_TESTS=1`.
- Only `npm run test:budget` sets the variable.
- Selector: budget files out of unit, real-process, ci-scenarios.
- `ci` job, blocking: `node scripts/check-budget-lane.mjs`.
- `ci` job, blocking: `node scripts/check-budget-assertions.mjs` (exit 1; `::error` + job summary). Also ship-it step 4.4 and `npm test`.
- Escapes: `LIVENESS_ALLOW` (21), `// budget-exempt: <reason>` (not on durations/memory), `KB_MEASURE`, `DECK3D_GPU_MEASURE` gates.
- Nightly `budget` job: `ubuntu-latest`, `timeout-minutes: 45`, serial, `PLAYWRIGHT_BROWSERS_PATH`, `BLENDER_WASM_E2E=1`, strict `verify-executed.mjs`.
- `nightly-tests.yml` has no `concurrency` group: a queued run would cancel a pending one.

## Nightly rerun-once

- Attempt 1 red + deadline met → issue deferred; `nightly-attempt-1` artifact.
- `nightly-tests-rerun.yml`: `workflow_run`, `actions: write` only, `gh run rerun --failed` once.
- Attempt 2 reports. Tests and jobs that passed on rerun → "Passed on rerun (flaky)".
- `nightly-tests-watchdog.yml`: cron `47 7 * * *`; opens issue if latest scheduled run not green and unnamed.
- Timing: D 04:05 UTC (`DEFER_DEADLINE_UTC_MINUTE` 245); E 05:35 UTC worst case; W 07:47 UTC.

## PR rerun-once (D6, change: prevent-flaky-tests)

- `unit` PR shard reruns whole failed files once in same step/env; own report dir `test-results/rerun`.
- Refuse (shard stays red): not PR; selection missing/unenumerated/base+changed unknown; no failed file; >3 failed; outside-test error count unknown/>0; failed file in `changed`; PR edits `env-gated.json`; failed file in `env-gated.json`.
- Pass: exit 0; every requested file `passed`; ≥1 test passed per file; every first-run passed/failed test (fullName+count) passed on rerun; 0 outside-test errors.
- Max 3 excused per shard; `ci-result` fails >3 total.
- Record `rerun-record-unit-<n>-attempt-<a>`: `incomplete` before tests, `complete` after; 90 days; newest attempt per shard counts; missing/unreadable/incomplete fails. Shards that ran tests only (all 4 when `enumerated: false`).
- Artifact `host-load-unit-<n>-attempt-<a>`: 14 days, `test-results/host-load.json`, `if: always()`, `continue-on-error`.
- Refused: rerun-to-label, vitest `retry`, rerun on develop push. Risks: real fault in unchanged test hidden.

## Local run gate + machine load

- `scripts/test-run.mjs`: wraps `npm test` locally / unit shards; exit code unchanged.
- Slot `127.0.0.1:28417` (`PI_TEST_GATE_PORT`); no lock file. Holder line untrusted. Foreign port / 3 silent replies / listen denied → warn, run without slot.
- Wait ≤60 min same holder (`PI_TEST_GATE_HOLDER_LIMIT_MS`, 3600000), 3 h total (`PI_TEST_GATE_TOTAL_LIMIT_MS`, 10800000); status every 30 s.
- Calm wait ≤3 min (`PI_TEST_GATE_CALM_LIMIT_MS`): CPU ≥80% over 3 s or memory pressure high (macOS level ≥2; Linux PSI `some avg10` ≥10%).
- `CI`, `PI_TEST_GATE=off`, nested `PI_TEST_RUNNER_ACTIVE` skip slot+calm. `test:stress` takes slot, skips calm.
- `test-results/host-load.json`: 2 s samples; `null` = unmeasured; overload limits memory/cpu PSI/cores outside/timer late; CPU busy never alone.
- `scripts/vitest-outside-errors.mjs` moves reports of vitest runs started by tests to `os.tmpdir()/pi-nested-reports-<pid>`; own reports never overwritten by inner run.
- `[test-run]` lines after failure: per failed file overloaded / not overloaded / unknown; states load, not cause.

## Stress check

- `stress` job: PR only, `timeout-minutes: 25`, plan output `work`, check `node scripts/stress-tests.mjs --selection selection.json`; failed round → job red → `ci-result` red. `--report-only` stays script flag (warnings, exit 0), unused in CI. `stress:skip` label read live (add label + re-run job).
- Files: changed test files assigned to unit shards; skip+list slow tier, env-gated, deleted, non-unit. Unknown changed files → warn, pass.
- 1 round without load, up to 10 under load (2×cores CPU + disk writer), 10 min cap; round in progress on cap not counted.
- Round fails on requested file fail/missing, missing/unreadable report, outside-test error. <3 completed rounds no failure → warning, exit 0. Calibration (2026-12-27): 3 CI runs, 44 stable files passed 5/8/5 completed rounds; 500 ms wait-limit test failed 10 of 10.
- Artifact `vitest-report-stress` (14 days, `overwrite: true`).

## Reporter flags (`scripts/test-selection/nightly-report.mjs`)

- `--reports <dir> --expected <k,…>`: report mode.
- `--defer-first-attempt`: attempt-aware; writes `attempt-1.json`.
- `--previous <dir>`: attempt ≥ 2 reads record.
- `--watchdog`, `--dry-run`: watchdog mode, no issue write on dry run.

## Pointers

- Full reference: `docs/ci.md` (sections: Budget lane, Nightly rerun-once).
