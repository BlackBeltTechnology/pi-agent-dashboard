/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * `classifyUrl` stays linear on 100k runs of interior control characters / spaces (CodeQL
 * js/polynomial-redos). The blocking copy in `url-policy.test.ts` keeps both `"blocked"` outcomes
 * without the clock bound.
 *
 * Split from `url-policy.test.ts`. See change: migrate-budget-assertions (B-shared-24).
 */
import { describe, expect, it } from "vitest";
import { classifyUrl } from "../url-policy.js";

describe("classifyUrl — long control runs stay linear (CodeQL js/polynomial-redos)", () => {
  it("a 100k run of interior control characters classifies quickly as blocked", () => {
    const evil = `https://a${"\u0000".repeat(100_000)}b`;
    const t0 = performance.now();
    expect(classifyUrl(evil, "https://dash.example")).toBe("blocked");
    expect(classifyUrl(`${" ".repeat(100_000)}x${" ".repeat(100_000)}`, null)).toBe("blocked");
    expect(performance.now() - t0).toBeLessThan(500);
  });
});
