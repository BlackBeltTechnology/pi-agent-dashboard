import { configDefaults, defineConfig } from "vitest/config";
import { BUDGET_TEST_EXCLUDE, PARALLEL_MAX_WORKERS } from "../../vitest.workers";

export default defineConfig({
  test: {
    include: ["src/**/__tests__/**/*.test.ts"],
    environment: "node",
    // Match the repo-wide project convention so the root runner can group this
    // project with the others. See change: add-memory-eval-tier-r.
    pool: "forks",
    exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE],
    maxWorkers: PARALLEL_MAX_WORKERS,
    // Stub-`pi` + timeout tests spawn real children.
    testTimeout: 30_000,
  },
});
