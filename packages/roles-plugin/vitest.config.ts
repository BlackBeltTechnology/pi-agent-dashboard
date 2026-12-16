import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";
import { BUDGET_TEST_EXCLUDE, PARALLEL_MAX_WORKERS } from "../../vitest.workers";

export default defineConfig({
  plugins: [react()],
  test: {
    include: ["src/**/__tests__/**/*.test.{ts,tsx}"],
    environment: "jsdom",
    pool: "threads",
    exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE],
    maxWorkers: PARALLEL_MAX_WORKERS,
    // The fs-watcher tests wait on a debounced real `fs.watch`; contention
    // headroom, not a hang budget (mirrors packages/extension).
    testTimeout: 30_000,
    globalSetup: ["@blackbelt-technology/pi-dashboard-shared/test-support/setup-home.ts"],
  },
});
