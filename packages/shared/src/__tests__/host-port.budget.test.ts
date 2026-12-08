/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * `normalizeHostKey` backtracking budget on a 100 000-dot run (ReDoS guard). Moved whole from
 * `host-port.test.ts`; the trailing-dot strip itself is covered there by the `Home.LOCAL.` case.
 *
 * See change: migrate-budget-assertions (B-shared-09).
 */
import { describe, expect, it } from "vitest";
import { normalizeHostKey } from "../host-port.js";

describe("normalizeHostKey budget", () => {
  it("normalizes a long run of trailing dots without backtracking", () => {
    const t0 = Date.now();
    expect(normalizeHostKey("a" + ".".repeat(100_000))).toBe("a");
    expect(Date.now() - t0).toBeLessThan(200);
  });
});
