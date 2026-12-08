/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * P2 SVG validator cost: a 16 MiB worst-case SVG validates in <= 2 s (max of 5 runs). The blocking
 * `format-validators.test.ts` keeps the functional outcome (the same document validates ok).
 * See change: migrate-budget-assertions (B-craftweb-01).
 */
import { describe, expect, it } from "vitest";
import { validate } from "../validators/index.mjs";
import { worstCaseSvg } from "./format-fixtures.js";

describe("P2 SVG validator cost", () => {
  it("a 16 MiB worst-case SVG validates in ≤ 2 s (max of 5 runs)", () => {
    const b = worstCaseSvg();
    let max = 0;
    for (let r = 0; r < 5; r++) {
      const t0 = performance.now();
      expect(validate(b, ".svg").ok).toBe(true);
      max = Math.max(max, performance.now() - t0);
    }
    expect(max).toBeLessThanOrEqual(2000);
  });
});
