// Liveness of the indexer walk + gitignore pre-scan (change: bound-kb-search-freshness,
// test-plan #P3, #P4; K1: max event-loop delay <= 250 ms). Scaled-down trees; the
// full-scale numbers are recorded once in design.md (K3).
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { indexSource, WALK_YIELD_EVERY } from "../indexer.js";
import { makeDeepTree, makeWideDir } from "./helpers/synthetic-tree.js";
import { useWalkFixture } from "./helpers/walk-yield-fixture.js";

// The "event-loop lag <= 250 ms" bounds live in walk-yield.budget.test.ts (budget lane).
const w = useWalkFixture();

describe("walk + gitignore pre-scan yield to the event loop (P3, P4)", () => {
  it("P3: a pass over >= 2 x WALK_YIELD_EVERY directories lets a 10 ms timer fire", async () => {
    const docs = join(w.d, "docs");
    const { dirs, selected } = makeDeepTree(docs, { groups: 40, perGroup: 60, ignoredEvery: 5 });
    expect(dirs).toBeGreaterThanOrEqual(2 * WALK_YIELD_EVERY);
    let ticks = 0;
    const timer = setInterval(() => ticks++, 10);
    try {
      const result = await indexSource(w.store, { root: "t", dir: docs }, { cwd: w.d });
      expect(result.scanned).toBe(selected);
      expect(ticks).toBeGreaterThanOrEqual(1);
    } finally {
      clearInterval(timer);
    }
  });

  it("P4: one wide directory (~10k direct entries, the R10 residual) completes", async () => {
    const docs = join(w.d, "docs");
    makeWideDir(join(docs, "wide"), 10_000);
    const result = await indexSource(w.store, { root: "t", dir: docs }, { cwd: w.d });
    expect(result.scanned).toBe(0);
  });
});
