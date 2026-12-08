/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Latency bounds of `scanner.test.ts` (cascade rule-count × element-count; unclosed `<style` / brace-free CSS):
 * ≤ 25 ms per 100 KB (spec untrusted-content-guard). Sole assertions of their cases, moved whole.
 * See change: migrate-budget-assertions (B-ucg-04..06).
 */

import { describe, expect, it } from "vitest";
import { msPer100KB } from "./test-support/scan-timing.js";

describe("css cascade latency (budgets)", () => {
  it("stays within the latency bound on a rule-count × element-count cascade", () => {
    // 8000 × 8000 (~250 KB): large enough that GC / timer granularity do not dominate.
    const rules = ".x{color:red}".repeat(8000);
    const elements = '<p class="x">t</p>'.repeat(8000);
    expect(msPer100KB(`<html><style>${rules}</style>${elements}</html>`)).toBeLessThanOrEqual(25);
  });

  it("stays within the latency bound on unclosed <style / brace-free CSS", () => {
    expect(msPer100KB(`<html>${"<style ".repeat(40_000)}`)).toBeLessThanOrEqual(25);
    expect(msPer100KB(`<html><style>${"a".repeat(300_000)}</style></html>`)).toBeLessThanOrEqual(25);
  });
});
