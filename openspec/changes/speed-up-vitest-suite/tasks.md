# Tasks

## 1. Baseline measurement
Blocked by: none

- [ ] 1.1 Record baseline wall-clock duration for `npx vitest run --project packages/client` and full `npm test` (piped to `/tmp/pi-test.log`).

## 2. Isolate thread-unsafe client tests and enable `pool: "threads"`
Blocked by: 1

- [ ] 2.1 Audit and isolate the `process.env`-mutating and child-process-spawning tests in `packages/client` (`ProviderAuthSection.test.tsx`, `ContextBreakdownDrawer.test.ts`, `SessionHeader.context-breakdown.test.ts`, `PairingApprovalDialog.test.tsx`, `trusted-types.test.ts`, `viewer-registry.test.tsx`, `YoloIndicators.test.tsx`, `client-env-split.test.ts`, `tailwind-source-coverage.test.ts`) by removing shared `process.env` mutation or moving pure node/spawn tests into `packages/client/vitest.node-tests.ts`.
- [ ] 2.2 Switch `packages/client/vitest.config.ts` from `pool: "forks"` to `pool: "threads"` (keeping `isolate: true`) and run `npx vitest run --project packages/client` 3 consecutive times (exemplar: `scripts/__tests__/vitest-workers.test.mjs`; Triple: `packages/client` under `pool: "threads"` + `isolate: true` · run 3 consecutive times · all 3 runs exit 0 with zero `process.env` or thread-safety failures) (test-plan #S2).

## 3. Update `vitest.workers.ts` and census tests
Blocked by: 2

- [ ] 3.1 Implement `resolveParallelMaxWorkers(env?)` in `vitest.workers.ts` (`"75%"` local default, `"50%"` when `CI` is set, validated `PI_VITEST_MAX_WORKERS` override with safe fallback) and bind `PARALLEL_MAX_WORKERS = resolveParallelMaxWorkers()`.
- [ ] 3.2 Update `scripts/__tests__/vitest-workers.test.mjs` (exemplar: `scripts/__tests__/vitest-workers.test.mjs`) to unit-test `resolveParallelMaxWorkers` across local, CI, valid override, and invalid inputs (Triple: `{}` / `{ CI: "true" }` / valid & invalid `PI_VITEST_MAX_WORKERS` · invoke `resolveParallelMaxWorkers` · returns `"75%"` / `"50%"` / parsed override / safe default fallback) (test-plan #S1).
- [ ] 3.3 Run `scripts/__tests__/vitest-workers.test.mjs` and confirm `packages/server`, `packages/extension`, `packages/client/vitest.node.config.ts`, and `setup-home-perfile.ts` configs all remain on `pool: "forks"` (exemplar: `scripts/__tests__/vitest-workers.test.mjs`; Triple: monorepo vitest configs · run census guard · guard passes with forks preserved on all process/HOME-mutating projects) (test-plan #S3).

## 4. Full-suite stability and timing verification
Blocked by: 3

- [ ] 4.1 Run full `npm test` 3 consecutive times, record post-change wall-clock timings vs baseline, and run `npm run quality:changed` (exemplar: `scripts/__tests__/vitest-workers.test.mjs`; Triple: full `npm test` with `"75%"` local workers + client `pool: "threads"` · run 3 consecutive times · 3 green runs with zero contention flakes and measurable wall-clock reduction) (test-plan #S4).
