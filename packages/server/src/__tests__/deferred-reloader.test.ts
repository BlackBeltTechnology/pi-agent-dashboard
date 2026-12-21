/**
 * The single per-session reload queue, driven through `dispatchReload`.
 * See change: fix-reload-during-run (D5; test-plan #E8–#E13, #P1, #X3).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  _resetForwardedReloads,
  type DispatchReloadContext,
  dispatchReload,
  pendingReloads,
  type RespawnResult,
} from "../rpc-keeper/dispatch-reload.js";
import type { ReloadLiveness } from "../rpc-keeper/reload-liveness.js";
import { createReloadQueue } from "../runtime-overlay/deferred-reloader.js";
import { createPackageDrainReload } from "../runtime-overlay/package-drain-reload.js";

interface State {
  connected: boolean;
  pid: number | undefined;
  session: { status: string; compacting?: boolean; closedReason?: string } | undefined;
  liveness?: ReloadLiveness;
}

function harness(init: Partial<State> = {}) {
  const feedback: Array<{ status: string; message?: string }> = [];
  const state: State = { connected: true, pid: 1, session: { status: "streaming" }, ...init };
  const respawn = vi.fn(async (): Promise<RespawnResult> => "completed");
  const ctx: DispatchReloadContext = {
    headlessPidRegistry: { getPid: () => state.pid, listSessions: () => [] },
    getSession: () => state.session,
    isSessionConnected: () => state.connected,
    sendToSession: vi.fn(() => state.connected),
    respawn,
    emitCommandFeedback: (_sid, _cmd, status, message) => feedback.push({ status, message }),
    getLiveness: () => state.liveness,
    serverStartedAt: 0,
    now: () => Date.now(),
  };
  const statuses = () => feedback.map((f) => f.status);
  return { ctx, state, feedback, respawn, statuses };
}

const T0 = 10_000_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  _resetForwardedReloads();
});
afterEach(() => {
  _resetForwardedReloads();
  vi.useRealTimers();
});

describe("reload queue (via dispatchReload)", () => {
  it("#E8 10-minute bound: still queued at 599 s; exactly one terminal error at 600 s, no reload", async () => {
    const h = harness();
    expect(await dispatchReload("S", h.ctx)).toBe("deferred");
    await vi.advanceTimersByTimeAsync(599_000);
    expect(pendingReloads()).toEqual(["S"]);
    expect(h.statuses()).toEqual(["deferred"]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(h.statuses()).toEqual(["deferred", "error"]);
    expect(pendingReloads()).toEqual([]);
    expect(h.respawn).not.toHaveBeenCalled();
    expect(h.ctx.sendToSession).not.toHaveBeenCalled();
  });

  it("#E9 a merge shares the first request's bound and emits nothing", async () => {
    const h = harness();
    const terminals: boolean[] = [];
    await dispatchReload("S", h.ctx, { onTerminal: (_s, ok) => terminals.push(ok) });
    await vi.advanceTimersByTimeAsync(540_000);
    expect(await dispatchReload("S", h.ctx, { onTerminal: (_s, ok) => terminals.push(ok) })).toBe("merged");
    expect(h.statuses()).toEqual(["deferred"]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(h.statuses()).toEqual(["deferred", "error"]);
    expect(terminals).toEqual([false, false]);
  });

  it("#E10 busy again before the re-check: stays queued, one deferred, no error, fires once after the next idle", async () => {
    const h = harness();
    await dispatchReload("S", h.ctx);
    h.state.session = { status: "idle" };
    await vi.advanceTimersByTimeAsync(500);
    h.state.session = { status: "streaming" }; // agent_start before the 2 s re-check
    await vi.advanceTimersByTimeAsync(1_500);
    expect(h.respawn).not.toHaveBeenCalled();
    expect(pendingReloads()).toEqual(["S"]);
    h.state.session = { status: "idle" };
    await vi.advanceTimersByTimeAsync(2_000);
    expect(h.respawn).toHaveBeenCalledTimes(1);
    expect(h.statuses()).toEqual(["deferred"]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(h.respawn).toHaveBeenCalledTimes(1);
  });

  it("#E11a session closed while deferred: exactly one terminal error, no reload", async () => {
    const h = harness();
    await dispatchReload("S", h.ctx);
    h.state.session = { status: "ended", closedReason: "manual" };
    await vi.advanceTimersByTimeAsync(2_000);
    expect(h.statuses()).toEqual(["deferred", "error"]);
    expect(h.respawn).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(h.statuses()).toHaveLength(2);
  });

  it("#E11b bridge disconnect with an `ended` stamp, PID alive: still queued, no terminal", async () => {
    const h = harness();
    await dispatchReload("S", h.ctx);
    h.state.connected = false;
    h.state.session = { status: "ended", closedReason: "unknown" };
    h.state.liveness = {
      capable: true, settling: false, backgroundWork: [], working: true,
      everConnected: true, closedAt: Date.now(), headless: true,
    };
    await vi.advanceTimersByTimeAsync(10_000);
    expect(pendingReloads()).toEqual(["S"]);
    expect(h.statuses()).toEqual(["deferred"]);
  });

  it("#E12 a swap absorbs a deferred reload: no second deferred, one respawn on the new runtime, one terminal", async () => {
    const h = harness();
    const terminals: boolean[] = [];
    await dispatchReload("S", h.ctx, { onTerminal: (_s, ok) => terminals.push(ok) });
    expect(await dispatchReload("S", h.ctx, { kind: "swap", onTerminal: (_s, ok) => terminals.push(ok) })).toBe("merged");
    h.state.session = { status: "idle" };
    await vi.advanceTimersByTimeAsync(2_000);
    expect(h.respawn).toHaveBeenCalledTimes(1);
    expect(h.respawn).toHaveBeenCalledWith("S", "swap");
    expect(h.statuses()).toEqual(["deferred"]);
    expect(terminals).toEqual([true, true]);
  });

  it("#E13 delivery-time race: respawn's last check says busy → re-queued, no error, no kill", async () => {
    const h = harness({ session: { status: "idle" } });
    h.respawn.mockResolvedValueOnce("busy");
    expect(await dispatchReload("S", h.ctx)).toBe("deferred");
    expect(h.feedback).toEqual([]);
    expect(pendingReloads()).toEqual(["S"]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(h.respawn).toHaveBeenCalledTimes(2);
    expect(h.feedback).toEqual([]);
  });

  it("#P1 idle at t → reload dispatched within t+2000 ms", async () => {
    const h = harness();
    await dispatchReload("S", h.ctx);
    await vi.advanceTimersByTimeAsync(3_300);
    const t = Date.now();
    h.state.session = { status: "idle" };
    let firedAt: number | undefined;
    h.respawn.mockImplementation(async () => {
      firedAt = Date.now();
      return "completed";
    });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(firedAt).toBeDefined();
    expect((firedAt as number) - t).toBeLessThanOrEqual(2_000);
  });

  it.each([
    ["headless (respawn)", 1],
    ["terminal-hosted (forward)", undefined],
  ])("#E30 package drain waits for a flow — %s: settled but flow 1 → 1 deferred, 0 error; flow completes + heartbeat → /reload once within 2 s", async (_label, pid) => {
    const h = harness({
      pid,
      session: { status: "idle" },
      liveness: {
        capable: true,
        settling: false,
        backgroundWork: [{ kind: "flow", count: 1 }],
        working: true,
        everConnected: true,
        sampledAt: Date.now(),
        lastSettleTs: Date.now() - 1_000,
      },
    });
    const settled: Array<[string, string]> = [];
    const drain = createPackageDrainReload({
      targets: () => ["S1"],
      dispatch: (sid, opts) => dispatchReload(sid, h.ctx, opts),
      onSettled: (sid, outcome) => settled.push([sid, outcome]),
    });
    expect(await drain(new Set())).toEqual({ reloaded: 0, deferred: 1, failed: 0 });
    expect(h.statuses()).toEqual(["deferred"]);
    expect(h.feedback[0].message).toMatch(/flow/);
    // Still running its flow: nothing fires however long the re-checks run.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(h.respawn).not.toHaveBeenCalled();
    expect(h.ctx.sendToSession).not.toHaveBeenCalled();
    // The flow completes; the heartbeat with no background work lands at t.
    const t = Date.now();
    h.state.liveness = { ...h.state.liveness!, backgroundWork: [], working: false, sampledAt: t };
    await vi.advanceTimersByTimeAsync(2_000);
    if (pid !== undefined) {
      expect(h.respawn).toHaveBeenCalledTimes(1);
      expect(h.ctx.sendToSession).not.toHaveBeenCalled();
      expect(settled).toEqual([["S1", "reloaded"]]);
      expect(pendingReloads()).toEqual([]);
    } else {
      expect(h.respawn).not.toHaveBeenCalled();
      expect(h.ctx.sendToSession).toHaveBeenCalledTimes(1);
      expect(h.ctx.sendToSession).toHaveBeenCalledWith("S1", "/reload");
    }
    expect(h.statuses()).toEqual(["deferred"]); // 1 deferred, 0 error
  });

  it("#X3 spawn failure from the queue: exactly one terminal error, entry removed, no retry", async () => {
    const h = harness();
    const terminals: boolean[] = [];
    await dispatchReload("S", h.ctx, { onTerminal: (_s, ok) => terminals.push(ok) });
    h.respawn.mockImplementation(async () => {
      h.ctx.emitCommandFeedback("S", "/reload", "error", "spawn failed");
      return "error";
    });
    h.state.session = { status: "idle" };
    await vi.advanceTimersByTimeAsync(2_000);
    expect(h.statuses()).toEqual(["deferred", "error"]);
    expect(pendingReloads()).toEqual([]);
    expect(terminals).toEqual([false]);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(h.respawn).toHaveBeenCalledTimes(1);
  });
});

describe("createReloadQueue", () => {
  it("a throwing fire counts as error and is not retried", async () => {
    const fire = vi.fn(async () => {
      throw new Error("boom");
    });
    const drops: string[] = [];
    const q = createReloadQueue<null>({
      busyReasons: () => [],
      isEnded: () => false,
      fire,
      onDeferred: () => {},
      onDrop: (_s, r) => drops.push(r),
    });
    const terminals: boolean[] = [];
    q.enqueue("S", { ctx: null, onTerminal: (ok) => terminals.push(ok) });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fire).toHaveBeenCalledTimes(1);
    expect(terminals).toEqual([false]);
    expect(q.has("S")).toBe(false);
    vi.spyOn(console, "warn").mockRestore();
  });
});
