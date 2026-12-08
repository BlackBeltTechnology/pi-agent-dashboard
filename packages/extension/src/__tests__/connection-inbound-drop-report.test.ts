/**
 * Bridge-side reporting of inbound messages the bridge threw away.
 *
 * The drop sites' only prior record was a `console.error` written to
 * `/dev/null` whenever `keeperLog.capturePiOutput` is false (the default).
 *
 * Harness glue copied from `connection-inbound-pump.test.ts`.
 * See change: fix-spawn-correlation-ttl-coupling (test-plan E33, X5, X6, D6).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { connect, deferred, flush, MockWebSocket, reports } from "./helpers/connection-drop-report-harness.js";

describe("inbound drop reporting", () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("reports an overflow drop, routed by the bridge's OWN session id", async () => {
    const gate = deferred();
    const { cm, ws } = connect({
      maxInboundQueue: 1,
      onMessage: async (data: any) => {
        if (data.type === "park") await gate.promise;
      },
    });
    ws.simulateMessage({ type: "park" });
    await flush();
    ws.simulateMessage({ type: "send_prompt", id: "q0" });
    ws.simulateMessage({ type: "send_prompt", id: "over" });

    const sent = reports(ws);
    expect(sent).toHaveLength(1);
    expect(sent[0].sessionId).toBe("S_self");
    expect(sent[0].dropClass).toBe("queue_overflow");
    expect(sent[0].messageType).toBe("send_prompt");
    gate.resolve();
    await flush(30);
    cm.disconnect();
  });

  // E33 — 100 drops in one window yield at most 10 reports, and the suppression
  // count rides the next report the bound permits.
  it("bounds reports at 10 per session per 60s window and conveys suppression", async () => {
    const gate = deferred();
    const { cm, ws } = connect({
      maxInboundQueue: 1,
      onMessage: async (data: any) => {
        if (data.type === "park") await gate.promise;
      },
    });
    ws.simulateMessage({ type: "park" });
    await flush();
    ws.simulateMessage({ type: "send_prompt", id: "q0" });
    for (let i = 0; i < 100; i++) ws.simulateMessage({ type: "send_prompt", id: `over${i}` });

    expect(reports(ws)).toHaveLength(10);
    expect(reports(ws).every((r) => r.suppressed === undefined)).toBe(true);

    // Next window: the first report carries what the bound elided.
    vi.advanceTimersByTime(60_001);
    ws.simulateMessage({ type: "send_prompt", id: "after" });
    const after = reports(ws);
    expect(after).toHaveLength(11);
    expect(after[10].suppressed).toBe(90);

    gate.resolve();
    await flush(30);
    cm.disconnect();
  });

  // X5 — socket down at drop time: nothing sent, nothing queued for reconnect.
  it("sends nothing and buffers nothing when the socket is down", () => {
    const { cm, ws } = connect();
    ws.readyState = 3;
    cm.reportInboundDrop({ dropClass: "session_mismatch", droppedSessionId: "S_other" });
    expect(reports(ws)).toHaveLength(0);

    // Reconnecting must not flush a report that describes a past moment.
    const ws2 = MockWebSocket.instances[MockWebSocket.instances.length - 1]!;
    ws2.readyState = 1;
    ws2.simulateOpen();
    expect(reports(ws2)).toHaveLength(0);
    cm.disconnect();
  });

  // X6 — the socket closes between the liveness check and the send.
  it("does not buffer a report whose send throws mid-call", () => {
    const { cm, ws } = connect();
    ws.throwOnSend = true;
    expect(() =>
      cm.reportInboundDrop({ dropClass: "session_mismatch", droppedSessionId: "S_other" }),
    ).not.toThrow();
    ws.throwOnSend = false;
    // Nothing was retained to be flushed later.
    cm.send({ type: "heartbeat" });
    expect(reports(ws)).toHaveLength(0);
    cm.disconnect();
  });

  it("skips reporting before the bridge knows its own session id", () => {
    const { cm, ws } = connect({ getSessionId: () => undefined });
    cm.reportInboundDrop({ dropClass: "session_mismatch", droppedSessionId: "S_other" });
    expect(reports(ws)).toHaveLength(0);
    cm.disconnect();
  });

  // A ConnectionManager outlives a `new`/`fork`/`resume` session change, so the
  // rate-limit state must not carry across: the previous session's exhausted
  // budget would suppress the NEW session's reports, and its `suppressed` count
  // would ride a report naming a different session.
  it("resets the report budget when the routing session changes", () => {
    let sessionId = "S_first";
    const { cm, ws } = connect({ getSessionId: () => sessionId });

    for (let i = 0; i < 20; i++) {
      cm.reportInboundDrop({ dropClass: "session_mismatch", droppedSessionId: "x" });
    }
    expect(reports(ws)).toHaveLength(10);

    sessionId = "S_second";
    cm.reportInboundDrop({ dropClass: "session_mismatch", droppedSessionId: "y" });

    const after = reports(ws);
    expect(after).toHaveLength(11);
    expect(after[10].sessionId).toBe("S_second");
    // The first session's suppressed count must NOT ride the new session.
    expect(after[10].suppressed).toBeUndefined();
    cm.disconnect();
  });

  it("carries the dropped session id as payload, never as the routing field", () => {
    const { cm, ws } = connect();
    cm.reportInboundDrop({
      dropClass: "session_mismatch",
      messageType: "send_prompt",
      droppedSessionId: "S_other",
    });
    const [report] = reports(ws);
    expect(report.sessionId).toBe("S_self");
    expect(report.droppedSessionId).toBe("S_other");
    cm.disconnect();
  });
});
