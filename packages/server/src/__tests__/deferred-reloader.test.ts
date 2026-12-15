/**
 * createDeferredReloader + package drain fan-out (busy-first, retry, bound,
 * replacement, parallelism, feedback singularity).
 * See change: rework-addons-browse-tab (tasks 1.1, 3.3, 3.7-3.11; test-plan #P2, #X1, #X3, #X4, #X5).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { _resetForwardedReloads, type DispatchReloadContext, dispatchReload } from "../rpc-keeper/dispatch-reload.js";
import { createDeferredReloader } from "../runtime-overlay/deferred-reloader.js";
import { createPackageDrainReload } from "../runtime-overlay/package-drain-reload.js";

beforeEach(() => {
  vi.useFakeTimers();
  _resetForwardedReloads();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  _resetForwardedReloads();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("createDeferredReloader", () => {
  const make = (o: Partial<Parameters<typeof createDeferredReloader>[0]> = {}) => {
    const busy = new Set<string>();
    const reload = vi.fn<(sid: string) => Promise<unknown>>(async () => "respawn");
    const onSettled = vi.fn();
    const onGiveUp = vi.fn();
    const r = createDeferredReloader({
      reload,
      isBusy: (sid) => busy.has(sid),
      retryMs: 1_000,
      maxWaitMs: 10_000,
      onSettled,
      onGiveUp,
      ...o,
    });
    return { r, busy, reload, onSettled, onGiveUp };
  };

  it("checks busy BEFORE dispatching: no dispatch while busy, one when idle", async () => {
    const h = make();
    h.busy.add("S");
    h.r.schedule("S");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(h.reload).not.toHaveBeenCalled();
    h.busy.delete("S");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(h.reload).toHaveBeenCalledTimes(1);
    expect(h.onSettled).toHaveBeenCalledExactlyOnceWith("S", "reloaded");
  });

  it("retries refused/error outcomes and throws", async () => {
    const h = make();
    h.reload.mockResolvedValueOnce("refused").mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce("error");
    h.r.schedule("S");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(h.reload).toHaveBeenCalledTimes(4);
    expect(h.onSettled).toHaveBeenCalledExactlyOnceWith("S", "reloaded");
  });

  it("maxWaitMs bounds the wait: settled failed once, give-up timeout once", async () => {
    const h = make();
    h.busy.add("S");
    h.r.schedule("S");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(h.reload).not.toHaveBeenCalled();
    expect(h.onSettled).toHaveBeenCalledExactlyOnceWith("S", "failed");
    expect(h.onGiveUp).toHaveBeenCalledExactlyOnceWith("S", "timeout");
  });

  it("a new schedule replaces the pending attempt (one dispatch)", async () => {
    const h = make();
    h.busy.add("S");
    h.r.schedule("S");
    await vi.advanceTimersByTimeAsync(3_000);
    h.r.schedule("S");
    h.busy.delete("S");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(h.reload).toHaveBeenCalledTimes(1);
    expect(h.onSettled).toHaveBeenCalledTimes(1);
  });

  it("a session that is gone settles failed with no dispatch", async () => {
    const gone = new Set<string>();
    const h = make({ isGone: (sid) => gone.has(sid) });
    h.busy.add("S");
    h.r.schedule("S");
    await vi.advanceTimersByTimeAsync(2_000);
    gone.add("S");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(h.reload).not.toHaveBeenCalled();
    expect(h.onSettled).toHaveBeenCalledExactlyOnceWith("S", "failed");
    expect(h.onGiveUp).toHaveBeenCalledExactlyOnceWith("S", "ended");
  });
});

// ── Drain fan-out over a fake dispatcher ─────────────────────────────

interface FakeSession {
  status: string;
  compacting?: boolean;
  connected: boolean;
  pid?: number;
  respawnMs?: number;
}

function drainHarness(sessions: Record<string, FakeSession>) {
  const feedback: Array<{ sessionId: string; command: string; status: string }> = [];
  const settled: Array<{ sessionId: string; outcome: string }> = [];
  const respawned: string[] = [];
  const ctx: DispatchReloadContext = {
    headlessPidRegistry: {
      getPid: (sid) => sessions[sid]?.pid,
      listSessions: () => [],
    },
    getSession: (sid) => sessions[sid] && { status: sessions[sid].status, compacting: sessions[sid].compacting },
    isSessionConnected: (sid) => sessions[sid]?.connected ?? false,
    sendToSession: () => true,
    respawn: async (sid) => {
      respawned.push(sid);
      const ms = sessions[sid]?.respawnMs ?? 10;
      await new Promise((r) => setTimeout(r, ms));
    },
    emitCommandFeedback: (sessionId, command, status) => feedback.push({ sessionId, command, status }),
  };
  const drain = createPackageDrainReload({
    targets: () => Object.keys(sessions),
    getSession: ctx.getSession,
    isSessionConnected: ctx.isSessionConnected,
    dispatch: (sid, opts) => dispatchReload(sid, ctx, opts),
    emitCommandFeedback: ctx.emitCommandFeedback,
    onSettled: (sessionId, outcome) => settled.push({ sessionId, outcome }),
    retryMs: 1_000,
    maxWaitMs: 10 * 60_000,
  });
  return { drain, sessions, feedback, settled, respawned, ctx };
}

describe("package drain reload", () => {
  it("#P2 slow respawn does not delay the other sessions (parallel)", async () => {
    const sessions: Record<string, FakeSession> = {};
    for (let i = 0; i < 10; i++) sessions[`S${i}`] = { status: "idle", connected: true, pid: i + 1, respawnMs: i === 0 ? 5_000 : 10 };
    const h = drainHarness(sessions);
    const done: string[] = [];
    const orig = h.ctx.respawn;
    h.ctx.respawn = async (sid, o) => {
      await orig(sid, o);
      done.push(sid);
    };
    const p = h.drain(new Set());
    await vi.advanceTimersByTimeAsync(100);
    expect(done).toHaveLength(9);
    expect(done).not.toContain("S0");
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(p).resolves.toMatchObject({ reloaded: 10, deferred: 0, failed: 0 });
  });

  it("skips the given ids", async () => {
    const h = drainHarness({ A: { status: "idle", connected: true, pid: 1 }, B: { status: "idle", connected: true, pid: 2 } });
    const p = h.drain(new Set(["A"]));
    await vi.advanceTimersByTimeAsync(50);
    await p;
    expect(h.respawned).toEqual(["B"]);
  });

  it("#X1 busy session: no dispatch and no feedback before idle; one dispatch soon after; no refusal feedback", async () => {
    const h = drainHarness({ S: { status: "streaming", connected: true, pid: 1 } });
    const summary = await h.drain(new Set());
    expect(summary).toEqual({ reloaded: 0, deferred: 1, failed: 0 });
    await vi.advanceTimersByTimeAsync(7_000);
    expect(h.respawned).toEqual([]);
    expect(h.feedback).toEqual([]);
    h.sessions.S.status = "idle";
    await vi.advanceTimersByTimeAsync(2_000);
    expect(h.respawned).toEqual(["S"]);
    expect(h.feedback).toEqual([]); // landed reload's own `completed` is emitted by the respawn helper, not the drain
    expect(h.settled).toEqual([{ sessionId: "S", outcome: "reloaded" }]);
  });

  it("#X3 never idle: one settled failed, exactly one terminal /reload error, timeout log line", async () => {
    const h = drainHarness({ S: { status: "streaming", connected: true, pid: 1 } });
    await h.drain(new Set());
    await vi.advanceTimersByTimeAsync(10 * 60_000 + 2_000);
    expect(h.settled).toEqual([{ sessionId: "S", outcome: "failed" }]);
    expect(h.feedback.filter((f) => f.command === "/reload" && f.status === "error")).toHaveLength(1);
    expect(h.respawned).toEqual([]);
    expect(vi.mocked(console.warn).mock.calls.map((c) => String(c[0]))).toContain("[package-queue] reload deferred timed out session=S");
  });

  it("#X4 session ends while deferred: no further dispatch, settled failed once", async () => {
    const h = drainHarness({ S: { status: "streaming", connected: true, pid: 1 } });
    await h.drain(new Set());
    await vi.advanceTimersByTimeAsync(3_000);
    delete h.sessions.S;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(h.respawned).toEqual([]);
    expect(h.settled).toEqual([{ sessionId: "S", outcome: "failed" }]);
  });

  it("#X5 dead-bridge streaming session is dispatched immediately (respawn), not deferred", async () => {
    const h = drainHarness({ S: { status: "streaming", connected: false, pid: 1 } });
    const p = h.drain(new Set());
    await vi.advanceTimersByTimeAsync(50);
    await expect(p).resolves.toEqual({ reloaded: 1, deferred: 0, failed: 0 });
    expect(h.respawned).toEqual(["S"]);
  });

  it("an ended session (not found) counts failed, no retry", async () => {
    const h = drainHarness({ S: { status: "idle", connected: true, pid: 1 } });
    const orig = h.ctx.getSession;
    h.ctx.getSession = () => undefined;
    const drain = createPackageDrainReload({
      targets: () => ["S"],
      getSession: () => (undefined as any),
      isSessionConnected: () => false,
      dispatch: (sid, opts) => dispatchReload(sid, h.ctx, opts),
      emitCommandFeedback: h.ctx.emitCommandFeedback,
      onSettled: () => {},
    });
    void orig;
    await expect(drain(new Set())).resolves.toEqual({ reloaded: 0, deferred: 0, failed: 1 });
  });

  it("armed forward: defers without dispatch or feedback; forwarded deadline failure → settled failed", async () => {
    const sendToSession = vi.fn(() => true);
    const sessions: Record<string, FakeSession> = { S: { status: "idle", connected: true } };
    const h = drainHarness(sessions);
    h.ctx.sendToSession = sendToSession;
    const summary1 = await h.drain(new Set());
    expect(summary1.reloaded).toBe(1); // forwarded counts as reloaded
    const summary2 = await h.drain(new Set()); // armed now → deferred, no second forward
    expect(summary2.deferred).toBe(1);
    expect(sendToSession).toHaveBeenCalledTimes(1);
    expect(h.feedback).toEqual([]);
    await vi.advanceTimersByTimeAsync(76_000);
    expect(h.settled.some((s) => s.sessionId === "S" && s.outcome === "failed")).toBe(true);
  });
});
