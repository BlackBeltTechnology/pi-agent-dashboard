/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs, collected by the nightly `budget` job; no env
 * gate of its own). P3 of `compactEventsForReplay`: p95 under 50 ms on a 20k-event window. The "single output
 * array" outcome is asserted by the blocking `replay-compaction.test.ts` ("returns a NEW array ...").
 *
 * Split from `replay-compaction.test.ts`. See change: compact-warm-replay-stream, migrate-budget-assertions.
 */

import { describe, expect, it } from "vitest";
import { compactEventsForReplay } from "../session/replay-compaction.js";
import { largeSyntheticWindow } from "./fixtures/replay-streams.js";

describe("compactEventsForReplay — budget", () => {
  it("P3: p95 under 50 ms on a 20k-event window, single output array", () => {
    const w = largeSyntheticWindow(140, 150);
    const samples: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t = performance.now();
      compactEventsForReplay(w);
      samples.push(performance.now() - t);
    }
    samples.sort((a, b) => a - b);
    expect(samples[Math.floor(samples.length * 0.95) - 1]).toBeLessThan(50);
  });
});
