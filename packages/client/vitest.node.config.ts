import path from "node:path";
import { configDefaults, defineConfig } from "vitest/config";
import { BUDGET_TEST_EXCLUDE, PARALLEL_MAX_WORKERS } from "../../vitest.workers";
import base from "./vitest.config";
import { NODE_ENV_TESTS } from "./vitest.node-tests";

/**
 * Second client project: pure (DOM-free) tests under the `node` environment.
 *
 * A separate config file rather than an inline `extends` on purpose: vitest 4 merges an
 * `extends` project through `mergeConfig`, which CONCATENATES arrays (`include`, `exclude`,
 * `setupFiles`), so an inline node project would inherit the jsdom setup files and its own
 * globs would still be excluded. See change: test-trust-audit (design D5).
 *
 * The jsdom project (`vitest.config.ts`) excludes the same list, so no file runs in both. Both projects spread the
 * budget-lane exclusion (`BUDGET_TEST_EXCLUDE`).
 */
export default defineConfig({
  resolve: base.resolve,
  test: {
    name: "@blackbelt-technology/pi-dashboard-web-node",
    root: path.resolve(__dirname),
    environment: "node",
    pool: "forks",
    maxWorkers: PARALLEL_MAX_WORKERS,
    include: [...NODE_ENV_TESTS],
    // Budget files of node-listed sources are listed in NODE_ENV_TESTS too; the blocking lane must not collect them.
    // See change: migrate-budget-assertions (D3, D9).
    exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE],
    globalSetup: base.test?.globalSetup,
    // The core reducer no longer folds `subagent_*` itself; the FIXTURE plugin slice is registered here.
    setupFiles: ["./src/test-support/fixture-plugin-slice.ts"],
    testTimeout: base.test?.testTimeout,
  },
});
