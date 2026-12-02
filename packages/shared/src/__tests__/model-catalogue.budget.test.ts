/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * #P2 — `mergeModelOptions` large-union p95 budget. Moved whole from `model-catalogue.test.ts`
 * (the merge outcome stays covered there by the dedupe cases).
 *
 * See change: migrate-budget-assertions (B-shared-10).
 */
import { describe, expect, it } from "vitest";
import { mergeModelOptions } from "../model-catalogue.js";
import type { ModelInfo } from "../types.js";

describe("mergeModelOptions budget", () => {
  it("builds a large union without quadratic blowup (test-plan #P2)", () => {
    const catalogue: ModelInfo[] = Array.from({ length: 500 }, (_, i) => ({ provider: "p", id: `c${i}` }));
    const sessions: ModelInfo[] = Array.from({ length: 10 * 200 }, (_, i) => ({
      provider: "p",
      id: `s${i % 200}`,
    }));
    const samples: number[] = [];
    for (let run = 0; run < 100; run++) {
      const t0 = performance.now();
      mergeModelOptions(catalogue, sessions);
      samples.push(performance.now() - t0);
    }
    samples.sort((a, b) => a - b);
    expect(samples[Math.floor(samples.length * 0.95)]).toBeLessThan(50);
  });
});
