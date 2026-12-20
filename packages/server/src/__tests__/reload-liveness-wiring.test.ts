import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { _resetReloadLiveness, getReloadLiveness } from "../rpc-keeper/reload-liveness.js";
import { createServer, type DashboardServer } from "../server.js";

/**
 * Wiring of the reload liveness map: live-only lifecycle capture and the
 * heartbeat intake keep rule. Exemplars: `heartbeat-liveness-reconcile.test.ts`,
 * `embed-lifecycle/__tests__/lifecycle-event-capture.test.ts`.
 * See change: fix-reload-during-run (test-plan #E22, #E23).
 */

async function connectSession(piPort: number, sessionId: string, opts: { replayComplete?: boolean } = {}): Promise<WebSocket> {
  const ws = new WebSocket(`ws://127.0.0.1:${piPort}`);
  await new Promise<void>((resolve) => {
    ws.on("open", () => {
      ws.send(JSON.stringify({ type: "session_register", sessionId, cwd: "/tmp", source: "cli" }));
      if (opts.replayComplete !== false) ws.send(JSON.stringify({ type: "replay_complete", sessionId }));
      setTimeout(resolve, 60);
    });
  });
  return ws;
}

function sendEvent(ws: WebSocket, sessionId: string, eventType: string, extra: Record<string, unknown> = {}, ts = Date.now()): void {
  ws.send(JSON.stringify({ type: "event_forward", sessionId, event: { eventType, timestamp: ts, data: {} }, ...extra }));
}

function sendBeat(ws: WebSocket, sessionId: string, fields: Record<string, unknown>): void {
  ws.send(JSON.stringify({ type: "session_heartbeat", sessionId, ...fields }));
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("reload liveness — server wiring", () => {
  let server: DashboardServer;
  let piPort: number;

  beforeEach(async () => {
    _resetReloadLiveness();
    server = await createServer({
      port: 0,
      piPort: 0,
      host: "127.0.0.1",
      dev: true,
      autoShutdown: false,
      shutdownIdleSeconds: 999,
      tunnel: false,
    });
    await server.start();
    piPort = server.piPort()!;
  });

  afterEach(async () => {
    await server.stop();
    _resetReloadLiveness();
  });

  it("#E22 (a) a live agent_end sets settling", async () => {
    const ws = await connectSession(piPort, "L1");
    sendEvent(ws, "L1", "agent_start");
    sendEvent(ws, "L1", "agent_end");
    await wait(100);
    expect(getReloadLiveness("L1")?.settling).toBe(true);
    ws.close();
  });

  it("#E22 (b) replayed agent_end / agent_settled change neither settling nor the last settle", async () => {
    const ws = await connectSession(piPort, "L2");
    sendEvent(ws, "L2", "agent_end");
    await wait(80);
    expect(getReloadLiveness("L2")?.settling).toBe(true);
    const before = getReloadLiveness("L2")?.lastSettleTs;
    sendEvent(ws, "L2", "agent_settled", { replay: true }, 123);
    sendEvent(ws, "L2", "agent_end", { replay: true }, 124);
    await wait(100);
    expect(getReloadLiveness("L2")?.settling).toBe(true);
    expect(getReloadLiveness("L2")?.lastSettleTs).toBe(before);
    ws.close();
  });

  it("#E22 (c) a re-register while settling keeps settling true", async () => {
    const ws = await connectSession(piPort, "L3");
    sendEvent(ws, "L3", "agent_end");
    await wait(80);
    ws.send(JSON.stringify({ type: "session_register", sessionId: "L3", cwd: "/tmp", source: "cli" }));
    await wait(100);
    expect(getReloadLiveness("L3")?.settling).toBe(true);
    ws.close();
  });

  it("#E23 heartbeat keep rule: absent field keeps, [] clears, recorded inside a replay window", async () => {
    const ws = await connectSession(piPort, "L4");
    sendBeat(ws, "L4", { agentRunning: false, settling: false, backgroundWork: [{ kind: "flow", count: 1 }], sampledAt: 1 });
    await wait(80);
    expect(getReloadLiveness("L4")?.backgroundWork).toEqual([{ kind: "flow", count: 1 }]);
    // (a) heartbeat without the field → still flow 1
    sendBeat(ws, "L4", { agentRunning: false });
    await wait(80);
    expect(getReloadLiveness("L4")?.backgroundWork).toEqual([{ kind: "flow", count: 1 }]);
    // (b) explicit [] → empty
    sendBeat(ws, "L4", { agentRunning: false, backgroundWork: [] });
    await wait(80);
    expect(getReloadLiveness("L4")?.backgroundWork).toEqual([]);
    ws.close();

    // (c) inside a replay window (no replay_complete) → still recorded
    const ws2 = await connectSession(piPort, "L5", { replayComplete: false });
    sendBeat(ws2, "L5", { agentRunning: true, settling: true, backgroundWork: [{ kind: "flow", count: 1 }], sampledAt: 7 });
    await wait(100);
    expect(getReloadLiveness("L5")).toMatchObject({ settling: true, sampledAt: 7, capable: true });
    expect(getReloadLiveness("L5")?.backgroundWork).toEqual([{ kind: "flow", count: 1 }]);
    ws2.close();
  });

  it("records the observed socket close", async () => {
    const ws = await connectSession(piPort, "L6");
    ws.close();
    await wait(150);
    expect(getReloadLiveness("L6")?.closedAt).toBeTypeOf("number");
  });
});
