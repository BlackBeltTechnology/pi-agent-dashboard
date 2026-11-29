import path from "node:path";
import { configDefaults, defineConfig } from "vitest/config";
import { BUDGET_TEST_EXCLUDE, PARALLEL_MAX_WORKERS } from "../../vitest.workers";

export default defineConfig({
  test: {
    include: ["src/**/__tests__/**/*.test.ts"],
    // Budget files run only in the nightly lane (RUN_BUDGET_TESTS=1). The real-pi
    // integration suite runs in the real-process lane
    // (packages/server/vitest.real-process.config.ts).
    exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE, "src/**/__tests__/**/*.integration.test.ts"],
    environment: "node",
    pool: "forks",
    maxWorkers: PARALLEL_MAX_WORKERS,
    testTimeout: 30_000,
    globalSetup: ["@blackbelt-technology/pi-dashboard-shared/test-support/setup-home.ts"],
  },
  resolve: {
    alias: {
      "@blackbelt-technology/pi-dashboard-shared": path.resolve(__dirname, "../shared/src"),
      "@blackbelt-technology/pi-dashboard-session-distiller": path.resolve(__dirname, "../session-distiller/src"),
    },
  },
});
