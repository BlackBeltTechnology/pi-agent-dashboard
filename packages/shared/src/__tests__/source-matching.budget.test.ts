/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * #P5 — `sourcesMatch` linear-time budget on a 100 000-slash run. The blocking copy in
 * `source-matching.test.ts` keeps the `result === true` outcome without the clock bound.
 *
 * Split from `source-matching.test.ts`. See change: migrate-budget-assertions (B-shared-22).
 */
import { describe, expect, it } from "vitest";
import { sourcesMatch } from "../source-matching.js";

describe("localPathBasename trimming via sourcesMatch (fix-codeql-small-findings #E6 #P5)", () => {
  it("P5: a 100 000-slash run stays under 100 ms", () => {
    const src = "/".repeat(100_000) + "x";
    const t0 = performance.now();
    const result = sourcesMatch(src, "git:github.com/o/x");
    expect(performance.now() - t0).toBeLessThan(100);
    expect(result).toBe(true);
  });
});
