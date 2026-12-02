import { defineConfig } from "vitest/config";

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
    maxWorkers: "50%",
    testTimeout: 30_000,
  },
});
