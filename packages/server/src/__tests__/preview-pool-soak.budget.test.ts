/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * test-plan #RP1 — per-request principal re-check cost: the median pool-request time with a 1000-device registry is
 * ≤ 2× the 1-device median (+0.25 ms scheduler noise). Moved from `preview-pool-soak.test.ts`; the call-count outcomes
 * (`activeIds()` never built on the request path, ≤ 3 liveness calls over 3 sweeps) stay blocking there.
 * Rig shared via `helpers/preview-pool-rp1-rig.ts`.
 * See change: migrate-budget-assertions.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRp1Rig } from "./helpers/preview-pool-rp1-rig.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
  vi.restoreAllMocks();
});

describe("per-request principal re-check cost (test-plan #RP1)", () => {
  const { run } = createRp1Rig(cleanups);

  it("RP1: admit cost does not grow with the registry", async () => {
    const one = await run(1);
    const many = await run(1000);
    expect(many.requestPathActiveIds).toBe(0);
    expect(one.requestPathActiveIds).toBe(0);
    console.info(`[RP1] median request: 1 device ${one.median.toFixed(3)}ms, 1000 devices ${many.median.toFixed(3)}ms`);
    expect(many.median).toBeLessThanOrEqual(2 * one.median + 0.25); // ≤ 2× (the +0.25 ms absorbs scheduler noise on a sub-millisecond loopback hop)
  }, 120_000);
});
