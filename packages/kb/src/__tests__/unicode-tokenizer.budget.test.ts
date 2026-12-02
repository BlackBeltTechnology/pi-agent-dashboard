/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Tokenizer linear-time bound (fix-kb-unicode-tokenizer test-plan X2): 500 000 combining-mark pairs fold in
 * < 200 ms. The folded result stays asserted in the blocking case of `unicode-tokenizer.test.ts`.
 * See change: migrate-budget-assertions (B-kb-16).
 */
import { describe, expect, it } from "vitest";
import { rawTokens } from "../sqlite-store.js";

describe("kb search: non-ASCII queries (budget)", () => {
  it("pathological combining-mark input folds linearly (X2)", () => {
    const s = "a\u0301".repeat(500_000);
    const t0 = performance.now();
    const out = rawTokens(s);
    expect(performance.now() - t0).toBeLessThan(200);
    expect(out).toEqual(["a".repeat(500_000)]);
  });
});
