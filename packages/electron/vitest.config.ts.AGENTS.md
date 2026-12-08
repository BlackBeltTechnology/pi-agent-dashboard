# vitest.config.ts — index

Vitest config for electron package. Includes `src/**/__tests__/**/*.test.ts`, node env, `forks` pool, `maxWorkers: 1`, globalSetup from shared `setup-home.ts`. NOT registered at the repo root (pre-existing orphaned tests) — see `vitest.build-contract.config.ts` for the subset that is. Spreads `BUDGET_TEST_EXCLUDE` (from `../../vitest.budget-exclude`, never `vitest.workers`: E16) into `exclude` so `cd packages/electron && npm test` collects no `*.budget.test.*`. See change: migrate-budget-assertions
