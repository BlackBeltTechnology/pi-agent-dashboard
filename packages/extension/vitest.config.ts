import path from "node:path";
import { configDefaults, defineConfig } from "vitest/config";
import { BUDGET_TEST_EXCLUDE, PARALLEL_MAX_WORKERS } from "../../vitest.workers";

export default defineConfig({
  test: {
    include: ["src/**/__tests__/**/*.test.ts"],
    environment: "node",
    pool: "forks",
    exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE],
    maxWorkers: PARALLEL_MAX_WORKERS,
    // Session/agent command tests boot heavy async paths that blew the 5s
    // default under fork contention. Contention headroom, not a hang budget.
    // See change: contention-harden-real-process-tests.
    testTimeout: 30_000,
    globalSetup: ["@blackbelt-technology/pi-dashboard-shared/test-support/setup-home.ts"],
    // Per-file HOME isolation: model-resolve / alias-seam tests write
    // ~/.pi/agent/providers.json and clobber each other across parallel forks
    // without it. Config-relative path so worktree-local source wins.
    // See change: parallelize-test-suite, extract-roles-from-core (role-manager moved out).
    setupFiles: [path.resolve(__dirname, "../shared/src/test-support/setup-home-perfile.ts")],
  },
  resolve: {
    // Worktree-local shared source wins over the hoisted-workspace symlink
    // (which escapes to the main checkout), so tests see the same code the
    // build does. Mirrors packages/server + packages/client vitest configs.
    // See change: honor-native-models-json-metadata.
    alias: {
      "@blackbelt-technology/pi-dashboard-shared": path.resolve(__dirname, "../shared/src"),
    },
  },
});
