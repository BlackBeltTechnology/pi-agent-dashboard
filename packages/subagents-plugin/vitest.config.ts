import { configDefaults, defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { BUDGET_TEST_EXCLUDE, PARALLEL_MAX_WORKERS } from "../../vitest.workers";

export default defineConfig({
  plugins: [react()],
  test: {
    include: ["src/**/__tests__/**/*.test.{ts,tsx}"],
    // `*.budget.test.*` runs only in the nightly budget lane (RUN_BUDGET_TESTS=1).
    exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE],
    environment: "jsdom",
    pool: "forks",
    maxWorkers: PARALLEL_MAX_WORKERS,
    // `src/server/__tests__/core-*` moved from packages/server and boot a full server: same
    // budget as packages/server/vitest.config.ts. See change: externalize-flows-and-subagents (5.2).
    testTimeout: 30_000,
    hookTimeout: 30_000,
    globalSetup: ["@blackbelt-technology/pi-dashboard-shared/test-support/setup-home.ts"],
    // Per-file HOME isolation for the HOME-writing test(s) under parallelism.
    // See change: parallelize-test-suite.
    setupFiles: [path.resolve(__dirname, "../shared/src/test-support/setup-home-perfile.ts")],
  },
});
