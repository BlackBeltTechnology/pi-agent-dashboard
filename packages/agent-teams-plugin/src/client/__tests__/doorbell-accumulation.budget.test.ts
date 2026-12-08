/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Doorbell accumulation (test-plan S77): at the 1 s coalesce ceiling a continuously busy 2 h run is ≤ 7 200
 * frames; the 7 200th append ≤ 5 ms and the total copy time ≤ 2 s. That the frames accumulate in the session
 * events store is covered by the blocking `teams-feeder.test.tsx` and `dashboard-plugin-runtime`'s
 * `use-session-events.test.tsx`.
 *
 * Split from `doorbell-accumulation.test.ts`. See change: migrate-budget-assertions (B-teams-01, B-teams-02).
 */
import { getSessionEvents } from "@blackbelt-technology/dashboard-plugin-runtime";
import { publishSessionEvent } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { __resetSessionEventsStoreForTests } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const FRAMES = 2 * 60 * 60; // 2 h at one frame per second
const frame = (rev: number) => ({ seq: rev, timestamp: new Date(rev * 1000).toISOString(), eventType: "agent-teams:changed", data: { teamId: "t1", epoch: "E", rev } });

beforeEach(() => __resetSessionEventsStoreForTests());
afterEach(() => __resetSessionEventsStoreForTests());

describe("doorbell accumulation (S77)", () => {
  it("7 200 frames: the last append ≤ 5 ms, total copy time ≤ 2 s", () => {
    let last = 0;
    const started = performance.now();
    for (let i = 1; i <= FRAMES; i++) {
      const t0 = performance.now();
      publishSessionEvent("LEAD", frame(i) as never);
      if (i === FRAMES) last = performance.now() - t0;
    }
    const total = performance.now() - started;
    expect(getSessionEvents("LEAD")).toHaveLength(FRAMES);
    console.info(`[doorbell] frames=${FRAMES} last-append=${last.toFixed(3)}ms total=${total.toFixed(1)}ms`);
    expect(last).toBeLessThanOrEqual(5);
    expect(total).toBeLessThanOrEqual(2000);
  });
});
