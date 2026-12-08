# vitest.budget.config.ts — index

Third vitest project, registered at root after build-contract. `name: "electron-budget"`, include `src/**/*.budget.test.ts` only (never broaden: would pull orphaned tests into root runs), exclude `configDefaults.exclude` + `BUDGET_TEST_EXCLUDE`, node env, `forks`, `maxWorkers: PARALLEL_MAX_WORKERS` (matches build-contract group), same `globalSetup`. Empty in blocking runs; nightly `test:budget` (`RUN_BUDGET_TESTS=1`) collects it. See change: migrate-budget-assertions
