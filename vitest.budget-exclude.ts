/**
 * Budget-lane switch (change: stabilize-blocking-test-lanes, design.md D1;
 * moved here by migrate-budget-assertions, design.md D9).
 *
 * `*.budget.test.*` files are timing/size-budget tests that run ONLY in the
 * nightly budget lane (`pnpm run test:budget` sets `RUN_BUDGET_TESTS=1`). Every
 * vitest config whose project collects such a file spreads this list into
 * `test.exclude` (with `configDefaults.exclude`), so a blocking run
 * (`npm test`, PR shards) never collects one — not even its module top level.
 * Only the exact value `"1"` lifts the exclusion. Lane membership is judged by
 * `scripts/check-budget-lane.mjs`, which never sets the variable.
 *
 * Deliberately dependency-free: the serial projects (`maxWorkers: 1`) read the
 * list from here and must never name `vitest.workers` (E16 matches the whole
 * config text), and `vitest.workers.ts` re-exports this value, so a cycle
 * through it would break both. Reached by RELATIVE path only (E17).
 */
export const BUDGET_TEST_EXCLUDE: string[] = process.env.RUN_BUDGET_TESTS === "1" ? [] : ["**/*.budget.test.*"];
