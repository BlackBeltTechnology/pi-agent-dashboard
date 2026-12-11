# Proposal

## Why

Profiling in `docs/research/test-suite-performance.md` showed that `packages/client` (jsdom environment startup) and the global 50% worker cap in `vitest.workers.ts` account for a large share of local `npm test` wall-clock time. While the slow-tier `scripts/` mutation tests have already been moved off the default lane via `scripts/test-selection/slow-tier.json`, two low-risk concurrency levers remain unapplied:

1. `vitest.workers.ts` still caps `PARALLEL_MAX_WORKERS = "50%"` (imported across ~92 `vitest.*config.ts` files), leaving half of local CPU cores idle. The default stays `"50%"` (measured: `"75%"` saves ~14% of full-suite wall-clock but made timing-sensitive server/kb tests flaky in 2 of 3 full runs, so it is NOT the default), while a validated `PI_VITEST_MAX_WORKERS` env override lets an operator opt up locally (e.g. `PI_VITEST_MAX_WORKERS=75%`).
2. `packages/client/vitest.config.ts` still uses `pool: "forks"` instead of `pool: "threads"` (previously measured at **1.44×** faster combined with higher workers, ~**1.16×** from `threads` alone, by avoiding OS fork + V8 cold-start per worker).

## What Changes

- Isolate the known `process.env`-mutating / child-process-spawning tests in `packages/client` (`ProviderAuthSection.test.tsx`, `ContextBreakdownDrawer.test.ts`, `SessionHeader.context-breakdown.test.ts`, `PairingApprovalDialog.test.tsx`, `trusted-types.test.ts`, `viewer-registry.test.tsx`, `YoloIndicators.test.tsx`, `client-env-split.test.ts`, `tailwind-source-coverage.test.ts`) — either removing unnecessary `process.env` mutation or routing non-DOM process-spawning tests into `packages/client/vitest.node-tests.ts` (which stays on `pool: "forks"`).
- Switch `packages/client/vitest.config.ts` from `pool: "forks"` to `pool: "threads"` (keeping `isolate: true` per `test-trust-audit`), while keeping `pool: "forks"` on `packages/server`, `packages/extension`, `packages/client/vitest.node.config.ts`, and all projects using `setup-home-perfile.ts`.
- Update `vitest.workers.ts` to export a deterministic `resolveParallelMaxWorkers(env?)` helper (default `"50%"`, overridable via validated `PI_VITEST_MAX_WORKERS` matching positive integer or `1%`–`100%`, falling back to `"50%"` on invalid/empty values) and bind `PARALLEL_MAX_WORKERS = resolveParallelMaxWorkers()`, updating `scripts/__tests__/vitest-workers.test.mjs` to match.
- Verify 3 consecutive green runs of `packages/client` and full `npm test` with before/after wall-clock timings.

## Capabilities

### New Capabilities
_(none)_

### Modified Capabilities
- `parallel-test-execution`: allow `packages/client` jsdom tests to run under `pool: "threads"` (with `isolate: true` and thread-safe env hygiene) and keep the single-source `PARALLEL_MAX_WORKERS` target at `"50%"` with a validated `PI_VITEST_MAX_WORKERS` override.

## Impact

- `vitest.workers.ts`
- `packages/client/vitest.config.ts`
- `packages/client/vitest.node-tests.ts` and the specific `process.env`-mutating client tests listed above
- `scripts/__tests__/vitest-workers.test.mjs`
- `packages/electron/vitest.build-contract.config.ts`, `tests/vitest.config.ts`, `.pi/skills/ship-batch/vitest.config.ts`, `.pi/flows/flows/dashboard/update/vitest.config.ts` (hardcoded `"50%"` literals now import `PARALLEL_MAX_WORKERS`)
- No production runtime, server, client app, or CI workflow/slow-tier changes (`scripts/` stays in root `vitest.config.ts` with all budget/slow-tier/affected-selection invariants intact).
- Docs: none - internal Vitest worker-pool and concurrency tuning with no user-visible UI, settings, CLI, or workflow changes.

## Discipline Skills

- `performance-optimization`: benchmark `packages/client` standalone and full `npm test` before and after across 3 consecutive runs to verify wall-clock speedup and zero flakes.
- `doubt-driven-review`: verify thread-safety of `packages/client` tests (shared `process.env` across worker threads) and census guard parity in `scripts/__tests__/vitest-workers.test.mjs`.
- `review-code`: verify clean fallback on invalid `PI_VITEST_MAX_WORKERS` and zero regressions before commit.
