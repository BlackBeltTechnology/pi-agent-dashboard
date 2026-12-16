import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { createInitialState, reduceEvent } from "../chat/event-reducer.js";
import { rehydrateSession } from "../replay/rehydrate-session.js";
import { type CachedEvent, createReplayCache } from "../replay/replay-cache.js";
import { createReplayPersister } from "../replay/replay-persist.js";

function userMsg(seq: number, text: string): CachedEvent {
  return {
    seq,
    event: {
      sessionId: "s",
      eventType: "message_start",
      timestamp: seq,
      data: { message: { role: "user", content: text } },
    } as unknown as DashboardEvent,
  };
}

const KEY = "a:8000";

describe("rehydrateSession", () => {
  let factory: IDBFactory;
  beforeEach(() => {
    factory = new IDBFactory();
  });

  it("returns lastSeq = persistedMaxSeq and re-reduces state from the cached events", async () => {
    const cache = createReplayCache({ factory });
    await cache.put("s1", { maxSeq: 7, payload: [userMsg(5, "hello"), userMsg(7, "world")] }, KEY);

    const result = await rehydrateSession("s1", cache, KEY);
    expect(result).not.toBeNull();
    expect(result?.lastSeq).toBe(7);
    expect(result?.events.map((e) => e.seq)).toEqual([5, 7]);
    // Re-reduced state carries the cached user messages (not an empty chat).
    expect(result?.state.messages.length).toBeGreaterThan(0);
  });

  it("returns null when the session has no cache entry", async () => {
    const cache = createReplayCache({ factory });
    expect(await rehydrateSession("missing", cache, KEY)).toBeNull();
  });

  // --- Server-scoped entries (change: purge-replay-cache-on-reset-paths) ---

  it("does not serve an entry written by a different server (test-plan #F6)", async () => {
    const cache = createReplayCache({ factory });
    await cache.put("s1", { maxSeq: 7, payload: [userMsg(5, "server A only")] }, "a:8000");

    // Same session id on a DIFFERENT server: the entry must not be rehydrated,
    // so the caller degrades to a full replay (lastSeq: 0).
    expect(await rehydrateSession("s1", cache, "b:8000")).toBeNull();
  });

  it("still delta-replays after switching back to the original server (test-plan #F5)", async () => {
    const cache = createReplayCache({ factory });
    await cache.put("s1", { maxSeq: 7, payload: [userMsg(5, "hi"), userMsg(7, "there")] }, "a:8000");

    // Away on server B: miss, and the entry is NOT destroyed by the miss.
    expect(await rehydrateSession("s1", cache, "b:8000")).toBeNull();

    // Back on server A: the entry is still there and still delta-replays.
    const back = await rehydrateSession("s1", cache, "a:8000");
    expect(back).not.toBeNull();
    expect(back?.lastSeq).toBe(7);
    expect(back?.events.map((e) => e.seq)).toEqual([5, 7]);
  });

  // --- Collapsed live buffer (change: bound-client-session-memory, test-plan #E15) ---

  it("rebuilds the same chat from a buffer collapsed at message end (test-plan #E15)", async () => {
    const cache = createReplayCache({ factory });
    const p = createReplayPersister(cache, 0, () => KEY);
    const assistant = (content: unknown[]) => ({ role: "assistant", content });
    const text = (t: string) => ({ message: assistant([{ type: "text", text: t }]) });
    const raw: DashboardEvent[] = [
      { eventType: "message_start", timestamp: 1, data: { message: { role: "user", content: "go" } } },
      { eventType: "message_start", timestamp: 2, data: { message: assistant([]) } },
      { eventType: "message_update", timestamp: 3, data: text("Let") },
      { eventType: "message_update", timestamp: 4, data: text("Let me") },
      { eventType: "tool_execution_start", timestamp: 5, data: { toolCallId: "c1", toolName: "read", args: {} } },
      { eventType: "tool_execution_end", timestamp: 6, data: { toolCallId: "c1", toolName: "read", result: "ok" } },
      { eventType: "message_update", timestamp: 7, data: text("Done") },
      { eventType: "message_update", timestamp: 8, data: text("Done.") },
      // Contentless end: the reducer falls back to the streamed text.
      { eventType: "message_end", timestamp: 9, data: { message: { role: "assistant" } } },
    ];
    p.seed("s1", [{ seq: 1, event: raw[0] }]);
    for (let i = 1; i < raw.length; i++) p.record("s1", [{ seq: i + 1, event: raw[i] }], "live");
    await p.flush("s1");

    const result = await rehydrateSession("s1", cache, KEY);
    expect(result?.events.length).toBeLessThan(raw.length);
    expect(result?.lastSeq).toBe(raw.length);
    const expected = raw.reduce((s, e) => reduceEvent(s, e), createInitialState());
    expect(result?.state).toEqual(expected);
  });
});
