# Design

## Context

See `proposal.md` — Why, and `docs/research/test-suite-performance.md` (measured on `packages/client`: `forks 50%` = 178.0s, `forks 100%` = 143.5s, `threads 100%` = 124.2s — 1.44× combined, ~1.16× from `threads` alone). The slow `scripts/` mutation harnesses are already excluded from default `npm test` via `scripts/test-selection/slow-tier.json` + `scripts/slow-tier-args.mjs`, so `scripts/` stays in root `vitest.config.ts` untouched.

## Goals / Non-Goals

**Goals:**
- Switch `packages/client/vitest.config.ts` to `pool: "threads"` (keeping `isolate: true`) after making its `process.env`-mutating / process-spawning tests thread-safe.
- Keep the `PARALLEL_MAX_WORKERS` default at `"50%"` and add a validated `PI_VITEST_MAX_WORKERS` override so operators can opt up (e.g. `"75%"`). Measured on 18 cores: full `npm test` forks@50% = 760s, threads@75% = 656s (-14%) but 2 of 3 runs showed extra timing-flaky failures in unrelated server/kb/agent-teams tests, so 75% is not the default.
- Keep `scripts/__tests__/vitest-workers.test.mjs` and all budget/slow-tier/affected-selection invariants green.

**Non-Goals:**
- Splitting `scripts/` out of root `vitest.config.ts` (unnecessary now that `slow-tier.json` excludes the 238s mutation harness, and would conflict with `check-budget-lane.mjs`, `check-slow-tier-lane.mjs`, and CI affected-test selection).
- Enabling `isolate: false` on `packages/client`.
- Switching `packages/server`, `packages/extension`, `packages/client/vitest.node.config.ts`, or any `setup-home-perfile.ts` project to `pool: "threads"`.

## Decisions

1. **Audit and isolate `process.env`-mutating / child-process-spawning tests in `packages/client` before switching to `pool: "threads"`**
   - Rationale: Under `pool: "threads"`, `process.env` is shared across worker threads even with `isolate: true`. The verified set of client tests mutating `process.env` (`ProviderAuthSection.test.tsx`, `ContextBreakdownDrawer.test.ts`, `SessionHeader.context-breakdown.test.ts`, `PairingApprovalDialog.test.tsx`, `trusted-types.test.ts`) or spawning child processes (`viewer-registry.test.tsx`, `YoloIndicators.test.tsx`, `client-env-split.test.ts`, `tailwind-source-coverage.test.ts`) will either be refactored to avoid mutating `process.env` or moved to `packages/client/vitest.node-tests.ts` (which runs under `pool: "forks"`). Audit outcome: only `process.env.TZ` is process-global under threads (fixed in the two TZ-pinning tests); the rest mutate a per-thread `process.env` copy and needed no change.

2. **Pure, dependency-free `resolveParallelMaxWorkers(env)` in `vitest.workers.ts`**
   - Rationale: Keeps `vitest.workers.ts` zero-dependency and relative-path importable across all ~92 configs. The default stays `"50%"` (no contention flakes, CI memory headroom unchanged); `PI_VITEST_MAX_WORKERS` allows operators to opt into `"75%"`, `"100%"` or a fixed integer. Every hardcoded `maxWorkers` literal in tracked vitest configs must import the target: the root runner refuses to group projects that disagree on `maxWorkers` under the same `sequence.groupOrder`.

3. **Update `scripts/__tests__/vitest-workers.test.mjs` census assertions**
   - Rationale: The census guard verifies every parallel config imports `PARALLEL_MAX_WORKERS` from `vitest.workers.ts` and pins `budget.pool === "forks"`; extend it with unit tests for `resolveParallelMaxWorkers` (local, CI, valid override, invalid fallback).

## Risks / Trade-offs

- [Risk] An operator opting into a higher `PI_VITEST_MAX_WORKERS` increases fork count for `packages/server` and `packages/extension` and can surface timing-flaky tests → Mitigation: default stays `"50%"`; the opt-in is documented as unsupported for gating runs.
- [Risk] `process.env.TZ` mutation is process-global under threads → Mitigation: the two TZ-pinning client tests now build timestamps from local components instead.

## Migration Plan

Config + test-hygiene change only. Rollback is reverting `vitest.workers.ts`, `packages/client/vitest.config.ts`, and `scripts/__tests__/vitest-workers.test.mjs`.
