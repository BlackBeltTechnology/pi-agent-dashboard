import { configDefaults, defineConfig } from "vitest/config";
import { BUDGET_TEST_EXCLUDE, PARALLEL_MAX_WORKERS } from "../../vitest.workers";

export default defineConfig({
  test: {
    include: ["src/**/__tests__/**/*.test.ts"],
    environment: "node",
    pool: "forks",
    exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE],
    maxWorkers: PARALLEL_MAX_WORKERS,
    // P1 scans 1 MB inputs repeatedly; keep headroom on a loaded CI runner.
    testTimeout: 30000,
  },
});
