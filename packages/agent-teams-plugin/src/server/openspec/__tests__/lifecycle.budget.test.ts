/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Team lifecycle hygiene (task 9.34 #P6): heap growth after 200 launch / complete / lock cycles stays below 40 MiB
 * after GC. The active-handle delta and the idle-runtime zero-timer check stay covered by the blocking
 * `lifecycle.test.ts`.
 *
 * Split from `lifecycle.test.ts`. See change: migrate-budget-assertions (B-teams-24).
 */
import { describe, expect, it } from "vitest";
import type { Team } from "../../../shared/types.js";
import { bigEnv, gc, runAll, settle } from "./helpers/lifecycle-harness.js";

describe("200 launch / complete / lock cycles, then close (9.33 #D13, 9.34 #P6)", () => {
  it("heap and handles do not grow with the cycles (after GC); an idle runtime holds zero timers", async () => {
    const collect = gc();
    const e = await bigEnv();
    expect(e.clock.pendingCount).toBeGreaterThanOrEqual(0);
    await runAll(e); // warm-up round: compilation, caches
    collect();
    const handles = (process as unknown as { _getActiveHandles?: () => unknown[] })._getActiveHandles?.().length;
    const heap0 = process.memoryUsage().heapUsed;
    const e2 = await bigEnv();
    await runAll(e2);
    for (const x of [e, e2]) x.rt.ops.teamDelete(x.rt.store.get(x.gteam.id) as Team, { actor: "user", force: true });
    e.clock.advance(120_000);
    e2.clock.advance(120_000);
    await settle();
    e.rt.dispose();
    e2.rt.dispose();
    collect();
    const growth = process.memoryUsage().heapUsed - heap0;
    expect(growth).toBeLessThan(40 * 1024 * 1024); // a leak per cycle would be far above this; a runtime's own state is below
    if (handles !== undefined) expect((process as unknown as { _getActiveHandles: () => unknown[] })._getActiveHandles().length - handles).toBeLessThanOrEqual(2);
    expect(e2.clock.pendingCount).toBe(0);
  });
});
