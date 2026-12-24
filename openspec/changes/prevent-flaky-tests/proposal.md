# Proposal

## Why

Tests fail for reasons unrelated to the change under test, locally and in CI.

- **CI:** flaky tests hit 31 of the last 221 CI and nightly runs (`fix-recurring-flaky-tests`). The causes shown so far are races in the tests that load exposes.
- **Locally:** 10 worktrees share one 18-core machine. Each full run starts 9 workers, and nothing stops two agents from running the suite at once.
- **No evidence:** a red run does not say whether the machine was overloaded, so every failure needs an investigation.
- **New flaky tests keep arriving:** no skill tells an agent how to write a stable test. `scenario-design` even routes function-level speed checks to a timed unit test, which the budget-lane rule forbids.

A study of 52 projects found that 46.5% of flaky tests were affected by available CPU and memory, and that running with fewer resources is a cheap way to find them ([arXiv 2310.12132](https://arxiv.org/abs/2310.12132)).

`fix-recurring-flaky-tests` repairs the known flaky tests. This change stops new ones and limits the cost of those that remain.

## What Changes

- **Local gate.** `npm test` runs one full suite at a time per machine, across all worktrees. It waits a limited time for a busy machine, then runs anyway with a warning.
- **Load record.** The runner samples CPU, memory pressure and scheduling delay during the tests, locally and in CI. A failed run shows the load at the time of each failed file. The record never changes a result.
- **Pull request rerun.** A unit shard reruns its failed files once. If they pass, the shard is green with a visible flaky warning and a saved record.
  - At most 3 files per pull request run can be excused.
  - A test file changed in the pull request is never excused, nor is a pytest or Blender wrapper.
  - This reverses the current rule that `ci.yml` never reruns (owner decision, 2026-12-22).
- **Stress check.** Unit test files added or changed in a pull request run up to 10 times under artificial CPU and disk load. `npm run test:stress -- <files>` does the same locally.
- **Skills.**
  - New `stable-tests` skill in `eng-disciplines`: how to write a test that does not depend on machine speed.
  - `scenario-design` names the signal each asynchronous scenario waits for, and no longer routes speed checks to unit tests.
  - The `implement` skill and the root `AGENTS.md` checkpoint table point to `stable-tests`.

## Capabilities

### New Capabilities

- `flaky-test-prevention`: local gate, load record and stress check.
- `stable-tests-skill`: the skill and where it is triggered.

### Modified Capabilities

- `parallel-test-execution`: pull request CI may rerun failed unit files once, within limits.
- `scenario-design-discipline`: asynchronous scenarios name their signal; speed checks go to a non-blocking lane, also in the example for this repository.
- `affected-test-selection`: `ci-result` also checks the rerun records and the stress job.
- `ci-cd-pipeline`: `ci.yml` gains the stress job, and `ci-result` the new failure cases.

## Non-goals

- Repairing existing flaky tests (`fix-recurring-flaky-tests`).
- Extending the fixed-wait guard to server and plugin tests. The owner made that a separate change; it should follow this one.
- Changing the worker count from measured load. `make-test-suite-deterministic` rejected that, and the rule stays.
- Quarantine lists, or excusing failures on `develop` pushes.
- Browser (Playwright), real-process, packaging and macOS/Windows lanes: no rerun or stress check here.
- Gating single-file runs such as `npx vitest run <file>`.

## Discipline Skills

- `doubt-driven-review`: before the pull request rerun lands, because it can turn a red build green.
- `observability-instrumentation`: the load record and the flaky-pass record.
- `systematic-debugging`: if stress calibration fails on a test believed stable.
- `review-code`: before commit.
- `security-hardening`: the slot opens a loopback port and reads what answers there; the stress job gets `pull-requests: read`.

## Impact

- **Code:** new files in `scripts/`; `scripts/rerun-failed-tests.mjs`, `scripts/test-selection/check-result.mjs`, `vitest.config.ts`, `packages/server/vitest.real-process.config.ts`, the `test` script in `package.json`, `.github/workflows/ci.yml`, and the contract tests that read them.
- **Skills:** `packages/eng-disciplines`, `.pi/skills/implement`, `.pi/skills/ci-troubleshoot`, root `AGENTS.md`.
- **Contributor docs:** `docs/ci.md`, `docs/faq.md`.
- **Compatibility:** `npm test` keeps its exit code and arguments. It may now wait before it starts. `PI_TEST_GATE=off` turns the gate off. No new dependency, no production code and no data migration.
- **Rollback:** each part reverts alone. Restoring the old `test` script removes the gate; removing a step from `ci.yml` removes the rerun or the stress check.
- **CI cost:** one extra job per pull request. It ends within a minute or so when no unit test changed; otherwise it tests for at most 10 minutes. A failed shard adds one short rerun.
- Docs: none - no page of the user documentation site changes; the change affects contributor tooling and an agent skill, not dashboard behaviour.
