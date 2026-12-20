/**
 * The one busy truth (`busyReasons`) and `dispatchReload`'s deferral ladder.
 * See change: fix-reload-during-run (D1/D2/D4/D5; test-plan #E1–#E7, #E15).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  _resetForwardedReloads,
  type BusyEnv,
  busyReasons,
  DISCONNECTED_GRACE_MS,
  type DispatchReloadContext,
  dispatchReload,
  routeReloadFeedback,
} from "../rpc-keeper/dispatch-reload.js";
import type { ReloadLiveness } from "../rpc-keeper/reload-liveness.js";

const live = (over: Partial<ReloadLiveness> = {}): ReloadLiveness => ({
  capable: true,
  settling: false,
  backgroundWork: [],
  working: false,
  everConnected: true,
  ...over,
});

const NOW = 1_000_000;
const env = (over: Partial<BusyEnv> = {}): BusyEnv => ({
  connected: true,
  hasLivePid: true,
  serverStartedAt: NOW - 10 * 60_000,
  reloadArmed: false,
  now: NOW,
  ...over,
});

interface Harness {
  ctx: DispatchReloadContext;
  feedback: Array<{ command: string; status: string; message?: string }>;
  liveness: Map<string, ReloadLiveness>;
  state: { connected: boolean; pid: number | undefined; session: { status: string; compacting?: boolean } };
}

function harness(over: Partial<Harness["state"]> = {}): Harness {
  const feedback: Harness["feedback"] = [];
  const liveness = new Map<string, ReloadLiveness>();
  const state: Harness["state"] = { connected: true, pid: 1234, session: { status: "idle" }, ...over };
  const ctx: DispatchReloadContext = {
    headlessPidRegistry: { getPid: () => state.pid, listSessions: () => [] },
    getSession: () => state.session,
    isSessionConnected: () => state.connected,
    sendToSession: vi.fn(() => state.connected),
    respawn: vi.fn(async () => "completed" as const),
    emitCommandFeedback: (_sid, command, status, message) => feedback.push({ command, status, message }),
    getLiveness: (sid) => liveness.get(sid),
    serverStartedAt: 0,
    now: () => Date.now(),
  };
  return { ctx, feedback, liveness, state };
}

beforeEach(() => {
  vi.useFakeTimers();
  _resetForwardedReloads();
});
afterEach(() => {
  _resetForwardedReloads();
  vi.useRealTimers();
});

describe("busyReasons decision table (test-plan #E1)", () => {
  const idle = { status: "idle" };
  it.each([
    ["(a) streaming", { status: "streaming" }, live(), ["streaming"]],
    ["(b) compacting", { status: "idle", compacting: true }, live(), ["compacting"]],
    ["(c) settling, field-sending bridge", idle, live({ settling: true }), ["settling"]],
    ["(d) settling, old bridge", idle, live({ capable: false, settling: true }), []],
    ["(e) backgroundWork flow 1", idle, live({ backgroundWork: [{ kind: "flow", count: 1 }] }), ["background:flow"]],
    ["(f) settle 1000 > sampledAt 900, capable", idle, live({ lastSettleTs: 1000, sampledAt: 900 }), ["awaiting-fresh-heartbeat"]],
    ["(g) same, old bridge", idle, live({ capable: false, lastSettleTs: 1000, sampledAt: 900 }), []],
    ["(h) clear", idle, live({ lastSettleTs: 900, sampledAt: 1000 }), []],
  ])("%s", (_name, session, l, expected) => {
    expect(busyReasons(session, l, env())).toEqual(expected);
  });
});

describe("disconnected window (test-plan #E2–#E4)", () => {
  it("#E2 live headless PID, last state working: 119 s busy, 120 s / 121 s not", () => {
    const at = (s: number) =>
      busyReasons({ status: "streaming" }, live({ working: true, headless: true, closedAt: NOW - s * 1000 }), env({ connected: false }));
    expect(at(119)).toEqual(["bridge-down-recent"]);
    expect(at(120)).toEqual([]);
    expect(at(121)).toEqual([]);
    expect(DISCONNECTED_GRACE_MS).toBe(120_000);
  });

  it("#E3 live agent_start 5 s before the close, last heartbeat agentRunning:false → busy 10 s after close", async () => {
    const { noteHeartbeat, noteLiveLifecycle, noteBridgeClosed, getReloadLiveness, _resetReloadLiveness } = await import(
      "../rpc-keeper/reload-liveness.js"
    );
    _resetReloadLiveness();
    noteBridgeClosed("S", 0, true); // seen earlier
    noteHeartbeat("S", { agentRunning: false, settling: false, backgroundWork: [], sampledAt: 1 });
    noteLiveLifecycle("S", "agent_start", NOW - 15_000);
    noteBridgeClosed("S", NOW - 10_000, true);
    expect(busyReasons({ status: "streaming" }, getReloadLiveness("S"), env({ connected: false }))).toEqual(["bridge-down-recent"]);
    _resetReloadLiveness();
  });

  it("#E4 no connection since server start: 119 s busy, 121 s not", () => {
    const at = (s: number) =>
      busyReasons({ status: "idle" }, undefined, env({ connected: false, serverStartedAt: NOW - s * 1000 }));
    expect(at(119)).toEqual(["bridge-down-recent"]);
    expect(at(121)).toEqual([]);
  });
});

describe("dead and gone bridges (test-plan #E5, #E6)", () => {
  it("#E5 stale flags of a bridge dead 121 s: not busy, respawn path taken", async () => {
    const stale = live({
      settling: true,
      working: true,
      headless: true,
      backgroundWork: [{ kind: "flow", count: 1 }],
      closedAt: NOW - 121_000,
    });
    expect(busyReasons({ status: "idle", compacting: true }, stale, env({ connected: false }))).toEqual([]);

    vi.setSystemTime(NOW);
    const h = harness({ connected: false, session: { status: "idle", compacting: true } });
    h.liveness.set("S", stale);
    expect(await dispatchReload("S", h.ctx)).toBe("respawn");
    expect(h.ctx.respawn).toHaveBeenCalledWith("S", "reload");
  });

  it("#E6 headless session whose PID is gone: not busy, immediate no-path error", async () => {
    const gone = live({ working: true, headless: true, closedAt: NOW - 10_000 });
    expect(busyReasons({ status: "streaming" }, gone, env({ connected: false, hasLivePid: false }))).toEqual([]);

    vi.setSystemTime(NOW);
    const h = harness({ connected: false, pid: undefined, session: { status: "streaming" } });
    h.liveness.set("S", gone);
    expect(await dispatchReload("S", h.ctx)).toBe("error");
    expect(h.feedback).toEqual([expect.objectContaining({ command: "/reload", status: "error" })]);
    expect(h.ctx.respawn).not.toHaveBeenCalled();
  });
});

describe("dispatchReload deferral (test-plan #E7, #E15)", () => {
  it("#E7 terminal-hosted blip during a flow: one deferred, no error, forwarded once after reconnect", async () => {
    vi.setSystemTime(NOW);
    const h = harness({ connected: false, pid: undefined });
    const l = live({ working: true, backgroundWork: [{ kind: "flow", count: 1, label: "batch:apply" }], closedAt: NOW - 20_000 });
    h.liveness.set("S", l);
    expect(await dispatchReload("S", h.ctx, { trigger: "composer" })).toBe("deferred");
    expect(h.feedback).toEqual([expect.objectContaining({ status: "deferred" })]);

    await vi.advanceTimersByTimeAsync(4_000);
    expect(h.ctx.sendToSession).not.toHaveBeenCalled();

    // Reconnect; heartbeat reports no background work.
    h.state.connected = true;
    l.closedAt = undefined;
    l.backgroundWork = [];
    l.working = false;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(h.ctx.sendToSession).toHaveBeenCalledTimes(1);
    expect(h.ctx.sendToSession).toHaveBeenCalledWith("S", "/reload");
    expect(h.feedback.filter((f) => f.status === "error")).toEqual([]);
    expect(h.feedback.filter((f) => f.status === "deferred")).toHaveLength(1);
  });

  it("#E15 a second request joins an in-flight forwarded reload: one forward, no error, one terminal", async () => {
    const h = harness({ pid: undefined });
    const terminals: boolean[] = [];
    expect(await dispatchReload("S", h.ctx, { onTerminal: (_s, ok) => terminals.push(ok) })).toBe("forwarded");
    expect(await dispatchReload("S", h.ctx, { onTerminal: (_s, ok) => terminals.push(ok) })).toBe("merged");
    expect(h.ctx.sendToSession).toHaveBeenCalledTimes(1);
    routeReloadFeedback("S", { eventType: "command_feedback", data: { command: "/reload", status: "completed" } }, {
      inReplaySkipWindow: false,
      persistAndBroadcast: () => {},
    });
    expect(terminals).toEqual([true, true]);
    expect(h.feedback.filter((f) => f.status === "error")).toEqual([]);
  });

  it("#E14 pi busy refusal of a forwarded reload: re-queued, no terminal error, one completed later", async () => {
    const h = harness({ pid: undefined });
    const terminals: boolean[] = [];
    expect(await dispatchReload("S", h.ctx, { onTerminal: (_s, ok) => terminals.push(ok) })).toBe("forwarded");
    const persisted: unknown[] = [];
    const route = (data: Record<string, unknown>) =>
      routeReloadFeedback("S", { eventType: "command_feedback", data }, {
        inReplaySkipWindow: false,
        persistAndBroadcast: () => persisted.push(data),
      });
    // The bridge reports pi refused as streaming: dropped (never shown), re-queued.
    h.state.session = { status: "streaming" };
    expect(route({ command: "/reload", status: "error", message: "busy", busy: true })).toBe("handled");
    expect(terminals).toEqual([]);
    expect(h.feedback.filter((f) => f.status === "error")).toEqual([]);
    // Idle again → the queue forwards once more; the bridge then completes.
    h.state.session = { status: "idle" };
    await vi.advanceTimersByTimeAsync(2_000);
    expect(h.ctx.sendToSession).toHaveBeenCalledTimes(2);
    expect(route({ command: "/reload", status: "completed" })).toBe("continue");
    expect(terminals).toEqual([true]);
    expect(h.feedback.filter((f) => f.status === "error" || f.status === "deferred")).toEqual([]);
  });

  it("#3.7 logs one line per outcome naming trigger, session, outcome and reasons", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const h = harness({ session: { status: "streaming" } });
    await dispatchReload("S", h.ctx, { trigger: "composer" });
    expect(log).toHaveBeenCalledWith("[reload] trigger=composer session=S outcome=deferred reasons=streaming");
    log.mockRestore();
  });
});
