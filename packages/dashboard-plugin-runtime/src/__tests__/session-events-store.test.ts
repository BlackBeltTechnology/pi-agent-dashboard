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
  DEFAULT_MAX_SESSION_EVENTS,
  getSessionEvents,
  publishSessionEvent,
  publishSessionEvents,
  seedSessionEventsIfEmpty,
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

  it("caches frozen snapshot across repeated reads until the next publish", () => {
    publishSessionEvent("s", text("one"));
    const first = getSessionEvents("s");
    const second = getSessionEvents("s");
    expect(first).toBe(second);
    expect(Object.isFrozen(first)).toBe(true);

    publishSessionEvent("s", text("two"));
    const third = getSessionEvents("s");
    expect(third).not.toBe(first);
    expect(third).toHaveLength(2);
  });

  it("caps stored events at DEFAULT_MAX_SESSION_EVENTS keeping the newest and clears cleanly", () => {
    const batch = Array.from({ length: DEFAULT_MAX_SESSION_EVENTS + 50 }, (_, i) => text(`m-${i}`));
    publishSessionEvents("s", batch);
    const snap = getSessionEvents("s");
    expect(snap).toHaveLength(DEFAULT_MAX_SESSION_EVENTS);
    expect((snap[0].data.message as { content: { text: string }[] }).content[0].text).toBe("m-50");
    expect((snap[snap.length - 1].data.message as { content: { text: string }[] }).content[0].text).toBe(
      `m-${DEFAULT_MAX_SESSION_EVENTS + 49}`,
    );

    publishSessionEvent("s", text("extra"));
    const afterSingle = getSessionEvents("s");
    expect(afterSingle).toHaveLength(DEFAULT_MAX_SESSION_EVENTS);
    expect((afterSingle[0].data.message as { content: { text: string }[] }).content[0].text).toBe("m-51");
    expect((afterSingle[afterSingle.length - 1].data.message as { content: { text: string }[] }).content[0].text).toBe(
      "extra",
    );

    clearSessionEvents("s");
    expect(getSessionEvents("s")).toHaveLength(0);
  });

  it("preserves non-streaming plugin state events in chronological order past DEFAULT_MAX_SESSION_EVENTS streaming events", () => {
    const goal = ev("goal_status", { status: "active" });
    const flow = ev("flow_run_snapshot", { runId: "r1" });
    const updates = Array.from({ length: DEFAULT_MAX_SESSION_EVENTS + 50 }, (_, i) => text(`u-${i}`));

    publishSessionEvents("s", [goal, flow, ...updates]);
    const snap = getSessionEvents("s");

    expect(snap[0]).toBe(goal);
    expect(snap[1]).toBe(flow);
    expect(snap).toHaveLength(DEFAULT_MAX_SESSION_EVENTS + 2);
    expect((snap[2].data.message as { content: { text: string }[] }).content[0].text).toBe("u-50");
    expect((snap[snap.length - 1].data.message as { content: { text: string }[] }).content[0].text).toBe(
      `u-${DEFAULT_MAX_SESSION_EVENTS + 49}`,
    );
  });

  it("does not let flow_assistant_text or flow_thinking_text evict flow_started, flow_agent_started, or flow_complete", () => {
    const started = ev("flow_started", { flowName: "build", runId: "run-1", steps: [] });
    const agentStarted = ev("flow_agent_started", { agentName: "worker", stepId: "s1" });
    const stream = Array.from({ length: DEFAULT_MAX_SESSION_EVENTS }, (_, i) =>
      i % 2 === 0
        ? ev("flow_assistant_text", { agentName: "worker", stepId: "s1", text: `chunk-${i}` })
        : ev("flow_thinking_text", { agentName: "worker", stepId: "s1", text: `think-${i}` }),
    );
    const complete = ev("flow_complete", { flowName: "build", status: "success" });

    publishSessionEvents("s", [started, agentStarted, ...stream, complete]);
    const snap = getSessionEvents("s");

    expect(snap[0]).toBe(started);
    expect(snap[1]).toBe(agentStarted);
    expect(snap[snap.length - 1]).toBe(complete);
    expect(snap).toHaveLength(DEFAULT_MAX_SESSION_EVENTS + 3);
  });

  it("preserves goal_status and flow_run_snapshot past DEFAULT_MAX_SESSION_EVENTS flow_assistant_text events", () => {
    const goal = ev("goal_status", { status: "active" });
    const snapshot = ev("flow_run_snapshot", { runId: "run-1", flowName: "build" });
    const texts = Array.from({ length: DEFAULT_MAX_SESSION_EVENTS }, (_, i) =>
      ev("flow_assistant_text", { agentName: "worker", stepId: "s1", text: `t-${i}` }),
    );

    publishSessionEvents("s", [goal, snapshot, ...texts]);
    const snap = getSessionEvents("s");

    expect(snap[0]).toBe(goal);
    expect(snap[1]).toBe(snapshot);
    expect(snap).toHaveLength(DEFAULT_MAX_SESSION_EVENTS + 2);
  });

  it("seedSessionEventsIfEmpty restores cached events when empty and skips when already populated", () => {
    const flow = ev("flow_started", { flowName: "build", runId: "r1", steps: [] });
    const live = ev("message_start", { message: { role: "assistant", content: [] } });
    const listener = vi.fn();
    subscribeSessionEvents("s", listener);

    expect(seedSessionEventsIfEmpty("s", [])).toBe(false);
    expect(listener).not.toHaveBeenCalled();

    expect(seedSessionEventsIfEmpty("s", [flow])).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getSessionEvents("s")).toEqual([flow]);

    // Must not duplicate or reorder once events are already present.
    expect(seedSessionEventsIfEmpty("s", [flow])).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getSessionEvents("s")).toEqual([flow]);

    // Subsequent live event appends cleanly after the seeded prefix.
    publishSessionEvent("s", live);
    expect(getSessionEvents("s")).toEqual([flow, live]);
  });
});
