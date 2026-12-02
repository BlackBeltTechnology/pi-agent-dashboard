import { configDefaults, defineConfig } from "vitest/config";
// Dependency-free root budget-lane module: this project is serial (E16). See change: migrate-budget-assertions.
import { BUDGET_TEST_EXCLUDE } from "../../vitest.budget-exclude";

/**
 * deck3d runs browser-driving suites (mermaid harvest, render/check) through a
 * shared Playwright chromium. They must be serialised — concurrent chromium
 * launches are both slow and flaky — so this project declares a single worker
 * rather than the repo's parallel default. See design D2/D8.
 */
export default defineConfig({
  test: {
    include: ["src/**/__tests__/**/*.test.ts"],
    exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE],
    environment: "node",
    pool: "forks",
    maxWorkers: 1,
    testTimeout: 60000,
    passWithNoTests: true,
  },
});
