import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";
import { BUDGET_TEST_EXCLUDE, PARALLEL_MAX_WORKERS } from "../../vitest.workers";

const tixApi = (path: string) => fileURLToPath(new URL(`../tix-api/src/${path}`, import.meta.url));

export default defineConfig({
  test: {
    include: ["src/**/__tests__/**/*.test.ts"],
    exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE],
    environment: "node",
    pool: "forks",
    maxWorkers: PARALLEL_MAX_WORKERS,
    // Real git and SQLite; keep headroom on a loaded CI runner.
    testTimeout: 30_000,
    globalSetup: ["@blackbelt-technology/pi-dashboard-shared/test-support/setup-home.ts"],
  },
  resolve: {
    // The package's exports point at `dist/`, which a fresh checkout does not have.
    alias: [
      { find: /^@blackbelt-technology\/tix-api$/, replacement: tixApi("format/index.ts") },
      { find: /^@blackbelt-technology\/tix-api\/api$/, replacement: tixApi("api/index.ts") },
    ],
  },
});
