/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Bridge compaction announcement #P2: the `turn_start` peek + flush on a 2,000-entry session with no new entry
 * costs p95 < 0.5 ms over 1,000 events. The peek scans only from the usage cursor (a reverse scan that stops at
 * `lastEntryId`), never the whole log. The no-new-entry outcome stays covered by the blocking
 * `compaction-announce.test.ts` cases. Named `.budget.` (not `.perf.`) per the repo's timing-test lane.
 *
 * See change: context-manager-blackhole-fork (design B10).
 */
import { describe, expect, it } from "vitest";
import { flushCompactionsAndSend, UsageDrain } from "../usage-drain.js";
import { makeSm, usageEntry } from "./helpers/usage-drain-fixtures.js";

describe("#P2 turn_start peek + flush budget", () => {
  it("2,000 entries, no new entry: p95 < 0.5 ms over 1,000 turn_start events", () => {
    const entries: any[] = [];
    for (let i = 0; i < 2_000; i++) {
      entries.push(
        i % 400 === 0
          ? { type: "compaction", id: `e${i}`, timestamp: "2026-05-01T10:00:00.000Z", summary: "s", firstKeptEntryId: "e1", tokensBefore: 1 }
          : i % 50 === 0
            ? usageEntry(`e${i}`)
            : { type: "message", id: `e${i}`, message: { role: "user", content: "x" } },
      );
    }
    const sm = makeSm("A", entries);
    const d = new UsageDrain();
    d.baseline(sm);
    const sent: unknown[] = [];
    const samples: number[] = [];
    for (let i = 0; i < 1_000; i++) {
      const t0 = performance.now();
      flushCompactionsAndSend(d, sm, "A", "turn_start", (m) => sent.push(m));
      samples.push(performance.now() - t0);
    }
    expect(sent).toHaveLength(0);
    samples.sort((a, b) => a - b);
    const p95 = samples[Math.floor(samples.length * 0.95)];
    expect(p95).toBeLessThan(0.5);
  });
});
