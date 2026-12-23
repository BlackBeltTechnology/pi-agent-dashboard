# Proposal

## Why

CI often goes red for reasons unrelated to the change under test. In the last 221 CI and nightly runs, 32 tests in 21 files failed and then passed on a rerun of the same commit, hitting 31 runs. PR #1378 hit five different flaky tests, and its last run needed two reruns of one shard. Each one costs a log investigation and a rerun, and teaches people to rerun red builds without reading them.

## What Changes

Test code only. Causes and how each was established are in `design.md`.

- **Cause shown by a failing run or experiment**
  - `inproc-bridge-wiring`: wait for the spawn request instead of 40 event-loop turns.
  - Blender `render-module` X7(a): the fake renderer flushes its output before it exits.
  - `kb-routes` "reindex kick": replace the 500 ms wait with the shared poll helper.
  - `store-persistence` S79: work in rounds, so a slow disk cannot merge the writes it counts.
  - `query-worker-close`: the test helper signals "blocked" only once it really is.
  - `knip-scan` #E7: the Biome test writes its two probes where Knip does not look. Today both sit in `packages/demo-plugin/src` while Knip scans the tree.
- **Cause read from code, to be confirmed by a failing run first**
  - `setup-timing` (google-plugin), `git-provider-worker`, `MentionPicker`, `home-folder-scope`, blender `real-binary`.
  - `event-wiring-core` #E26/#E27 and `large-resume-replay` E11/E12: fixed 100 to 200 ms waits, seen failing locally under load.
- **Cause unknown, diagnosed before any fix**
  - `kb-routes` S60 (the reindex job ends in `error`), `kb-search-perf`, `CardSectionsContext.focus` F7.
  - If one turns out to be a product bug, it gets its own change. The test is not loosened to hide it.
- **Already fixed since their last failure, checked only**: `csp-report-sink-socket`, `claude-plugin-ensure-dashboard` X5, `budget-assertions`, `start-dialog`, `hooks`.

No retries, skips or quarantine are added, and no assertion is weakened. One existing `retry: 2` in `query-worker-close` is removed: it hides failures and `parallel-test-execution` forbids it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. `parallel-test-execution` already forbids fixed-tick waits before a one-shot assertion; these tests break that rule and are brought in line with it. No spec delta (`skip_specs: true`).

## Non-goals

- Browser (L3) tests that fail every time on `develop`. They are broken, not flaky.
- The other fixed waits in `large-resume-replay.test.ts` (73 in total, E11/E12 are in scope). They have not failed in CI and belong with the guard change below.
- The three tests that fail only on this Mac (two Python ones, one version check).
- Extending the fixed-wait guard from client tests to all packages. That is a separate change (owner decision, see `design.md`).
- Five tests that flaked in one run each and are speed checks or have not failed since early December: `vector-store`, `resolve-mention-endpoint`, `LinkifiedText.perf`, `live-preview-pool-origin-gates`, `keeper`.
- `knip-scan` #E7 reporting 3 unused exports (2026-12-17 and 18). It failed the same way on `develop` and four branches, then stopped: a real finding, since fixed.
- `index-integrity-install` X2/X3: they failed in 29 jobs, but no rerun of the same commit passed, so they are not shown to be flaky.

## Discipline Skills

- `systematic-debugging`: every fix starts from a run that fails.
- `review-code`: before commit.
- Security, performance, observability and doubt-driven review do not apply: no production code changes.

## Impact

- Tests and test helpers in `packages/{agent-teams-plugin,automation-plugin,blender,client,google-plugin,kb,kb-extension,kb-plugin,server}` and `scripts/__tests__`, plus the test timeout of `kb`, `kb-extension`, `kb-plugin`, `google-plugin` and `agent-teams-plugin`.
- No production code, migration or compatibility impact. Rollback: revert the commit; each file stands alone.
- Docs: none - nothing user-visible changes.
