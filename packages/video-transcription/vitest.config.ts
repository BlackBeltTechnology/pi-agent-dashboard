import { configDefaults, defineConfig } from "vitest/config";
import { BUDGET_TEST_EXCLUDE } from "../../vitest.workers";

export default defineConfig({
  test: {
    include: ["src/**/__tests__/**/*.test.ts"],
    exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE],
    environment: "node",
    pool: "forks",
    maxWorkers: 1,
    testTimeout: 30000,
  },
});
