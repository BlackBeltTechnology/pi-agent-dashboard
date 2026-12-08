/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * chat-virtual-rows selection #P3: the live selection read + retained-union stays under 0.2 ms per call over a
 * 2000-entry key map. The functional outcomes of `liveSelectionRowSpan` / `retainedSelectionRows` /
 * `mergeCopySpan` stay covered by the blocking E2-E8 cases in `chat-virtual-rows.test.ts`.
 *
 * Moved from `chat-virtual-rows.test.ts`. See change: migrate-budget-assertions (B-client-03).
 */
import { afterEach, describe, expect, it } from "vitest";
import { liveSelectionRowSpan, mergeCopySpan, retainedSelectionRows } from "../chat/chat-virtual-rows.js";
import { range, resetSelectionDom, selectBetween, setupSelectionDom, span } from "./helpers/selection-dom.js";

describe("liveSelectionRowSpan (D4) budget", () => {
  afterEach(resetSelectionDom);

  it("P3: live read + union stays under 0.2 ms per call over a 2000-entry key map", () => {
    const { container, rows } = setupSelectionDom();
    const big = new Map<string, number>(Array.from({ length: 2000 }, (_, i) => [`k${i}`, i]));
    selectBetween(rows[1], rows[8]);
    const base = range(0, 15);
    const t0 = performance.now();
    for (let i = 0; i < 1000; i++) {
      const live = liveSelectionRowSpan(container, big, 2000);
      mergeCopySpan(base, retainedSelectionRows(span(1, 8), live, 100, 2000), null, 2000);
    }
    expect((performance.now() - t0) / 1000).toBeLessThan(0.2);
  });
});
