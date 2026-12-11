import { defineConfig } from "vitest/config";
import { PARALLEL_MAX_WORKERS } from "../../../../../vitest.workers";

/**
 * Vitest project for the dashboard:update flow's code nodes + restart watcher
 * decision logic. Handlers run against a fake flow-tools facade; git tests use
 * real git in mkdtemp repos.
 *
 * Registered in the root `vitest.config.ts` next to `.pi/skills/ship-batch`.
 * See change: ship-update-dashboard-flow.
 */
export default defineConfig({
  test: {
    name: "dashboard-update-flow",
    include: ["__tests__/**/*.test.ts"],
    environment: "node",
    pool: "forks",
    maxWorkers: PARALLEL_MAX_WORKERS,
    testTimeout: 30_000,
  },
});
