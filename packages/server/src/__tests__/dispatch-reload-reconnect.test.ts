/**
 * A (re)connected session whose bridge has not reported its state yet is busy:
 * register writes `status: "active"` whatever the agent is doing, so a reload in
 * that gap used to kill a running turn. Drives the real liveness store.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  _resetForwardedReloads,
  type DispatchReloadContext,
  dispatchReload,
  RECONNECT_REPORT_GRACE_MS,
  reloadBusyReasons,
} from "../rpc-keeper/dispatch-reload.js";
import {
  _resetReloadLiveness,
  noteBridgeClosed,
  noteBridgeConnected,
  noteHeartbeat,
  noteLiveLifecycle,
} from "../rpc-keeper/reload-liveness.js";

const beat = (agentRunning: boolean) => ({ agentRunning, settling: false, backgroundWork: [], sampledAt: Date.now() });

function harness() {
  const state = { connected: true, status: "active" };
  const respawn = vi.fn(async () => "completed" as const);
  const feedback: string[] = [];
  const ctx: DispatchReloadContext = {
    headlessPidRegistry: { getPid: () => 42, listSessions: () => [] },
    getSession: () => ({ status: state.status }),
    isSessionConnected: () => state.connected,
    sendToSession: () => true,
    respawn,
    emitCommandFeedback: (_sid, _command, status) => feedback.push(status),
    serverStartedAt: Date.now() - 5_000,
  };
  return { ctx, state, respawn, feedback };
}

beforeEach(() => {
  vi.useFakeTimers();
  _resetForwardedReloads();
  _resetReloadLiveness();
});
afterEach(() => {
  _resetForwardedReloads();
  _resetReloadLiveness();
  vi.useRealTimers();
});

describe("reload of a reconnected session that has not reported yet", () => {
  it("server restart: defers, then reloads once after the idle report", async () => {
    const h = harness();
    noteBridgeConnected("S", Date.now());
    expect(await dispatchReload("S", h.ctx)).toBe("deferred");
    expect(h.respawn).not.toHaveBeenCalled();
    expect(h.feedback).toEqual(["deferred"]);

    noteHeartbeat("S", beat(false));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(h.respawn).toHaveBeenCalledTimes(1);
  });

  it("socket blip mid-run: defers", async () => {
    const h = harness();
    noteBridgeConnected("S", Date.now());
    noteHeartbeat("S", beat(true));
    noteBridgeClosed("S", Date.now(), true);
    noteBridgeConnected("S", Date.now());
    expect(await dispatchReload("S", h.ctx)).toBe("deferred");
    expect(h.respawn).not.toHaveBeenCalled();
  });

  it("a running report during history replay does not end the wait; the live agent_start does", () => {
    const h = harness();
    noteBridgeConnected("S", Date.now());
    // The server records this beat but does not turn it into `streaming` while replaying.
    noteHeartbeat("S", beat(true));
    expect(reloadBusyReasons("S", h.ctx)).toEqual(["awaiting-fresh-heartbeat"]);

    noteLiveLifecycle("S", "agent_start", Date.now());
    h.state.status = "streaming";
    expect(reloadBusyReasons("S", h.ctx)).toEqual(["streaming"]);
  });

  it("a second drop before the first report stays busy", () => {
    const h = harness();
    noteBridgeConnected("S", Date.now());
    noteBridgeClosed("S", Date.now(), true);
    h.state.connected = false;
    expect(reloadBusyReasons("S", h.ctx)).toEqual(["bridge-down-recent"]);
  });

  it("a bridge that never reports becomes reloadable after the cap", async () => {
    const h = harness();
    noteBridgeConnected("S", Date.now());
    await vi.advanceTimersByTimeAsync(RECONNECT_REPORT_GRACE_MS - 1);
    expect(reloadBusyReasons("S", h.ctx)).toEqual(["awaiting-fresh-heartbeat"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(reloadBusyReasons("S", h.ctx)).toEqual([]);
  });
});
