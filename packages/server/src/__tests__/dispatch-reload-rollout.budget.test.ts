/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * #P1 — reload fan-out: 20 sessions reloaded exactly once each inside 5 s. Timed copy of the case in
 * `dispatch-reload-rollout.test.ts`, which keeps the exactly-once outcome without the bound.
 * See change: migrate-budget-assertions.
 */
import { describe, expect, it, vi } from "vitest";
import {
  type DispatchReloadContext,
  dispatchReload,
  reloadTargetSessionIds,
} from "../rpc-keeper/dispatch-reload.js";

describe("reload fan-out at scale (#P1)", () => {
  it("reloads all 20 sessions exactly once each, well inside the 5 s budget", async () => {
    const N = 20;
    const ids = Array.from({ length: N }, (_, i) => `S${i}`);
    const respawned: string[] = [];
    const sendToSession = vi.fn(() => true);
    const ctx: DispatchReloadContext = {
      headlessPidRegistry: {
        getPid: () => 1,
        listSessions: () => ids.map((sessionId) => ({ sessionId, cwd: "/p", pid: 1, hasKeeper: false })),
      },
      getSession: () => ({ status: "idle" }),
      isSessionConnected: () => true,
      sendToSession,
      respawn: async (sid) => {
        respawned.push(sid);
        return "completed" as const;
      },
      serverStartedAt: 0,
      emitCommandFeedback: () => {},
    };

    const targets = reloadTargetSessionIds([], ctx.headlessPidRegistry);
    expect(targets).toHaveLength(N);

    const startedAt = Date.now();
    await Promise.all(targets.map((sid) => dispatchReload(sid, ctx)));
    const elapsed = Date.now() - startedAt;

    // Exactly once each — no session double-respawned by the fan-out.
    expect([...respawned].sort()).toEqual([...ids].sort());
    expect(sendToSession).not.toHaveBeenCalled();
    expect(elapsed).toBeLessThan(5000);
  });
});
