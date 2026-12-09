/**
 * Bridge frame cap in `ConnectionManager`: cap boundary, byte measurement,
 * stringify throws, frame-class routing (core / plugin / transcript / other),
 * order, never-buffered oversize, `sendIfOpen` all-or-nothing and aggregated
 * `frame_oversize` reports across a reconnect.
 * Covers test-plan rows E10–E14, E26–E31, F1, F2, X1, X2.
 * See change: bound-bridge-event-payloads (D2, D4).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectionManager } from "../connection.js";
import { FRAME_CAP_BYTES } from "../frame-shortening.js";
import { createTransportDiagnostics } from "../transport-diagnostics.js";

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  sent: string[] = [];
  failOn?: (d: string) => boolean;
  url: string;
  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }
  send(d: string) {
    if (this.failOn?.(d)) throw new Error("send failed");
    this.sent.push(d);
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
}

const MiB = 1024 * 1024;
const SID = "s";

function mk(opts: { outboundFilter?: (m: unknown) => unknown[] } = {}) {
  const cm = new ConnectionManager({
    url: "ws://localhost:9999",
    WebSocketImpl: MockWebSocket as never,
    getSessionId: () => SID,
    ...opts,
  });
  cm.connect();
  return { cm, ws: () => MockWebSocket.instances.at(-1) as MockWebSocket };
}

const fwd = (eventType: string, data: unknown, extra: Record<string, unknown> = {}) => ({
  type: "event_forward",
  sessionId: SID,
  ...extra,
  event: { eventType, timestamp: 1, data },
});

/** A frame whose serialization is exactly `bytes` long (ASCII padding in one string leaf). */
function frameOfSize(bytes: number, eventType = "message_end") {
  const base = fwd(eventType, { blob: "" });
  const overhead = JSON.stringify(base).length;
  return fwd(eventType, { blob: "x".repeat(bytes - overhead) });
}

const parsed = (ws: MockWebSocket) => ws.sent.map((s) => JSON.parse(s));
const reports = (ws: MockWebSocket) =>
  parsed(ws).filter((m) => m.type === "bridge_diagnostic" && m.event === "frame_oversize");
const maxSent = (ws: MockWebSocket) => Math.max(0, ...ws.sent.map((s) => Buffer.byteLength(s, "utf8")));

beforeEach(() => {
  MockWebSocket.instances = [];
  vi.useFakeTimers();
});

describe("frame cap (bridge-frame-size-limit)", () => {
  it("E10: frame under the cap is sent unchanged", () => {
    const { cm, ws } = mk();
    ws().open();
    const frame = frameOfSize(1 * MiB);
    cm.send(frame);
    expect(ws().sent.at(-1)).toBe(JSON.stringify(frame));
  });

  it("E11: frame exactly at the cap is sent unchanged", () => {
    const { cm, ws } = mk();
    ws().open();
    const frame = frameOfSize(FRAME_CAP_BYTES);
    cm.send(frame);
    expect(ws().sent.at(-1)).toBe(JSON.stringify(frame));
    expect(reports(ws())).toHaveLength(0);
  });

  it("E12: frame one byte over the cap is shortened", () => {
    const { cm, ws } = mk();
    ws().open();
    cm.send(frameOfSize(FRAME_CAP_BYTES + 1));
    expect(maxSent(ws())).toBeLessThanOrEqual(FRAME_CAP_BYTES);
    const forwarded = parsed(ws()).filter((m) => m.type === "event_forward");
    expect(forwarded).toHaveLength(1);
    expect(forwarded[0].event.data.blob).toContain("bytes truncated by bridge frame cap");
  });

  it("E13: multi-byte text is measured in bytes", () => {
    const { cm, ws } = mk();
    ws().open();
    const frame = fwd("message_end", { blob: "≈".repeat(30_000_000) });
    cm.send(frame);
    expect(maxSent(ws())).toBeLessThanOrEqual(FRAME_CAP_BYTES);
    const forwarded = parsed(ws()).filter((m) => m.type === "event_forward");
    expect(forwarded[0].event.data.blob.length).toBeLessThan(5_000);
  });

  it("E14: over-cap frame is not buffered raw while disconnected", () => {
    const { cm, ws } = mk();
    cm.send(frameOfSize(70 * MiB));
    ws().open();
    expect(ws().sent.length).toBeGreaterThan(0);
    expect(maxSent(ws())).toBeLessThanOrEqual(FRAME_CAP_BYTES);
  });

  it("E26: shortened frame keeps its position", () => {
    const { cm, ws } = mk();
    ws().open();
    cm.send(fwd("tool_execution_start", { toolCallId: "c1" }));
    cm.send(fwd("tool_execution_end", { toolCallId: "c1", result: { blob: "x".repeat(70 * MiB) } }));
    cm.send(fwd("message_end", { message: { role: "assistant" } }));
    const order = parsed(ws())
      .filter((m) => m.type === "event_forward")
      .map((m) => m.event.eventType);
    expect(order).toEqual(["tool_execution_start", "tool_execution_end", "message_end"]);
  });
});

describe("withhold (bridge-frame-size-limit)", () => {
  it("E27: over-cap plugin event is withheld, not shortened", () => {
    const { cm, ws } = mk();
    ws().open();
    cm.send(fwd("subagent_update", { blob: "x".repeat(70 * MiB) }, { pluginId: "subagents" }));
    expect(parsed(ws()).filter((m) => m.type === "event_forward")).toHaveLength(0);
    cm.send(fwd("message_end", { small: true }));
    expect(parsed(ws()).filter((m) => m.type === "event_forward")).toHaveLength(1);
    expect(reports(ws())[0].detail).toContain("sent=withheld");
  });

  it("E28: over-cap asset is withheld, later frames flow", () => {
    const { cm, ws } = mk();
    ws().open();
    cm.send({ type: "asset_register", sessionId: SID, hash: "h", data: "x".repeat(70 * MiB) });
    cm.send({ type: "session_heartbeat", sessionId: SID });
    const types = parsed(ws())
      .map((m) => m.type)
      .filter((t) => t !== "bridge_diagnostic");
    expect(types).toEqual(["session_heartbeat"]);
  });

  it("E29: over-cap transcript chunk is refused, not truncated", () => {
    const { cm, ws } = mk();
    ws().open();
    const line = "y".repeat(117 * MiB);
    cm.send({ type: "transcript_chunk", sessionId: SID, entries: [line], cursor: { offset: 1 }, complete: false, restarted: false });
    const chunks = parsed(ws()).filter((m) => m.type === "transcript_chunk");
    expect(chunks).toHaveLength(1);
    expect(chunks[0].entries).toEqual([]);
    expect(chunks[0].refused.cause).toBe("frame_oversize");
    expect(ws().sent.some((s) => s.includes("yyyyyyyyyy"))).toBe(false);
  });

  it("E30: synchronous send writes all or nothing", () => {
    const big = { type: "asset_register", sessionId: SID, data: "x".repeat(70 * MiB) };
    const { cm, ws } = mk({ outboundFilter: () => [{ type: "small", sessionId: SID }, big] });
    ws().open();
    const before = ws().sent.length;
    expect(cm.sendIfOpen({ type: "anything" })).toBe(false);
    const written = parsed(ws())
      .slice(before)
      .filter((m) => m.type === "small" || m.type === "asset_register");
    expect(written).toHaveLength(0);
  });
});

describe("frame_oversize report", () => {
  it("E30b: a shortened frame in a batch sendIfOpen rejects is reported as withheld", () => {
    const blob = "x".repeat(70 * MiB);
    const core = fwd("turn_end", { blob });
    const plugin = fwd("subagent_update", { blob }, { pluginId: "subagents" });
    const { cm, ws } = mk({ outboundFilter: (m) => ((m as { type?: string }).type === "anything" ? [core, plugin] : [m]) });
    ws().open();
    expect(cm.sendIfOpen({ type: "anything" })).toBe(false);
    expect(parsed(ws()).filter((m) => m.type === "event_forward")).toHaveLength(0);
    const turnEnd = reports(ws()).find((r) => r.detail.includes("eventType=turn_end"));
    expect(turnEnd?.detail).toContain("sent=withheld");
  });

  it("E31: diagnostic for a shortened event", () => {
    const { cm, ws } = mk();
    ws().open();
    cm.send(fwd("turn_end", { message: { role: "assistant" }, blob: "x".repeat(196 * MiB) }));
    const r = reports(ws());
    expect(r).toHaveLength(1);
    const d = r[0].detail as string;
    for (const part of ["type=event_forward", "eventType=turn_end", "count=1", "bytes=", "stage=", "sent=", "cap=67108864"]) {
      expect(d).toContain(part);
    }
    expect(r[0].sessionId).toBe(SID);
  });

  it("F1: reports survive a down socket under a full send buffer, cleared only after the write", () => {
    const { cm, ws } = mk();
    const blob = "x".repeat(70 * MiB);
    for (let i = 0; i < 40; i++) cm.send(fwd("turn_end", { message: { role: "assistant" }, blob }));
    for (let i = 0; i < 10_001; i++) cm.send(fwd("message_update", { i }));
    // First open: the report write fails → it must stay pending.
    const first = ws();
    first.failOn = (d) => d.includes('"frame_oversize"');
    first.open();
    expect(reports(first)).toHaveLength(0);
    first.close();
    vi.advanceTimersByTime(60_000);
    const second = ws();
    expect(second).not.toBe(first);
    second.open();
    const r = reports(second);
    expect(r).toHaveLength(1);
    expect(r[0].detail).toContain("eventType=turn_end");
    expect(r[0].detail).toContain("count=40");
  });

  it("F1b: a pending report is held until after the re-register on reconnect", () => {
    let cm!: ConnectionManager;
    cm = new ConnectionManager({
      url: "ws://localhost:9999",
      WebSocketImpl: MockWebSocket as never,
      getSessionId: () => SID,
      // Mirrors bridge.ts: a parked snapshot is flushed BEFORE the re-register.
      onReconnect: () => {
        cm.send(fwd("message_update", { parked: true }));
        cm.send({ type: "session_register", sessionId: SID });
      },
    });
    cm.connect();
    const first = MockWebSocket.instances.at(-1) as MockWebSocket;
    first.open();
    first.close();
    cm.send(fwd("turn_end", { blob: "x".repeat(70 * MiB) }));
    vi.advanceTimersByTime(60_000);
    const second = MockWebSocket.instances.at(-1) as MockWebSocket;
    second.open();
    const types = parsed(second).map((m) => (m.type === "bridge_diagnostic" ? m.event : m.type));
    const reg = types.indexOf("session_register");
    const rep = types.indexOf("frame_oversize");
    expect(reg).toBeGreaterThanOrEqual(0);
    expect(rep).toBeGreaterThan(reg);
  });

  it("F1c: a report keeps its originating session after a session switch", () => {
    let current = "A";
    const cm = new ConnectionManager({
      url: "ws://localhost:9999",
      WebSocketImpl: MockWebSocket as never,
      getSessionId: () => current,
    });
    cm.connect();
    const blob = "x".repeat(70 * MiB);
    cm.send({ ...fwd("turn_end", { blob }), sessionId: "A" });
    current = "B";
    cm.send({ ...fwd("turn_end", { blob }), sessionId: "B" });
    const ws = MockWebSocket.instances.at(-1) as MockWebSocket;
    ws.open();
    const r = reports(ws);
    expect(r).toHaveLength(2);
    expect(r.every((m) => m.sessionId === "B")).toBe(true);
    const a = r.find((m) => m.detail.includes("origin=A"));
    expect(a?.detail).toContain("count=1");
    expect(r.filter((m) => !m.detail.includes("origin="))).toHaveLength(1);
  });

  it("F2: endpoint diagnostics are not displaced", () => {
    const { cm, ws } = mk();
    const diags = createTransportDiagnostics();
    diags.attach({ send: (m) => cm.send(m), getSessionId: () => SID });
    diags.record({ event: "endpoint_resolved", detail: "ws://localhost:9999" });
    const blob = "x".repeat(70 * MiB);
    for (let i = 0; i < 40; i++) cm.send(fwd("turn_end", { blob }));
    ws().open();
    const events = parsed(ws())
      .filter((m) => m.type === "bridge_diagnostic")
      .map((m) => m.event);
    expect(events).toContain("endpoint_resolved");
    expect(events).toContain("frame_oversize");
  });

  it("X1: serialization failure does not throw out of the send path", () => {
    const { cm, ws } = mk();
    ws().open();
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => cm.send(fwd("message_end", circular))).not.toThrow();
    expect(() => cm.send(fwd("message_end", { n: BigInt(1) }))).not.toThrow();
    expect(parsed(ws()).filter((m) => m.type === "event_forward")).toHaveLength(0);
    const r = reports(ws());
    expect(r.length).toBeGreaterThan(0);
    expect(r.at(-1).detail).toContain("bytes=unserializable");
    expect(r.at(-1).detail).toContain("sent=withheld");
  });

  it("X2: string-length RangeError is handled as over-cap", () => {
    const { cm, ws } = mk();
    ws().open();
    const frame = fwd("message_end", { blob: "x".repeat(70 * MiB) });
    const real = JSON.stringify;
    let thrown = false;
    const spy = vi.spyOn(JSON, "stringify").mockImplementation(((v: unknown, ...rest: unknown[]) => {
      if (v === frame && !thrown) {
        thrown = true;
        throw new RangeError("Invalid string length");
      }
      return (real as (...a: unknown[]) => string)(v, ...rest);
    }) as typeof JSON.stringify);
    expect(() => cm.send(frame)).not.toThrow();
    spy.mockRestore();
    expect(maxSent(ws())).toBeLessThanOrEqual(FRAME_CAP_BYTES);
    expect(reports(ws())).toHaveLength(1);
  });
});
