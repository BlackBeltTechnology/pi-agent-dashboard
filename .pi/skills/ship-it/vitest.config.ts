import { defineConfig } from "vitest/config";

/**
 * Vitest project for the ship-it skill's text-contract tests.
 *
 * The decision helpers it was created for (`manifest.ts`, `no-weakening.ts`,
 * `review-gate.ts`, …) now live in `packages/openspec-pipeline` (their unit tests
 * with them); what remains here pins the skill prose (`skill-contract`,
 * `deps-gate-wiring`, `situation-brief-rule`, `ship-change-text`).
 *
 * See change: wire-local-review-gate, add-portable-openspec-pipeline.
 */
export default defineConfig({
  test: {
    include: ["scripts/__tests__/**/*.test.ts"],
    environment: "node",
    pool: "forks",
    maxWorkers: "50%",
  },
});
