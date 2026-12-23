import { configDefaults, defineConfig } from "vitest/config";
// Dependency-free root budget-lane module: this project is serial (E16). See change: migrate-budget-assertions.
import { BUDGET_TEST_EXCLUDE } from "../../vitest.budget-exclude";

export default defineConfig({
  test: {
    include: ["src/**/__tests__/**/*.test.ts"],
    exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE],
    environment: "node",
    pool: "forks",
    // These tests start processes or do heavy file I/O; the 5 s default is too short under
    // fork contention. Contention headroom, not a hang budget.
    // See change: fix-recurring-flaky-tests.
    testTimeout: 30_000,
    // Serial on purpose: these tests share the extension's reindex state.
    // A distinct groupOrder is REQUIRED — the root runner refuses to group two
    // projects that disagree on maxWorkers under the same order.
    // See change: fix-kb-search-retrieval-quality.
    maxWorkers: 1,
    sequence: { groupOrder: 1 },
    // Tool-level suites exercise the in-process retrieval path: several spy on
    // SqliteFtsStore on the session thread, which a worker thread cannot see.
    // The query-worker-*.test.ts suites opt into the worker explicitly, and the
    // W9 parity test pins both paths to identical results.
    // See change: bound-kb-proximity-search.
    env: { KB_QUERY_WORKER: "0" },
  },
});
