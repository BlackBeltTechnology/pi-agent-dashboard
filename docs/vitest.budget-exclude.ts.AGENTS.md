# vitest.budget-exclude.ts — index

(repo root) Budget switch module. Exports `BUDGET_TEST_EXCLUDE`. `["**/*.budget.test.*"]` unless `RUN_BUDGET_TESTS === "1"`, then `[]`. Imports nothing. Leaf module: serial configs import it without `PARALLEL_MAX_WORKERS` edge.

`vitest.workers.ts` re-exports it. Parallel configs import via `vitest.workers`.

39 vitest config files reference `BUDGET_TEST_EXCLUDE`. 36 spread it (`...BUDGET_TEST_EXCLUDE`) into `test.exclude`. Serial-project configs (`deck3d`, `kb-extension`, `mockup-loop`, `electron`) import from `../../vitest.budget-exclude` only.

Root project `electron-budget` (`packages/electron/vitest.budget.config.ts`) collects `src/**/*.budget.test.ts` under `RUN_BUDGET_TESTS=1`.

Only `npm run test:budget` sets `RUN_BUDGET_TESTS=1`. Guards: `scripts/check-budget-lane.mjs` (CI), `scripts/__tests__/vitest-workers.test.mjs`. See change: migrate-budget-assertions (design D9), stabilize-blocking-test-lanes.
