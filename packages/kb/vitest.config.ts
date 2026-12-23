import { configDefaults, defineConfig } from "vitest/config";
import { BUDGET_TEST_EXCLUDE, PARALLEL_MAX_WORKERS } from "../../vitest.workers";

export default defineConfig({
  test: {
    include: ["src/**/__tests__/**/*.test.ts"],
    environment: "node",
    // Match the repo-wide project convention so the root runner can group this
    // project with the others. See change: fix-kb-search-retrieval-quality.
    pool: "forks",
    // These tests start processes or do heavy file I/O; the 5 s default is too short under
    // fork contention. Contention headroom, not a hang budget.
    // See change: fix-recurring-flaky-tests.
    testTimeout: 30_000,
    exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE],
    maxWorkers: PARALLEL_MAX_WORKERS,
  },
});
