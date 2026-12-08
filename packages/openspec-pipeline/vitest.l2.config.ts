import { defineConfig } from "vitest/config";

/**
 * L2 slow project: real `npm pack` + `npm install` (pack-install.test.ts) and
 * any `*.l2.test.ts` (real git remotes, subprocess isolation e2e). Kept out of
 * the fast L1 project in `vitest.config.ts`.
 */
export default defineConfig({
  test: {
    name: "openspec-pipeline-l2",
    include: ["src/**/__tests__/**/*.l2.test.ts", "src/__tests__/pack-install.test.ts"],
    environment: "node",
    pool: "forks",
    maxWorkers: 1,
    testTimeout: 180000,
    hookTimeout: 180000,
    globalSetup: ["./scripts/vitest-global-setup.mjs"],
  },
});
