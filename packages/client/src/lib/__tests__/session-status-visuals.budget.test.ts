/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Folder status capsule #P1: counting 1000 sessions takes a median of < 5 ms (folder-status-capsule spec,
 * "within 5 ms"). The functional counting stays covered by the blocking `countStatusCapsule` cases in
 * `session-status-visuals.test.ts`.
 *
 * Moved from `session-status-visuals.test.ts`. See change: migrate-budget-assertions (B-client-06).
 */
import { describe, expect, it } from "vitest";
import { countStatusCapsule } from "../session/session-status-visuals.js";
import { makeSession } from "./helpers/make-session.js";

describe("countStatusCapsule budget", () => {
  it("counts 1000 sessions within the 5 ms budget (test-plan #P1)", () => {
    // Guard against an accidental quadratic pass (e.g. scanning the widget-bar
    // map per session), not a tuned perf target.
    const statuses = ["idle", "active", "streaming", "ended"] as const;
    const sessions = Array.from({ length: 1000 }, (_, i) =>
      makeSession({
        id: `s${i}`,
        status: statuses[i % statuses.length],
        ...(i % 2 === 0 ? { currentTool: "ask_user" } : {}),
      }),
    );
    const widgetBarMap = new Map<string, boolean>(
      sessions.filter((_, i) => i % 2 === 0).map((s, i) => [s.id, i % 3 === 0]),
    );
    const flags = {
      errorSessionIds: new Set(["s3", "s7"]),
      retrySessionIds: new Set(["s5"]),
      noticeSessionIds: new Set(["s9"]),
      widgetBar: (id: string) => widgetBarMap.get(id),
    };

    countStatusCapsule(sessions, flags); // warm up
    const timings: number[] = [];
    for (let run = 0; run < 5; run++) {
      const t0 = performance.now();
      countStatusCapsule(sessions, flags);
      timings.push(performance.now() - t0);
    }
    timings.sort((a, b) => a - b);
    expect(timings[2]).toBeLessThan(5);
  });
});
