/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Chain-recommendation micro-benchmark (test-plan 1.8 / P1): a 2000-row registry resolves in < 50 ms.
 * The small-registry outcomes of `recommendedDefaults` stay in the blocking `chain-model.test.ts`.
 * See change: migrate-budget-assertions (B-blackhole-01).
 */
import { describe, expect, it } from "vitest";
import { recommendedDefaults } from "../chain-model.js";

describe("chain-model budget", () => {
  it("1.8 micro-benchmark: 2000-row synthetic registry completes under 50 ms (P1)", () => {
    const largeRegistry: { provider: string; id: string }[] = [];
    for (let i = 0; i < 2000; i++) {
      if (i % 5 === 0) {
        largeRegistry.push({ provider: `prov-${i % 20}`, id: `model-${i}-flash` });
      } else {
        largeRegistry.push({ provider: `prov-${i % 20}`, id: `model-${i}-pro` });
      }
    }
    const start = performance.now();
    const { chain, found } = recommendedDefaults(largeRegistry);
    const elapsed = performance.now() - start;
    expect(found).toBe(true);
    expect(chain.length).toBe(3);
    expect(elapsed).toBeLessThan(50);
  });
});
