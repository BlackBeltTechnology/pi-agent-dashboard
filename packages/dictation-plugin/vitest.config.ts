import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";
import { BUDGET_TEST_EXCLUDE, PARALLEL_MAX_WORKERS } from "../../vitest.workers";

export default defineConfig({
  plugins: [react()],
  test: {
    include: ["src/**/__tests__/**/*.test.{ts,tsx}"],
    // `*.budget.test.*` runs only in the nightly budget lane (RUN_BUDGET_TESTS=1).
    exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE],
    environment: "jsdom",
    pool: "threads",
    maxWorkers: PARALLEL_MAX_WORKERS,
    setupFiles: ["./src/test-support/cleanup.ts"],
    globalSetup: ["@blackbelt-technology/pi-dashboard-shared/test-support/setup-home.ts"],
  },
});
