/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Timed copy of the oversized-address case of `setup.test.ts` (E5): `isEmail` stays linear (no regex
 * backtracking). The functional outcome (`false`) stays covered by the blocking case in `setup.test.ts`.
 * See change: improve-gmail-plugin-setup-ux; migrate-budget-assertions (B-google-03).
 */
import { describe, expect, it } from "vitest";
import { isEmail } from "../setup.js";

describe("E5 — owner email (budgets)", () => {
  it("rejects an oversized hostile address in linear time (no regex backtracking)", () => {
    const hostile = `!@${"!.".repeat(50_000)}`;
    const started = performance.now();
    expect(isEmail(hostile)).toBe(false);
    expect(performance.now() - started).toBeLessThan(50);
  });
});
