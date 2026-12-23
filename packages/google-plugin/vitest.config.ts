import path from "node:path";
import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";
import { BUDGET_TEST_EXCLUDE, PARALLEL_MAX_WORKERS } from "../../vitest.workers";

// google-plugin: server/bridge suites run under node; client suites opt into
// jsdom per file (`// @vitest-environment jsdom`). Worktree-local runtime/shared
// source wins over the hoisted symlink (mirrors blackhole-plugin). See change:
// add-google-connect.
export default defineConfig({
  plugins: [react()],
  test: {
    include: ["src/**/__tests__/**/*.test.{ts,tsx}"],
    environment: "node",
    pool: "forks",
    // These tests start processes or do heavy file I/O; the 5 s default is too short under
    // fork contention. Contention headroom, not a hang budget.
    // See change: fix-recurring-flaky-tests.
    testTimeout: 30_000,
    exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE],
    maxWorkers: PARALLEL_MAX_WORKERS,
    globalSetup: ["@blackbelt-technology/pi-dashboard-shared/test-support/setup-home.ts"],
  },
  resolve: {
    alias: {
      "@blackbelt-technology/dashboard-plugin-runtime/server": path.resolve(__dirname, "../dashboard-plugin-runtime/src/server/index.ts"),
      "@blackbelt-technology/dashboard-plugin-runtime/bridge": path.resolve(__dirname, "../dashboard-plugin-runtime/src/bridge/index.ts"),
      "@blackbelt-technology/dashboard-plugin-runtime/context": path.resolve(__dirname, "../dashboard-plugin-runtime/src/plugin-context.tsx"),
      "@blackbelt-technology/dashboard-plugin-runtime/test-support": path.resolve(__dirname, "../dashboard-plugin-runtime/src/test-support/index.ts"),
      "@blackbelt-technology/dashboard-plugin-runtime/host": path.resolve(
        __dirname,
        "../dashboard-plugin-runtime/src/host.ts",
      ),
      "@blackbelt-technology/dashboard-plugin-runtime/sdk": path.resolve(
        __dirname,
        "../dashboard-plugin-runtime/src/sdk.ts",
      ),
      "@blackbelt-technology/dashboard-plugin-runtime": path.resolve(__dirname, "../dashboard-plugin-runtime/src/index.ts"),
      "@blackbelt-technology/pi-dashboard-shared": path.resolve(__dirname, "../shared/src"),
      // Real host `ui:dialog` for the client tests (focus trap, Escape, focus return).
      "@blackbelt-technology/pi-dashboard-client-utils/Dialog": path.resolve(__dirname, "../client-utils/src/Dialog.tsx"),
    },
  },
});
