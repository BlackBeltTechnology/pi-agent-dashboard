import { configDefaults, defineConfig } from "vitest/config";
import { BUDGET_TEST_EXCLUDE, PARALLEL_MAX_WORKERS } from "../../vitest.workers";

export default defineConfig({
  test: {
    // Short project name so `vitest --project context-manager` resolves (the
    // default is the scoped package name). See change: context-manager-kernel.
    name: "context-manager",
    include: ["src/**/__tests__/**/*.test.ts"],
    // Budget files run only in the nightly lane (RUN_BUDGET_TESTS=1); see vitest.workers.ts.
    exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE],
    environment: "node",
    pool: "forks",
    // Must match the default-group peers: the root runner refuses to group two
    // projects that disagree on maxWorkers under the same sequence.groupOrder.
    maxWorkers: PARALLEL_MAX_WORKERS,
  },
});
