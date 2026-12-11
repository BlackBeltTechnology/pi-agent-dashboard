# Tasks

## 1. Baseline measurement
Blocked by: none

- [x] 1.1 Record baseline wall-clock duration for `npx vitest run --project packages/client` and full `npm test` (piped to `/tmp/pi-test.log`). Baseline (project name is `@blackbelt-technology/pi-dashboard-web`): client forks@50% = 99s; full `npm test` forks@50% = 760s (8 pre-existing unrelated failing files).

## 2. Isolate thread-unsafe client tests and enable `pool: "threads"`
Blocked by: 1

- [x] 2.1 Audit and isolate the `process.env`-mutating and child-process-spawning tests in `packages/client` (`ProviderAuthSection.test.tsx`, `ContextBreakdownDrawer.test.ts`, `SessionHeader.context-breakdown.test.ts`, `PairingApprovalDialog.test.tsx`, `trusted-types.test.ts`, `viewer-registry.test.tsx`, `YoloIndicators.test.tsx`, `client-env-split.test.ts`, `tailwind-source-coverage.test.ts`) by removing shared `process.env` mutation or moving pure node/spawn tests into `packages/client/vitest.node-tests.ts`. Audit outcome: the only process-global hazard was `process.env.TZ` (Node caches it; a worker-thread assignment does not take effect) → pin removed in `ContextBreakdownDrawer.test.ts` and `SessionHeader.context-breakdown.test.ts` (timestamps built from local components). The other 7 files audited, no change needed: worker-thread `process.env` is a per-thread copy, files run sequentially per thread, `stubEnv` sites pair with `unstubAllEnvs`, `SET` is an unread key, and `execFileSync` is synchronous.
- [x] 2.2 Switch `packages/client/vitest.config.ts` from `pool: "forks"` to `pool: "threads"` (keeping `isolate: true`) and run `npx vitest run --project packages/client` 3 consecutive times (exemplar: `scripts/__tests__/vitest-workers.test.mjs`; Triple: `packages/client` under `pool: "threads"` + `isolate: true` · run 3 consecutive times · all 3 runs exit 0 with zero `process.env` or thread-safety failures) (test-plan #S2). Result: threads, 3/3 green, 59/61/61s (was 99s); also green under TZ=America/New_York and Asia/Kolkata for the two TZ tests.

## 3. Update `vitest.workers.ts` and census tests
Blocked by: 2

- [x] 3.1 Implement `resolveParallelMaxWorkers(env?)` in `vitest.workers.ts` (`"50%"` default, validated `PI_VITEST_MAX_WORKERS` override with safe fallback) and bind `PARALLEL_MAX_WORKERS = resolveParallelMaxWorkers()`.
- [x] 3.2 Update `scripts/__tests__/vitest-workers.test.mjs` (exemplar: `scripts/__tests__/vitest-workers.test.mjs`) to unit-test `resolveParallelMaxWorkers` across local, CI, valid override, and invalid inputs (Triple: `{}` / `{ CI: "true" }` / valid & invalid `PI_VITEST_MAX_WORKERS` · invoke `resolveParallelMaxWorkers` · returns `"50%"` / parsed override / `"50%"` fallback) (test-plan #S1).
- [x] 3.3 Run `scripts/__tests__/vitest-workers.test.mjs` and confirm `packages/server`, `packages/extension`, `packages/client/vitest.node.config.ts`, and `setup-home-perfile.ts` configs all remain on `pool: "forks"` (exemplar: `scripts/__tests__/vitest-workers.test.mjs`; Triple: monorepo vitest configs · run census guard · guard passes with forks preserved on all process/HOME-mutating projects) (test-plan #S3).

## 4. Full-suite stability and timing verification
Blocked by: 3

- [x] 4.1 Run full `npm test` 3 consecutive times, record post-change wall-clock timings vs baseline, and run `npm run quality:changed` (exemplar: `scripts/__tests__/vitest-workers.test.mjs`; Triple: full `npm test` with default `"50%"` workers + client `pool: "threads"` · run 3 consecutive times · no failures beyond the pre-change baseline and a measurable `packages/client` wall-clock reduction) (test-plan #S4). Result at the final `"50%"` default: client 99s → ~60s; full `npm test` ~757–791s (≈ baseline 760s; no flakes beyond the pre-existing machine-noise set). `"75%"` measured separately: 656s (−14%) but extra timing-flaky failures in 2 of 3 runs → not the default (user decision).
