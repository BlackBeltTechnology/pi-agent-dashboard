/**
 * Integration: a session that ends terminates every tool card + subagent it
 * left open, on BOTH end seams (`unregister()` and `update({status:"ended"})`).
 *
 * Folded 1:1 from the change's test-plan manifest: X1–X5.
 * See change: heal-orphaned-tool-cards-on-session-end.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { createInitialState, reduceEvent } from "../../../client/src/lib/chat/event-reducer.js";
import { createMemoryEventStore } from "../persistence/memory-event-store.js";
import { createPluginEventAppender } from "../plugin-append-event.js";
import { createServer, type DashboardServer, type ServerConfig } from "../server.js";
import { proofWebSocket } from "../test-support/local-credential-stamp.js";
import { createFixturePolicyRegistry, fixtureOf } from "./setup/fixture-plugin-slice.js";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const baseConfig: ServerConfig = {
  port: 0,
  piPort: 0,
  host: "127.0.0.1",
  dev: true,
  autoShutdown: false,
  shutdownIdleSeconds: 999,
  tunnel: false,
};

let server: DashboardServer | undefined;
afterEach(async () => {
  try { await server?.stop(); } catch { /* already stopped */ }
  server = undefined;
});

interface Harness {
  server: DashboardServer;
  bridge: WebSocket;
  browser: WebSocket;
  /** Every `event` + `session_updated` frame the browser saw, in arrival order. */
  frames: Array<Record<string, any>>;
}

/**
 * A running server, one registered session, one subscribed browser.
 * `replayComplete: false` leaves the session inside `replayingSessions` (#X5).
 */
async function harness(sessionId: string, opts: { replayComplete?: boolean } = {}): Promise<Harness> {
  server = await createServer(baseConfig);
  await server.start();
  const piPort = server.piPort()!;
  const browserPort = server.httpPort()!;

  const bridge = new WebSocket(`ws://127.0.0.1:${piPort}`);
  await new Promise<void>((resolve) => {
    bridge.on("open", () => {
      bridge.send(JSON.stringify({ type: "session_register", sessionId, cwd: process.cwd(), source: "cli" }));
      if (opts.replayComplete !== false) bridge.send(JSON.stringify({ type: "replay_complete", sessionId }));
      setTimeout(resolve, 60);
    });
  });

  const frames: Array<Record<string, any>> = [];
  const browser = proofWebSocket(`ws://127.0.0.1:${browserPort}/ws`);
  browser.on("message", (raw) => {
    try {
      const m = JSON.parse(String(raw));
      if (m.type === "event" || m.type === "session_updated") frames.push(m);
    } catch { /* ignore */ }
  });
  await new Promise<void>((resolve) => browser.on("open", () => setTimeout(resolve, 50)));
  browser.send(JSON.stringify({ type: "subscribe", sessionId, lastSeq: 0 }));
  await wait(80);
  frames.length = 0;

  return { server, bridge, browser, frames };
}

function forward(bridge: WebSocket, sessionId: string, eventType: string, data: Record<string, unknown>) {
  // A manifest-owned type must carry its owner's pluginId (the bridge registry
  // stamps it; the server drops a mis-stamped forward). See change: move-subagents-to-plugin (D1).
  const pluginId = eventType.startsWith("subagent_") ? { pluginId: "subagents" } : {};
  bridge.send(JSON.stringify({ type: "event_forward", sessionId, ...pluginId, event: { eventType, timestamp: Date.now(), data } }));
}

/** The synthesized heal frames the browser received, in arrival order. */
const healFrames = (frames: Array<Record<string, any>>) =>
  frames.filter((f) => f.type === "event" && f.event?.data?.healedBy === "session_ended");

/** Open two tool calls (one `Agent`, ticked with an agentId) + one subagent. */
async function openWork(bridge: WebSocket, sessionId: string) {
  forward(bridge, sessionId, "agent_start", {});
  forward(bridge, sessionId, "tool_execution_start", { toolCallId: "A", toolName: "Agent" });
  forward(bridge, sessionId, "tool_execution_update", {
    toolCallId: "A",
    partialResult: { content: [{ type: "text", text: "(running…)" }], details: { agentId: "ag-1" } },
  });
  forward(bridge, sessionId, "subagent_started", { id: "ag-1" });
  forward(bridge, sessionId, "tool_execution_start", { toolCallId: "B", toolName: "bash" });
  await wait(120);
}

describe("session-end orphan heal", () => {

  it("synthesizes nothing when the session had nothing open (#X2)", async () => {
    const SID = "heal-noop";
    const h = await harness(SID);
    forward(h.bridge, SID, "agent_start", {});
    forward(h.bridge, SID, "tool_execution_start", { toolCallId: "A", toolName: "bash" });
    forward(h.bridge, SID, "tool_execution_end", { toolCallId: "A", toolName: "bash" });
    await wait(120);
    const before = h.server.eventStore.getEvents(SID, 1).length;

    h.server.sessionManager.unregister(SID);
    await wait(150);

    expect(healFrames(h.frames)).toEqual([]);
    expect(h.server.eventStore.getEvents(SID, 1).length).toBe(before);

    h.bridge.close();
    h.browser.close();
  });

  it("skips a relocation — movedTo is not a death (#X4)", async () => {
    const SID = "heal-moved";
    const h = await harness(SID);
    await openWork(h.bridge, SID);

    h.server.sessionManager.update(SID, {
      movedTo: { instanceId: "other", endpoint: "ws://elsewhere", at: Date.now() },
      status: "ended",
    });
    await wait(150);

    expect(healFrames(h.frames)).toEqual([]);
    expect(
      h.server.eventStore
        .getEvents(SID, 1)
        .filter((e) => (e.event.data as Record<string, unknown>).healedBy === "session_ended"),
    ).toHaveLength(0);

    h.bridge.close();
    h.browser.close();
  });

  it("inserts but does not broadcast while the session is replaying (#X5)", async () => {
    const SID = "heal-replaying";
    const h = await harness(SID, { replayComplete: false });
    forward(h.bridge, SID, "tool_execution_start", { toolCallId: "A", toolName: "bash" });
    await wait(120);

    h.server.sessionManager.unregister(SID);
    await wait(150);

    expect(healFrames(h.frames)).toEqual([]);
    expect(
      h.server.eventStore
        .getEvents(SID, 1)
        .filter((e) => (e.event.data as Record<string, unknown>).healedBy === "session_ended"),
    ).toHaveLength(1);

    h.bridge.close();
    h.browser.close();
  });
});

// A live bridge replay leaves a running call open, then re-announces the turn
// with a SYNTHETIC agent_start. If the process then really dies, the open call
// must still be healed. See change: fix-replay-fabricates-orphan-end-for-live-calls (D4).
describe("session-end orphan heal — across a synthetic reconnect agent_start", () => {
  it("heals a call opened before agent_start{synthetic:true} (test-plan #X1)", async () => {
    const SID = "heal-synthetic-start";
    const h = await harness(SID);
    forward(h.bridge, SID, "agent_start", {});
    forward(h.bridge, SID, "tool_execution_start", { toolCallId: "A", toolName: "bash" });
    forward(h.bridge, SID, "agent_start", { synthetic: true });
    await wait(120);

    h.server.sessionManager.unregister(SID);
    await wait(150);

    const heals = healFrames(h.frames).filter((f) => f.event.eventType === "tool_execution_end");
    expect(heals).toHaveLength(1);
    expect(heals[0].event.data).toMatchObject({ toolCallId: "A", isError: true, result: "parent session ended" });

    h.bridge.close();
    h.browser.close();
  });
});

describe("ctx.appendEvent — owned types only (test-plan #E24, #E26)", () => {
  const SID = "append-S";
  const failed = (id: string): DashboardEvent => ({
    eventType: "fixture_ended",
    timestamp: 1,
    data: { id, healedBy: "session_ended" },
  });
  function fixture(replaying: boolean) {
    const registry = createFixturePolicyRegistry();
    const eventStore = createMemoryEventStore(() => false);
    const broadcast = vi.fn();
    const append = createPluginEventAppender({
      registry: () => registry,
      eventStore,
      isReplaying: () => replaying,
      broadcastEvent: broadcast,
    });
    return { registry, eventStore, broadcast, append };
  }

  it("stores an owned event with the next seq and broadcasts it; refuses a core type (#E24)", () => {
    const f = fixture(false);
    f.eventStore.insertEvent(SID, { eventType: "agent_start", timestamp: 0, data: {} }); // seq 1
    const ok = f.append("fixture", SID, failed("a1"));
    expect(ok).toEqual({ ok: true, seq: 2, broadcast: true });
    expect(f.broadcast).toHaveBeenCalledTimes(1);
    expect(f.broadcast).toHaveBeenCalledWith(SID, 2, expect.objectContaining({ eventType: "fixture_ended" }));

    const refused = f.append("fixture", SID, { eventType: "tool_execution_end", timestamp: 2, data: {} });
    expect(refused).toEqual({ ok: false, reason: "not-owned" });
    expect(f.eventStore.getEvents(SID, 0)).toHaveLength(2); // nothing stored
    expect(f.broadcast).toHaveBeenCalledTimes(1); // nothing broadcast
    expect(f.registry.stats().refusedAppends).toBe(1);
    // A type another plugin (or nobody) owns is refused too.
    expect(f.append("other", SID, failed("a2")).ok).toBe(false);
    expect(f.append("fixture", SID, { eventType: "not_owned_anywhere", timestamp: 3, data: {} }).ok).toBe(false);
  });

  it("stores without broadcasting while the session replays (#E26)", () => {
    const f = fixture(true);
    const res = f.append("fixture", SID, failed("a1"));
    expect(res).toEqual({ ok: true, seq: 1, broadcast: false });
    expect(f.eventStore.getEvents(SID, 0)).toHaveLength(1);
    expect(f.broadcast).not.toHaveBeenCalled();
  });
});
