import { defineConfig } from "vitest/config";
import { PARALLEL_MAX_WORKERS } from "../../vitest.workers";

export default defineConfig({
  test: {
    // Short project name so `vitest --project context-manager` resolves (the
    // default is the scoped package name). See change: context-manager-kernel.
    name: "context-manager",
    include: ["src/**/__tests__/**/*.test.ts"],
    environment: "node",
    pool: "forks",
    // Must match the default-group peers: the root runner refuses to group two
    // projects that disagree on maxWorkers under the same sequence.groupOrder.
    maxWorkers: PARALLEL_MAX_WORKERS,
  },
});
