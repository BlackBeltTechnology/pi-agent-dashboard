import { defineConfig } from "vitest/config";
import { PARALLEL_MAX_WORKERS } from "../../vitest.workers";

/**
 * L1 fast project: pure-function + subprocess CLI tests. The `npm pack` /
 * `npm install` test (pack-install.test.ts) runs in the slower
 * `vitest.l2.config.ts` project, never here.
 */
export default defineConfig({
  test: {
    include: ["src/**/__tests__/**/*.test.ts"],
    exclude: ["src/**/__tests__/**/*.l2.test.ts", "src/__tests__/pack-install.test.ts", "**/node_modules/**"],
    environment: "node",
    pool: "forks",
    maxWorkers: PARALLEL_MAX_WORKERS,
    testTimeout: 30000,
    globalSetup: ["./scripts/vitest-global-setup.mjs"],
  },
});
