/**
 * Gateway wiring of the live delivery policy over a real `ws` client
 * (change: reduce-live-stream-bandwidth, D1–D6). The policy itself is covered
 * by `live-delivery.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { WebSocket } from "ws";
import { type RealBrowserWsHarness, startRealBrowserWs, until } from "./helpers/real-browser-ws.js";

type Frame = Record<string, any> & { type: string };
const S = "s1";

const snapshot = (n: number) => {
  const message = { role: "assistant", content: [{ type: "text", text: `t${n}` }] };
  return { eventType: "message_update", timestamp: n, data: { message, assistantMessageEvent: { type: "text_delta", delta: "x", partial: message } } };
};

describe("browser gateway live delivery", () => {
  let h: RealBrowserWsHarness;
  beforeEach(async () => {
    h = await startRealBrowserWs();
  });
  afterEach(async () => {
    await h.close();
  });

  /** A subscribed client; `marker()` round-trips so earlier messages were handled. */
  async function client(declared?: unknown) {
    const ws: WebSocket = await h.connect();
    const frames: Frame[] = [];
    ws.on("message", (raw) => frames.push(JSON.parse(raw.toString()) as Frame));
    const send = (msg: unknown) => ws.send(JSON.stringify(msg));
    let n = 0;
    const marker = async () => {
      const pluginId = `marker-${n++}`;
      send({ type: "plugin_action", pluginId, action: "x" });
      await until(() => frames.some((f) => f.type === "plugin_action_error" && f.pluginId === pluginId));
    };
    send({ type: "subscribe", sessionId: S });
    if (declared !== undefined) send({ type: "visible_transcripts", sessionIds: declared });
    await marker();
    frames.length = 0;
    /** Session frames received, in order: seq of events, type of the rest. */
    const session = () => frames.filter((f) => f.sessionId === S).map((f) => (f.type === "event" ? f.seq : f.type));
    return { ws, frames, send, marker, session };
  }

  it("leaves an undeclared socket's stream unchanged while a declared one is reduced", async () => {
    const plain = await client();
    const hidden = await client([]);
    for (let seq = 1; seq <= 3; seq++) h.gateway.broadcastEvent(S, seq, snapshot(seq));
    h.gateway.broadcastEvent(S, 4, { eventType: "tool_execution_start", timestamp: 4, data: { toolCallId: "c" } });
    await plain.marker();
    await hidden.marker();
    expect(plain.frames.filter((f) => f.type === "event")).toEqual([
      ...[1, 2, 3].map((seq) => ({ type: "event", sessionId: S, seq, event: snapshot(seq) })),
      expect.objectContaining({ seq: 4 }),
    ]);
    expect(hidden.session()).toEqual([3, 4]);
    expect(hidden.frames[0]).toMatchObject({ coalescedFrom: 1 });
    expect(hidden.frames[0].event.data.assistantMessageEvent).not.toHaveProperty("partial");
  });

  it("delivers a held snapshot before a broadcast command_feedback event", async () => {
    const c = await client([]);
    h.gateway.broadcastEvent(S, 1, snapshot(1));
    h.gateway.broadcast({
      type: "event",
      sessionId: S,
      seq: 2,
      event: { eventType: "command_feedback", timestamp: 2, data: { command: "/reload", status: "started" } },
    });
    await c.marker();
    expect(c.session()).toEqual([1, 2]);
  });

  it("delivers a held snapshot before a prompt", async () => {
    const c = await client([]);
    h.gateway.broadcastEvent(S, 1, snapshot(1));
    h.gateway.sendToSubscribers(S, { type: "prompt_request", sessionId: S, promptId: "p" } as never);
    await c.marker();
    expect(c.session()).toEqual([1, "prompt_request"]);
  });

  it("does not release on a broadcast session_updated", async () => {
    const c = await client([]);
    h.gateway.broadcastEvent(S, 1, snapshot(1));
    h.gateway.broadcastSessionUpdated(S, { status: "streaming" });
    await c.marker();
    expect(c.session()).toEqual(["session_updated"]);
  });

  it.each(["subscribe", "unsubscribe"])("%s drops the held snapshot", async (type) => {
    const c = await client([]);
    h.gateway.broadcastEvent(S, 1, snapshot(1));
    c.send({ type, sessionId: S });
    // Declaring the session visible would release a snapshot that survived.
    c.send({ type: "visible_transcripts", sessionIds: [S] });
    await c.marker();
    expect(c.session()).not.toContain(1);
  });

  it("a state reset drops the held snapshot", async () => {
    const c = await client([]);
    h.gateway.broadcastEvent(S, 1, snapshot(1));
    h.gateway.broadcastSessionStateReset(S);
    c.send({ type: "visible_transcripts", sessionIds: [S] });
    await c.marker();
    expect(c.session()).toEqual(["session_state_reset"]);
  });

  it("a malformed declaration changes nothing and keeps the socket open", async () => {
    const c = await client("not-a-list");
    h.gateway.broadcastEvent(S, 1, snapshot(1));
    await c.marker();
    expect(c.frames[0]).toEqual({ type: "event", sessionId: S, seq: 1, event: snapshot(1) });
    expect(c.ws.readyState).toBe(c.ws.OPEN);
  });

  it("an oversize declaration keeps the first 64 ids", async () => {
    const c = await client([...Array.from({ length: 64 }, (_, i) => `x${i}`), S]);
    h.gateway.broadcastEvent(S, 1, snapshot(1));
    await c.marker();
    expect(c.session()).toEqual([]);
  });

  it("counts omitted snapshots outside the dropped-frame totals", async () => {
    const c = await client([]);
    for (let seq = 1; seq <= 5; seq++) h.gateway.broadcastEvent(S, seq, snapshot(seq));
    await c.marker();
    expect(h.gateway.getDroppedFrameStats()).toMatchObject({ omittedSnapshots: 4, total: 0, bySession: {} });
  });
});
