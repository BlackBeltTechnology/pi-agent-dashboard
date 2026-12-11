import { defineConfig } from "vitest/config";
import { PARALLEL_MAX_WORKERS } from "../../../vitest.workers";

/**
 * Vitest project for the ship-batch skill (pure scheduler / outcome / lock /
 * args modules + the runner driven through injected adapters).
 *
 * Registered in the root `vitest.config.ts` (the ship-it skill and its tests now live in `packages/openspec-pipeline`).
 * See change: add-ship-batch-orchestrator.
 */
export default defineConfig({
  test: {
    include: ["scripts/__tests__/**/*.test.ts"],
    environment: "node",
    pool: "forks",
    maxWorkers: PARALLEL_MAX_WORKERS,
    // Runner tests drive real git in mkdtemp repos.
    testTimeout: 30_000,
  },
});
