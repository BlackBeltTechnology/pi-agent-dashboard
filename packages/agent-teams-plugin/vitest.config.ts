import path from "node:path";
import { configDefaults, defineConfig } from "vitest/config";
import { BUDGET_TEST_EXCLUDE, PARALLEL_MAX_WORKERS } from "../../vitest.workers";

export default defineConfig({
  test: {
    include: ["src/**/__tests__/**/*.test.{ts,tsx}"],
    // Server/bridge-centric package (store, lane handlers, faux-pi-rpc
    // harness): node env. A client test opts into jsdom with a
    // `// @vitest-environment jsdom` docblock.
    environment: "node",
    pool: "forks",
    // These tests start processes or do heavy file I/O; the 5 s default is too short under
    // fork contention. Contention headroom, not a hang budget.
    // See change: fix-recurring-flaky-tests.
    testTimeout: 30_000,
    exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE],
    maxWorkers: PARALLEL_MAX_WORKERS,
    globalSetup: ["@blackbelt-technology/pi-dashboard-shared/test-support/setup-home.ts"],
    // Per-file HOME isolation — the team store writes under
    // `$HOME/.pi/dashboard/…`; parallel forks must not share one store dir.
    setupFiles: [path.resolve(__dirname, "../shared/src/test-support/setup-home-perfile.ts")],
  },
});
