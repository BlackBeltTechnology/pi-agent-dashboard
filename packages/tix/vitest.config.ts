import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";
import { BUDGET_TEST_EXCLUDE, PARALLEL_MAX_WORKERS } from "../../vitest.workers";

const api = (path: string): string => fileURLToPath(new URL(`../tix-api/src/${path}/index.ts`, import.meta.url));

export default defineConfig({
  // In-process tests run the API from source, with its test seams. Process-level tests run the build.
  resolve: {
    alias: [
      { find: /^@blackbelt-technology\/tix-api\/api$/, replacement: api("api") },
      { find: /^@blackbelt-technology\/tix-api$/, replacement: api("format") },
    ],
  },
  test: {
    include: ["src/**/__tests__/**/*.test.ts"],
    exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE],
    environment: "node",
    pool: "forks",
    maxWorkers: PARALLEL_MAX_WORKERS,
    // Real git repositories and real processes; keep headroom on a loaded CI runner.
    testTimeout: 30_000,
    globalSetup: ["@blackbelt-technology/pi-dashboard-shared/test-support/setup-home.ts", "./test-support/build.ts"],
  },
});
