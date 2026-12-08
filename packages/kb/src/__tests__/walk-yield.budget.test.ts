/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Liveness of the indexer walk + gitignore pre-scan (bound-kb-search-freshness, test-plan #P3, #P4;
 * kb-indexing-pipeline spec: max event-loop delay <= 250 ms). The scanned counts and timer ticks stay
 * asserted in the blocking cases of `walk-yield.test.ts`.
 * See change: migrate-budget-assertions (M-kb-10, M-kb-11).
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { indexSource } from "../indexer.js";
import { withEventLoopLag } from "./helpers/event-loop-lag.js";
import { makeDeepTree, makeWideDir } from "./helpers/synthetic-tree.js";
import { MAX_LAG_MS, useWalkFixture } from "./helpers/walk-yield-fixture.js";

const w = useWalkFixture();

describe("walk + gitignore pre-scan yield to the event loop (P3, P4)", () => {
  it("P3: a pass over >= 2 x WALK_YIELD_EVERY directories lets a 10 ms timer fire and keeps lag bounded", async () => {
    const docs = join(w.d, "docs");
    makeDeepTree(docs, { groups: 40, perGroup: 60, ignoredEvery: 5 });
    const { maxDelayMs } = await withEventLoopLag(() => indexSource(w.store, { root: "t", dir: docs }, { cwd: w.d }));
    expect(maxDelayMs).toBeLessThanOrEqual(MAX_LAG_MS);
  });

  it("P4: one wide directory (~10k direct entries, the R10 residual) completes with bounded lag", async () => {
    const docs = join(w.d, "docs");
    makeWideDir(join(docs, "wide"), 10_000);
    const { maxDelayMs } = await withEventLoopLag(() => indexSource(w.store, { root: "t", dir: docs }, { cwd: w.d }));
    expect(maxDelayMs).toBeLessThanOrEqual(MAX_LAG_MS);
  });
});
