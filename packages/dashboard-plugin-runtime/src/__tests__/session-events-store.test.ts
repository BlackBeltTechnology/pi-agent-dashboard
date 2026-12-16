/**
 * Per-session plugin event store: append + collapse of superseded assistant
 * text snapshots at each message end (change: bound-client-session-memory,
 * design D2; test-plan E16–E19).
 */
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetSessionEventsStoreForTests,
  clearSessionEvents,
  getSessionEvents,
  publishSessionEvent,
  publishSessionEvents,
  subscribeSessionEvents,
} from "../session-events-store.js";

let ts = 0;
const ev = (eventType: string, data: Record<string, unknown> = {}): DashboardEvent => ({
  eventType,
  timestamp: ++ts,
  data,
});
const start = () => ev("message_start", { message: { role: "assistant", content: [] } });
const text = (t: string) => ev("message_update", { message: { role: "assistant", content: [{ type: "text", text: t }] } });
const thinking = (type: string) => ev("message_update", { assistantMessageEvent: { type, delta: "x" } });
const end = () => ev("message_end", { message: { role: "assistant", content: [{ type: "text", text: "done" }] } });

describe("session-events-store", () => {
  beforeEach(() => {
    __resetSessionEventsStoreForTests();
  });

  it("E16: a non-end publish appends with one notify", () => {
    const [e1, e2, e3] = [start(), text("a"), text("ab")];
    publishSessionEvents("s", [e1, e2]);
    const cb = vi.fn();
    subscribeSessionEvents("s", cb);
    publishSessionEvent("s", e3);
    expect(getSessionEvents("s")).toEqual([e1, e2, e3]);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("E17: publishing a message end collapses that message once", () => {
    const s = start();
    const texts = Array.from({ length: 20 }, (_, i) => text("x".repeat(i + 1)));
    const thinks = [thinking("thinking_start"), thinking("thinking_delta"), thinking("thinking_end")];
    // Thinking interleaved before the last text snapshot.
    publishSessionEvents("s", [s, ...texts.slice(0, 19), ...thinks, texts[19]]);
    const before = getSessionEvents("s");
    const cb = vi.fn();
    subscribeSessionEvents("s", cb);
    const e = end();
    publishSessionEvent("s", e);
    const after = getSessionEvents("s");
    expect(after).toEqual([s, ...thinks, texts[19], e]);
    expect(after).not.toBe(before);
    expect(Object.isFrozen(after)).toBe(true);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("E18a: a batch carrying the end collapses earlier live updates with one notify", () => {
    const s = start();
    const live = [text("a"), text("ab"), text("abc")];
    publishSessionEvent("s", s);
    for (const u of live) publishSessionEvent("s", u);
    const cb = vi.fn();
    subscribeSessionEvents("s", cb);
    const e = end();
    publishSessionEvents("s", [text("abcd"), e]);
    const after = getSessionEvents("s");
    expect(after.map((x) => x.eventType)).toEqual(["message_start", "message_update", "message_end"]);
    expect((after[1].data.message as { content: { text: string }[] }).content[0].text).toBe("abcd");
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("E18b: an empty batch keeps the reference and does not notify", () => {
    publishSessionEvents("s", [start(), text("a")]);
    const before = getSessionEvents("s");
    const cb = vi.fn();
    subscribeSessionEvents("s", cb);
    publishSessionEvents("s", []);
    expect(getSessionEvents("s")).toBe(before);
    expect(cb).not.toHaveBeenCalled();
  });

  it("E19: clear after a collapse returns the empty array; the next publish appends from empty", () => {
    publishSessionEvents("s", [start(), text("a"), text("ab"), end()]);
    expect(getSessionEvents("s")).toHaveLength(3);
    const empty = getSessionEvents("other");
    clearSessionEvents("s");
    expect(getSessionEvents("s")).toBe(empty);
    const next = text("fresh");
    publishSessionEvent("s", next);
    expect(getSessionEvents("s")).toEqual([next]);
  });
});
