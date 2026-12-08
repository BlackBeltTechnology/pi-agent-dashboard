/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * RetrySettingsSection schedule math (test-plan #P1): `computeSchedule` stays O(1) for a huge legal attempt count
 * (< 50 ms for 1e9 attempts). The same result is asserted without a time bound in the blocking
 * "stays O(1) for a huge legal attempt count" case of `RetrySettingsSection.test.tsx`.
 *
 * Split from `RetrySettingsSection.test.tsx`. See change: migrate-budget-assertions (B-client-01).
 */
import { describe, expect, it } from "vitest";
import { computeSchedule } from "../settings/RetrySettingsSection.js";

describe("RetrySettingsSection — agent delay cap (fix-retry-delay-cap) budget", () => {
  it("stays O(1) for a huge legal attempt count (test-plan #P1)", () => {
    const start = performance.now();
    const s = computeSchedule(1_000_000_000, 2000, 60000);
    expect(performance.now() - start).toBeLessThan(50);
    // 2+4+8+16+32 s below the cap, then 60 s for the remaining 999_999_995.
    expect(s.totalMs).toBe(62000 + 999_999_995 * 60000);
    expect(s.capFromAttempt).toBe(6);
  });
});
