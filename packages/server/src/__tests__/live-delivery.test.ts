/**
 * Per-socket live delivery policy (change: reduce-live-stream-bandwidth, D1–D4).
 * Fake timers; the gateway wiring is covered by `browser-gateway-live-delivery.test.ts`.
 */
import type { EventMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLiveDelivery, HOLD_WINDOW_MS, MAX_VISIBLE_TRANSCRIPTS } from "../pairing/live-delivery.js";

const X = "hidden";
const text = (t: string) => ({ role: "assistant", content: [{ type: "text", text: t }] });

function frame(seq: number, eventType: string, data: Record<string, unknown> = {}, sessionId = X): EventMessage {
  return { type: "event", sessionId, seq, event: { eventType, timestamp: seq, data } as DashboardEvent };
}
/** A streaming snapshot as pi emits it: the content twice. */
function snapshot(seq: number, sessionId = X, type = "text_delta"): EventMessage {
  const message = text(`t${seq}`);
  return frame(seq, "message_update", { message, assistantMessageEvent: { type, delta: "x", partial: message } }, sessionId);
}
function thinking(seq: number): EventMessage {
  const message = text("");
  return frame(seq, "message_update", {
    message,
    assistantMessageEvent: { type: "thinking_delta", delta: "hm", partial: message },
  });
}

function setup() {
  const out: Array<{ socket: object; frame: EventMessage }> = [];
  const delivery = createLiveDelivery<object>((socket, f) => {
    out.push({ socket, frame: f });
  });
  const ws = {};
  return { delivery, ws, out, seqs: () => out.map((o) => o.frame.seq) };
}

describe("live delivery", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("passes every frame through untouched for an undeclared socket", () => {
    const { delivery, ws, out } = setup();
    const f = snapshot(1);
    delivery.deliver(ws, f);
    delivery.deliver(ws, thinking(2));
    expect(out[0].frame).toBe(f);
    expect(out[1].frame).toEqual(thinking(2));
    expect(vi.getTimerCount()).toBe(0);
  });

  it("holds a burst and delivers only the latest, within the window of the first", () => {
    const { delivery, ws, out, seqs } = setup();
    delivery.declare(ws, []);
    for (let seq = 10; seq <= 40; seq++) {
      delivery.deliver(ws, snapshot(seq));
      vi.advanceTimersByTime(10);
    }
    expect(out).toEqual([]);
    vi.advanceTimersByTime(HOLD_WINDOW_MS - 310);
    expect(seqs()).toEqual([40]);
    expect(out[0].frame.coalescedFrom).toBe(10);
    expect(delivery.omittedSnapshots()).toBe(30);
    vi.advanceTimersByTime(HOLD_WINDOW_MS * 2);
    expect(out).toHaveLength(1);
  });

  it("does not restart the window: a continuous stream delivers about once per window", () => {
    const { delivery, ws, out } = setup();
    delivery.declare(ws, []);
    for (let t = 0; t < 10_000; t += 50) {
      delivery.deliver(ws, snapshot(1 + t / 50));
      vi.advanceTimersByTime(50);
    }
    expect(out.length).toBeGreaterThanOrEqual(4);
    expect(out.length).toBeLessThanOrEqual(5);
  });

  it("holds tool-call deltas too", () => {
    const { delivery, ws, out } = setup();
    delivery.declare(ws, []);
    delivery.deliver(ws, snapshot(1, X, "toolcall_delta"));
    expect(out).toEqual([]);
  });

  it("carries no coalescedFrom when nothing was omitted", () => {
    const { delivery, ws, out } = setup();
    delivery.declare(ws, []);
    delivery.deliver(ws, snapshot(7));
    vi.advanceTimersByTime(HOLD_WINDOW_MS);
    expect(out[0].frame).not.toHaveProperty("coalescedFrom");
    expect(delivery.omittedSnapshots()).toBe(0);
  });

  it("releases before any later event of the session, thinking included", () => {
    const { delivery, ws, seqs, out } = setup();
    delivery.declare(ws, []);
    delivery.deliver(ws, snapshot(1));
    delivery.deliver(ws, snapshot(2));
    delivery.deliver(ws, frame(3, "tool_execution_start"));
    expect(seqs()).toEqual([2, 3]);
    expect(out[0].frame.coalescedFrom).toBe(1);
    delivery.deliver(ws, snapshot(4));
    delivery.deliver(ws, thinking(5));
    expect(seqs()).toEqual([2, 3, 4, 5]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not release on another session's event", () => {
    const { delivery, ws, seqs } = setup();
    delivery.declare(ws, []);
    delivery.deliver(ws, snapshot(1));
    delivery.deliver(ws, frame(9, "tool_execution_start", {}, "other"));
    expect(seqs()).toEqual([9]);
  });

  it("release() is the barrier for frames that do not go through deliver()", () => {
    const { delivery, ws, seqs } = setup();
    delivery.declare(ws, []);
    delivery.deliver(ws, snapshot(1));
    delivery.release(ws, X);
    delivery.release(ws, X);
    expect(seqs()).toEqual([1]);
  });

  it("becoming visible releases at once; later snapshots pass immediately", () => {
    const { delivery, ws, seqs } = setup();
    delivery.declare(ws, []);
    delivery.deliver(ws, snapshot(1));
    delivery.declare(ws, [X]);
    expect(seqs()).toEqual([1]);
    delivery.deliver(ws, snapshot(2));
    expect(seqs()).toEqual([1, 2]);
  });

  it("discard and forget drop the held snapshot for good", () => {
    const { delivery, ws, out } = setup();
    delivery.declare(ws, []);
    delivery.deliver(ws, snapshot(1));
    delivery.discard(ws, X);
    delivery.deliver(ws, snapshot(2, "other"));
    delivery.forget(ws);
    vi.advanceTimersByTime(HOLD_WINDOW_MS * 2);
    expect(out).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps sockets independent", () => {
    const { delivery, ws, out } = setup();
    const other = {};
    delivery.declare(ws, []);
    delivery.deliver(ws, snapshot(1));
    delivery.deliver(other, snapshot(1));
    expect(out).toHaveLength(1);
    expect(out[0].socket).toBe(other);
  });

  it("slims message_update for a declared socket without touching the source event", () => {
    const { delivery, ws, out } = setup();
    delivery.declare(ws, [X]);
    const textFrame = snapshot(1);
    const thinkingFrame = thinking(2);
    delivery.deliver(ws, textFrame);
    delivery.deliver(ws, thinkingFrame);
    expect(out[0].frame.event.data).toEqual({ message: text("t1"), assistantMessageEvent: { type: "text_delta", delta: "x" } });
    expect(out[1].frame.event.data).toEqual({ assistantMessageEvent: { type: "thinking_delta", delta: "hm" } });
    expect(textFrame).toEqual(snapshot(1));
    expect(thinkingFrame).toEqual(thinking(2));
  });

  it("ignores a declaration that is not a list", () => {
    const { delivery, ws, out } = setup();
    for (const bad of [undefined, null, "a", 3, { 0: "a" }]) delivery.declare(ws, bad);
    delivery.deliver(ws, snapshot(1));
    expect(out[0].frame).toEqual(snapshot(1));
  });

  it("keeps strings only, and at most the first 64", () => {
    const { delivery, ws, seqs } = setup();
    const ids = Array.from({ length: MAX_VISIBLE_TRANSCRIPTS + 1 }, (_, i) => `s${i}`);
    delivery.declare(ws, [1, null, ...ids]);
    delivery.deliver(ws, snapshot(1, "s63"));
    delivery.deliver(ws, snapshot(2, "s64"));
    expect(seqs()).toEqual([1]);
  });
});
