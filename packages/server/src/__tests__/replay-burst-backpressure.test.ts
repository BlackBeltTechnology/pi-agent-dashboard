/**
 * Opening many sessions at once must not shed replay batches: a lost batch is a
 * hole in a transcript. Concurrent replays share one send buffer, and frames
 * waiting for compression stay in it longer.
 * See change: reduce-live-stream-bandwidth.
 */
import { randomBytes } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { createBrowserGateway } from "../pairing/browser-gateway.js";
import { createMemoryEventStore } from "../persistence/memory-event-store.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";
import { buildLoadGatewayEx, makeFakeDirectoryService, makeStubPiGateway } from "./helpers/load-fixtures.js";
import { until } from "./helpers/real-browser-ws.js";
import { attachCapturedWs } from "./helpers/status-debt-fixtures.js";

const SESSIONS = 12;
const EVENTS = 400; // two batches of ~400 KB per session

describe("replay burst over one socket", () => {
  let close: () => Promise<void> = async () => {};
  afterEach(async () => {
    await close();
    vi.restoreAllMocks();
  });

  it.each([false, true])("12 sessions opened at once arrive whole (compression: %s)", async (perMessageDeflate) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const manager = createMemorySessionManager();
    const store = createMemoryEventStore(() => false);
    const ids = Array.from({ length: SESSIONS }, (_, i) => `s${i}`);
    for (const id of ids) {
      manager.register({ id, cwd: "/repo/a", source: "tui" });
      for (let k = 0; k < EVENTS; k++) {
        const data = { toolCallId: `${k}`, result: randomBytes(1000).toString("hex") };
        store.insertEvent(id, { eventType: "tool_execution_end", timestamp: k, data });
      }
    }
    const gateway = createBrowserGateway(manager, store, makeStubPiGateway());
    const server = http.createServer();
    server.on("upgrade", (req, socket, head) => {
      gateway.wss.handleUpgrade(req, socket, head, (ws) => gateway.wss.emit("connection", ws, req));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const ws = new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws`, { perMessageDeflate });
    close = async () => {
      ws.terminate();
      gateway.wss.close();
      await new Promise<void>((r) => server.close(() => r()));
    };
    const received = new Map<string, number>();
    const done = new Set<string>();
    ws.on("message", (raw) => {
      const msg = JSON.parse(raw.toString()) as { type: string; sessionId: string; events: unknown[]; isLast: boolean };
      if (msg.type !== "event_replay") return;
      received.set(msg.sessionId, (received.get(msg.sessionId) ?? 0) + msg.events.length);
      if (msg.isLast) done.add(msg.sessionId);
    });
    await new Promise((r) => ws.once("open", r));
    for (const sessionId of ids) ws.send(JSON.stringify({ type: "subscribe", sessionId }));
    await until(() => done.size === SESSIONS, 10_000);
    expect(Object.fromEntries(received)).toEqual(Object.fromEntries(ids.map((id) => [id, EVENTS])));
    expect(gateway.getDroppedFrameStats().total).toBe(0);
  });
});

describe("a replay superseded while it waits for the shared buffer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A session with events 1..120 on a socket whose buffer is backed up. */
  function setup({ cold = false } = {}) {
    const manager = createMemorySessionManager();
    const store = createMemoryEventStore(() => false);
    manager.register({ id: "s", cwd: "/repo/a", source: "tui", sessionFile: "/x/s.jsonl" });
    const history = Array.from({ length: 120 }, (_, i) => ({
      eventType: "tool_execution_end",
      timestamp: i,
      data: { toolCallId: `${i}` },
    }));
    if (!cold) for (const event of history) store.insertEvent("s", event);
    const { service } = makeFakeDirectoryService();
    let loads = 0; // like the real service: one load serves every subscriber
    service.loadSessionEvents = async () => (loads++ === 0 ? { success: true, events: history } : { success: false, error: "cancelled" }) as never;
    const { gateway } = buildLoadGatewayEx(manager, { eventStore: store, directoryService: service });
    const client = attachCapturedWs(gateway);
    client.ws.bufferedAmount = 2 * 1024 * 1024;
    const subscribe = (lastSeq: number) =>
      client.ws.emit("message", Buffer.from(JSON.stringify({ type: "subscribe", sessionId: "s", lastSeq })));
    const settle = async () => {
      client.drain();
      await vi.advanceTimersByTimeAsync(500);
    };
    /** `first-last` seq of every non-empty replay frame. */
    const replays = () =>
      client
        .framesOfType<{ events: Array<{ seq: number }> }>("event_replay")
        .filter((f) => f.events.length > 0)
        .map((f) => `${f.events[0].seq}-${f.events[f.events.length - 1].seq}`);
    /** A live event reaches the socket: the replay mute is gone. */
    const liveArrives = () => {
      const event = { eventType: "tool_execution_end", timestamp: 1, data: { toolCallId: "live" } };
      const seq = store.insertEvent("s", event);
      gateway.broadcastEvent("s", seq, event);
      return client.framesOfType<{ seq: number }>("event").some((f) => f.seq === seq);
    };
    return { client, gateway, store, subscribe, settle, replays, liveArrives };
  }

  it("sends only the newer full replay", async () => {
    const { subscribe, settle, replays, liveArrives } = setup();
    subscribe(100);
    subscribe(0);
    await settle();
    expect(replays()).toEqual(["1-120"]);
    expect(liveArrives()).toBe(true);
  });

  it("replays in full after a takeover, whatever the newer subscribe says it holds", async () => {
    const { subscribe, settle, replays, liveArrives } = setup();
    subscribe(100);
    subscribe(120);
    await settle();
    expect(replays()).toEqual(["1-120"]);
    expect(liveArrives()).toBe(true);
  });

  it("a single waiting replay is sent once the buffer drains", async () => {
    const { subscribe, settle, replays, liveArrives } = setup();
    subscribe(100);
    expect(replays()).toEqual([]);
    await settle();
    expect(replays()).toEqual(["101-120"]);
    expect(liveArrives()).toBe(true);
  });

  it.each([false, true])("an unsubscribe stops a waiting replay (cold: %s)", async (cold) => {
    const { client, subscribe, settle, replays } = setup({ cold });
    subscribe(0);
    await vi.advanceTimersByTimeAsync(0);
    client.ws.emit("message", Buffer.from(JSON.stringify({ type: "unsubscribe", sessionId: "s" })));
    await settle();
    expect(replays()).toEqual([]);
  });

  it("a stalled subscriber does not hold up another one's cold replay", async () => {
    const { gateway, subscribe, replays } = setup({ cold: true }); // this socket never drains
    const healthy = attachCapturedWs(gateway);
    subscribe(0);
    healthy.ws.emit("message", Buffer.from(JSON.stringify({ type: "subscribe", sessionId: "s", lastSeq: 0 })));
    await vi.advanceTimersByTimeAsync(500);
    expect(replays()).toEqual([]);
    const batches = healthy.framesOfType<{ events: unknown[] }>("event_replay").filter((f) => f.events.length > 0);
    expect(batches.map((f) => f.events.length)).toEqual([120]);
  });

  it("a stopped replay does not keep polling a stalled socket", async () => {
    const { client, subscribe } = setup();
    subscribe(100);
    client.ws.emit("message", Buffer.from(JSON.stringify({ type: "unsubscribe", sessionId: "s" })));
    await vi.advanceTimersByTimeAsync(100);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a quick re-subscribe after an unsubscribe replays in full and is not muted", async () => {
    const { client, subscribe, settle, replays, liveArrives } = setup();
    subscribe(100);
    client.ws.emit("message", Buffer.from(JSON.stringify({ type: "unsubscribe", sessionId: "s" })));
    subscribe(100);
    await settle();
    expect(replays()).toEqual(["1-120"]);
    expect(liveArrives()).toBe(true);
  });

  it("a store wipe (bridge register) stops a waiting replay", async () => {
    const { gateway, store, subscribe, settle, replays, liveArrives } = setup();
    subscribe(100);
    store.deleteEventsForSession("s");
    gateway.broadcastSessionStateReset("s");
    await settle();
    expect(replays()).toEqual([]);
    expect(liveArrives()).toBe(true);
  });

  it("the bridge exit flush replaces a waiting replay", async () => {
    const { gateway, subscribe, settle, replays, liveArrives } = setup();
    subscribe(100);
    const flushed = gateway.replayStoreToSubscribers("s", () => false);
    await settle();
    await flushed;
    expect(replays()).toEqual(["1-120"]);
    expect(liveArrives()).toBe(true);
  });

  it.each([0, 100])("a subscribe (lastSeq %i) during a backed-up exit flush leaves the client whole", async (lastSeq) => {
    const { gateway, store, subscribe, settle, client, replays, liveArrives } = setup();
    for (let n = 0; n < 400; n++) {
      store.insertEvent("s", { eventType: "tool_execution_end", timestamp: n, data: { toolCallId: `more-${n}` } });
    }
    subscribe(0);
    await settle();
    client.frames.length = 0;
    const flushed = gateway.replayStoreToSubscribers("s", () => false);
    expect(replays()).toEqual(["1-200"]); // the first batch goes out at once
    client.ws.bufferedAmount = 2 * 1024 * 1024;
    subscribe(lastSeq);
    await settle();
    await flushed;
    // The client's rule: a reset, or a batch that starts at or below what it holds, starts over.
    let held: number[] = [];
    for (const frame of client.parsedFrames() as Array<{ type?: string; events?: Array<{ seq: number }> }>) {
      if (frame.type === "session_state_reset") held = [];
      if (frame.type !== "event_replay" || !frame.events?.length) continue;
      if (frame.events[0].seq <= (held.at(-1) ?? 0)) held = [];
      held.push(...frame.events.map((e) => e.seq));
    }
    expect(held).toEqual(Array.from({ length: 520 }, (_, i) => i + 1));
    expect(liveArrives()).toBe(true);
  });

  it("a live event during a waiting cold replay arrives after it, not before", async () => {
    const { subscribe, settle, replays, liveArrives } = setup({ cold: true });
    subscribe(0);
    await vi.advanceTimersByTimeAsync(0);
    expect(liveArrives()).toBe(false);
    await settle();
    expect(replays()).toEqual(["1-120", "121-121"]);
    expect(liveArrives()).toBe(true);
  });
});
