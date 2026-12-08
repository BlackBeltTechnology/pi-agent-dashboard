import { configDefaults, defineConfig } from "vitest/config";
// Dependency-free root budget-lane module: this project is serial (E16). See change: migrate-budget-assertions.
import { BUDGET_TEST_EXCLUDE } from "../../vitest.budget-exclude";

export default defineConfig({
	test: {
		include: ["src/**/__tests__/**/*.test.ts"],
		exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE],
		environment: "node",
		pool: "forks",
		maxWorkers: 1,
		globalSetup: ["@blackbelt-technology/pi-dashboard-shared/test-support/setup-home.ts"],
	},
});
