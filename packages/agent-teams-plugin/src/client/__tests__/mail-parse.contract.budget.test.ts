/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * `parseNoticeItems` is linear: a 100 KB body of items parses in < 2 s. N-for-N item parsing stays covered by
 * the blocking "0 items for an empty body, 1 for one, N for N" case in `mail-parse.contract.test.ts`.
 *
 * Split from `mail-parse.contract.test.ts`. See change: migrate-budget-assertions (B-teams-03).
 */
import { describe, expect, it } from "vitest";
import { parseNoticeItems } from "../mail-parse.js";

describe("parseNoticeItems (S7, S8 parser rows)", () => {
  it("is linear: a 100 KB body of items stays within a small constant factor of its length", () => {
    const big = Array.from({ length: 5000 }, (_, i) => `• item ${i}\n│ cont ${i}`).join("\n");
    expect(big.length).toBeGreaterThan(50_000);
    const t0 = performance.now();
    expect(parseNoticeItems(big)).toHaveLength(5000);
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});
