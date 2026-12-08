import { defineConfig } from "vitest/config";

/**
 * Vitest project for the implement-it skill (pure dispatch decisions in
 * `scripts/decide.ts`). Registered in the root `vitest.config.ts`.
 * See change: implement-it.
 */
export default defineConfig({
  test: {
    include: ["scripts/__tests__/**/*.test.ts"],
    environment: "node",
    pool: "forks",
    // Must match the peer projects' maxWorkers (same sequence.groupOrder).
    maxWorkers: "50%",
  },
});
