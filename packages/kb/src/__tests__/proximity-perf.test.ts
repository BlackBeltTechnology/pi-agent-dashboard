// Tests for change: bound-kb-proximity-search — pathological proximity inputs
// finish fast and never block the event loop (design D1, D5). Folded from
// openspec/changes/bound-kb-proximity-search/test-plan.md (#P1, #P2, #P3, #F1).
// The timed work runs in a child killed after a hard cap: before the fix the
// exponential DFS never finishes, and the cap turns that into a failure, not a
// hung runner. Exemplar: helpers/lease-worker.mts + git-scope-lease.test.ts.
import { describe, expect, it } from "vitest";
import { CAP_MS, closedForm, runChild } from "./helpers/proximity-perf-runner.js";

// The "< 100 ms" bounds (and the event-loop delay bound) live in proximity-perf.budget.test.ts (budget lane).
describe("proximity performance (child-capped)", () => {
  it("P1: proximityDelta on ≥10 terms × 100 interleaved repeats finishes and is exact", async () => {
    const r = await runChild("delta");
    for (const [key, k] of [["10x100", 10], ["6x50", 6], ["8x100", 8]] as const) {
      expect(r[key].value).toBeCloseTo(closedForm(k), 10);
    }
  }, CAP_MS + 5_000);

  it("P2/F1: end-to-end store.search over the pathological chunk (and a ≈450 KB one) finishes, boosted, no warn", async () => {
    const r = await runChild("search");
    const s = r.search;
    expect(s.bigChars).toBeGreaterThan(440_000);
    expect(s.paths).toEqual(expect.arrayContaining(["small.md", "big.md"]));
    expect(s.boost["small.md"]).toBeCloseTo(closedForm(10), 10);
    expect(s.boost["big.md"]).toBeCloseTo(closedForm(10), 10);
    expect(r.warns).toBe(0); // the budget guard did not fire
  }, CAP_MS + 5_000);

  it("P3: a 600-doc pool (≈5 KB each, 6 interleaved terms × 20) finds 10 hits without the guard firing", async () => {
    const r = await runChild("pool");
    expect(r.pool.hits).toBe(10);
    expect(r.warns).toBe(0);
  }, CAP_MS + 5_000);
});
