import { configDefaults, defineConfig } from "vitest/config";
import { BUDGET_TEST_EXCLUDE } from "../../vitest.budget-exclude";

export default defineConfig({
  test: {
    include: ["src/**/__tests__/**/*.test.ts"],
    exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE],
    environment: "node",
    pool: "forks",
    globalSetup: ["@blackbelt-technology/pi-dashboard-shared/test-support/setup-home.ts"],
  },
});
