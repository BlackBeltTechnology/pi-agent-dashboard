/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Proximity search bounds (bound-kb-proximity-search test-plan #P1, #P2, #P3, #F1; spec kb-fts5-search-store:
 * "return in under 100 ms"). The timed work runs in a spawned node child killed after a hard cap, as in the
 * blocking `proximity-perf.test.ts`, which keeps the exactness / boost / hit-count / no-warn assertions.
 * See change: migrate-budget-assertions (M-kb-04, M-kb-05, M-kb-06).
 */
import { describe, expect, it } from "vitest";
import { CAP_MS, runChild } from "./helpers/proximity-perf-runner.js";

describe("proximity performance (child-capped)", () => {
  it("P1: proximityDelta on ≥10 terms × 100 interleaved repeats is < 100 ms", async () => {
    const r = await runChild("delta");
    for (const key of ["10x100", "6x50", "8x100"] as const) expect(r[key].ms).toBeLessThan(100);
  }, CAP_MS + 5_000);

  it("P2/F1: end-to-end store.search over the pathological chunk (and a ≈450 KB one) is < 100 ms, no event-loop block", async () => {
    const r = await runChild("search");
    const s = r.search;
    expect(s.ms).toBeLessThan(100);
    expect(s.maxDelayMs).toBeLessThan(100);
    expect(s.elapsedMs).toBeLessThan(100);
  }, CAP_MS + 5_000);

  it("P3: a 600-doc pool (≈5 KB each, 6 interleaved terms × 20) searches in < 100 ms", async () => {
    const r = await runChild("pool");
    expect(r.pool.ms).toBeLessThan(100);
  }, CAP_MS + 5_000);
});
