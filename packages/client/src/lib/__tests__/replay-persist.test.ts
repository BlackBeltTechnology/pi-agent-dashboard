import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type CachedEvent, createReplayCache, type ReplayCache } from "../replay/replay-cache.js";
import { createReplayPersister } from "../replay/replay-persist.js";

/** Server key for these tests; the persister reads it at flush time. */
const KEY = "a:8000";

function evt(seq: number): CachedEvent {
  return {
    seq,
    event: { sessionId: "s", eventType: "message_end", timestamp: seq, data: {} } as unknown as DashboardEvent,
  };
}

/** Spy wrapper so provenance tests can assert on put/delete CALLS, not just
 *  the resulting store state (D2: a skip must never issue a delete). */
function spyCache(inner: ReplayCache) {
  const put = vi.fn(inner.put);
  const del = vi.fn(inner.delete);
  const cache: ReplayCache = { get: inner.get, put, delete: del };
  return { cache, put, del };
}

describe("replay-persist", () => {
  let factory: IDBFactory;
  beforeEach(() => {
    factory = new IDBFactory();
  });

  it("records events and flushes the buffer to the cache with the right maxSeq", async () => {
    const cache = createReplayCache({ factory });
    const p = createReplayPersister(cache, 0, () => KEY);
    p.record("s1", [evt(1), evt(2)], "replay");
    p.record("s1", [evt(3)], "live");
    await p.flush("s1");

    const hit = await cache.get("s1", KEY);
    expect(hit?.maxSeq).toBe(3);
    expect(hit?.payload.map((e) => e.seq)).toEqual([1, 2, 3]);
  });

  it("dedups events already in the buffer by seq", async () => {
    const cache = createReplayCache({ factory });
    const p = createReplayPersister(cache, 0, () => KEY);
    p.record("s1", [evt(1), evt(2)], "replay");
    p.record("s1", [evt(2), evt(3)], "replay"); // seq 2 is a duplicate
    await p.flush("s1");
    expect((await cache.get("s1", KEY))?.payload.map((e) => e.seq)).toEqual([1, 2, 3]);
  });

  it("seed replaces the buffer wholesale", async () => {
    const cache = createReplayCache({ factory });
    const p = createReplayPersister(cache, 0, () => KEY);
    p.record("s1", [evt(1), evt(2), evt(3)], "replay");
    p.seed("s1", [evt(10)]);
    await p.flush("s1");
    expect((await cache.get("s1", KEY))?.payload.map((e) => e.seq)).toEqual([10]);
  });

  it("drop clears the buffer and deletes the persisted entry", async () => {
    const cache = createReplayCache({ factory });
    const p = createReplayPersister(cache, 0, () => KEY);
    p.record("s1", [evt(1)], "replay");
    await p.flush("s1");
    expect(await cache.get("s1", KEY)).not.toBeNull();

    await p.drop("s1");
    // Buffer cleared: a later flush writes nothing back.
    await p.flush("s1");
    expect(await cache.get("s1", KEY)).toBeNull();
  });

  // --- Provenance (change: fix-replay-cache-partial-payload-cursor) ---

  it("never persists a broadcast-only buffer (test-plan #E1)", async () => {
    const { cache, put } = spyCache(createReplayCache({ factory }));
    const p = createReplayPersister(cache, 0, () => KEY);
    p.record("X", [evt(250)], "live");
    await p.flush("X");

    expect(put).not.toHaveBeenCalled();
    expect(await cache.get("X", KEY)).toBeNull();
  });

  it("persists a seeded buffer (test-plan #E2)", async () => {
    const { cache, put } = spyCache(createReplayCache({ factory }));
    const p = createReplayPersister(cache, 0, () => KEY);
    p.seed("X", [evt(1), evt(2), evt(3)]);
    await p.flush("X");

    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0]?.[1]).toMatchObject({ maxSeq: 3 });
    expect(put.mock.calls[0]?.[1].payload).toHaveLength(3);
  });

  it("persists a cold replay that starts past seq 1 (test-plan #E3)", async () => {
    const { cache, put } = spyCache(createReplayCache({ factory }));
    const p = createReplayPersister(cache, 0, () => KEY);
    p.record("X", [evt(5), evt(6)], "replay");
    await p.flush("X");

    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0]?.[1]).toMatchObject({ maxSeq: 6 });
  });

  it("keeps live appends onto a descended buffer persistable (test-plan #E4)", async () => {
    const { cache, put } = spyCache(createReplayCache({ factory }));
    const p = createReplayPersister(cache, 0, () => KEY);
    p.record("X", [evt(5), evt(6)], "replay");
    await p.flush("X");
    put.mockClear();

    p.record("X", [evt(7)], "live");
    await p.flush("X");
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0]?.[1]).toMatchObject({ maxSeq: 7 });
  });

  it("treats the just-contiguous live boundary as no gap (test-plan #E5)", async () => {
    const { cache, put } = spyCache(createReplayCache({ factory }));
    const p = createReplayPersister(cache, 0, () => KEY);
    p.seed("X", [evt(9), evt(10)]);
    await p.flush("X");
    put.mockClear();

    p.record("X", [evt(11)], "live");
    await p.flush("X");
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0]?.[1]).toMatchObject({ maxSeq: 11 });
  });

  it("voids the cursor when a live frame is lost (test-plan #E6)", async () => {
    const { cache, put, del } = spyCache(createReplayCache({ factory }));
    const p = createReplayPersister(cache, 0, () => KEY);
    p.seed("X", [evt(9), evt(10)]);
    await p.flush("X");
    put.mockClear();

    p.record("X", [evt(12)], "live"); // 11 never arrived
    await p.flush("X");
    expect(put).not.toHaveBeenCalled();
    expect(del).not.toHaveBeenCalled();
  });

  // Declared omission. See change: reduce-live-stream-bandwidth (D3).
  it.each([
    { name: "a declared omission keeps the cursor", coalescedFrom: 11, kept: true },
    { name: "an omission that overlaps the buffer keeps the cursor", coalescedFrom: 9, kept: true },
    { name: "loss before a declared omission still voids it", coalescedFrom: 12, kept: false },
  ])("$name", async ({ coalescedFrom, kept }) => {
    const { cache, put } = spyCache(createReplayCache({ factory }));
    const p = createReplayPersister(cache, 0, () => KEY);
    p.seed("X", [evt(9), evt(10)]);
    p.record("X", [{ ...evt(14), coalescedFrom }], "live");
    await p.flush("X");
    if (!kept) {
      expect(put).not.toHaveBeenCalled();
      return;
    }
    // The wire field is not persisted.
    expect(put).toHaveBeenCalledWith("X", { maxSeq: 14, payload: [evt(9), evt(10), evt(14)] }, KEY);
  });

  it("restores provenance when a voided buffer is re-seeded (test-plan #E7)", async () => {
    const { cache, put } = spyCache(createReplayCache({ factory }));
    const p = createReplayPersister(cache, 0, () => KEY);
    p.seed("X", [evt(9), evt(10)]);
    await p.flush("X");
    p.record("X", [evt(12)], "live"); // voids provenance
    await p.flush("X");
    put.mockClear();

    p.seed("X", [evt(1), evt(2), evt(3)]);
    await p.flush("X");
    expect(put).toHaveBeenCalledTimes(1);
  });

  it("tolerates gaps on the replay path (compaction) (test-plan #E8)", async () => {
    const { cache, put } = spyCache(createReplayCache({ factory }));
    const p = createReplayPersister(cache, 0, () => KEY);
    p.record("X", [evt(3), evt(7), evt(9)], "replay");
    await p.flush("X");

    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0]?.[1]).toMatchObject({ maxSeq: 9 });
  });

  it("does not destroy a sibling tab's entry from a broadcast observer (test-plan #X1)", async () => {
    const inner = createReplayCache({ factory });
    // Tab 1: a legitimately descended entry.
    const p1 = createReplayPersister(inner, 0, () => KEY);
    p1.seed("X", [evt(199), evt(200)]);
    await p1.flush("X");
    expect((await inner.get("X", KEY))?.maxSeq).toBe(200);

    // Tab 2: only ever saw a broadcast for X.
    const { cache, del } = spyCache(inner);
    const p2 = createReplayPersister(cache, 0, () => KEY);
    p2.record("X", [evt(500)], "live");
    await p2.flush("X");

    expect(del).not.toHaveBeenCalled();
    expect((await inner.get("X", KEY))?.maxSeq).toBe(200);
  });

  it("does not let a replay batch re-authorize a live-contaminated buffer", async () => {
    const { cache, put } = spyCache(createReplayCache({ factory }));
    const p = createReplayPersister(cache, 0, () => KEY);
    // A stray broadcast lands first.
    p.record("X", [evt(250)], "live");
    // A compacted replay of 5..250 then arrives: every row is <= the buffered
    // max, so the dedup drops them all and the buffer is STILL just the stray
    // row. Marking it descended here would persist the original poison.
    p.record("X", [evt(5), evt(120), evt(250)], "replay");
    await p.flush("X");

    expect(put).not.toHaveBeenCalled();
  });

  // A deferred, projected subagent end (gateway back-pressure) is a cut copy:
  // never cached, and the seq hole it leaves contaminates the buffer so the
  // next load fully replays the real end. See change: fix-background-subagent-ghost-rows (#F11).
  it("never caches a deferred projected end; the hole contaminates the buffer (#F11)", async () => {
    const { cache, put } = spyCache(createReplayCache({ factory }));
    const p = createReplayPersister(cache, 0, () => KEY);
    p.record("X", Array.from({ length: 10 }, (_, i) => evt(i + 1)), "replay");
    const projected: CachedEvent = {
      seq: 11,
      event: {
        sessionId: "X",
        eventType: "subagent_completed",
        timestamp: 11,
        data: { id: "A", deferredProjection: true },
      } as unknown as DashboardEvent,
    };
    p.record("X", [projected], "live");
    p.record("X", [evt(12)], "live");
    await p.flush("X");

    // Contaminated: nothing persisted, so the projected copy can never be read back.
    expect(put).not.toHaveBeenCalled();
    // Non-vacuity: a wholesale seed restores provenance and the buffer it
    // persists never held seq 11.
    p.seed("X", [evt(1)]);
    await p.flush("X");
    expect(put).toHaveBeenCalledTimes(1);
  });

  it("buffers the projected end's seq gap only — a plain live 11 is kept (#F11 control)", async () => {
    const { cache, put } = spyCache(createReplayCache({ factory }));
    const p = createReplayPersister(cache, 0, () => KEY);
    p.record("X", Array.from({ length: 10 }, (_, i) => evt(i + 1)), "replay");
    p.record("X", [evt(11)], "live");
    p.record("X", [evt(12)], "live");
    await p.flush("X");
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0][1].payload.map((e: CachedEvent) => e.seq)).toContain(11);
  });

  it("does not let a replay batch restore provenance across a live gap", async () => {
    const { cache, put } = spyCache(createReplayCache({ factory }));
    const p = createReplayPersister(cache, 0, () => KEY);
    p.seed("X", [evt(9), evt(10)]);
    p.record("X", [evt(12)], "live"); // 11 lost → provenance voided
    // Appending above the hole must not make the gapped buffer persistable;
    // only a wholesale seed() can restore it.
    p.record("X", [evt(13)], "replay");
    await p.flush("X");

    expect(put).not.toHaveBeenCalled();
  });

  it("stays silent on non-descended flushes (test-plan #X2)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const cache = createReplayCache({ factory });
      const p = createReplayPersister(cache, 0, () => KEY);
      for (const id of ["a", "b", "c", "d", "e"]) p.record(id, [evt(42)], "live");
      await Promise.all(["a", "b", "c", "d", "e"].map((id) => p.flush(id)));

      expect(warn).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
      error.mockRestore();
    }
  });

  // --- Server-scoped attribution (change: purge-replay-cache-on-reset-paths) ---

  it("stamps the flush-time server key, not the record-time one (test-plan #F8)", async () => {
    const { cache, put } = spyCache(createReplayCache({ factory }));
    let key = "a:8000";
    const p = createReplayPersister(cache, 0, () => key);

    p.seed("X", [evt(1), evt(2)]);
    // Server switch happens before the debounce fires.
    key = "b:8000";
    await p.flush("X");

    // Attribution is ALWAYS the key current at flush time. This is the accepted
    // bound from design D4: a late straggler can produce wrong *content*, but
    // never wrong *attribution* that could be served to another server later.
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0]?.[2]).toBe("b:8000");
  });

  it("resetBuffers discards previous-server buffers so they cannot be re-attributed (test-plan #F4)", async () => {
    const { cache, put, del } = spyCache(createReplayCache({ factory }));
    let key = "a:8000";
    const p = createReplayPersister(cache, 0, () => key);

    // Descended buffers accumulated against server A, not yet flushed.
    p.seed("s1", [evt(1), evt(2)]);
    p.seed("s2", [evt(7)]);

    // Server switch: in-memory buffers are dropped, key flips to B.
    p.resetBuffers();
    key = "b:8000";

    await p.flush("s1");
    await p.flush("s2");

    // Nothing from server A may be persisted under server B's identity.
    expect(put).not.toHaveBeenCalled();
    // And a reset is not an invalidation: a sibling tab's entries survive.
    expect(del).not.toHaveBeenCalled();
  });

  it("resetBuffers cancels pending debounce timers (test-plan #F4)", async () => {
    vi.useFakeTimers();
    try {
      const { cache, put } = spyCache(createReplayCache({ factory }));
      const p = createReplayPersister(cache, 50, () => "a:8000");
      p.seed("s1", [evt(1)]); // schedules a debounced flush

      p.resetBuffers();
      await vi.advanceTimersByTimeAsync(200);

      // A surviving timer would re-persist the discarded buffer after the switch.
      expect(put).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("resetBuffers clears provenance so a post-switch live straggler is unpersistable (test-plan #F4)", async () => {
    const { cache, put } = spyCache(createReplayCache({ factory }));
    let key = "a:8000";
    const p = createReplayPersister(cache, 0, () => key);

    p.seed("s1", [evt(1), evt(2)]); // descended against A
    p.resetBuffers();
    key = "b:8000";

    // A late frame from the old socket, arriving before any server-B replay.
    p.record("s1", [evt(3)], "live");
    await p.flush("s1");

    expect(put).not.toHaveBeenCalled();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });
});

/**
 * Snapshot-run collapse at each assistant message end (change:
 * bound-client-session-memory, design D2; test-plan E10–E14, X1, X2).
 */
describe("replay-persist — collapse at message end", () => {
  let factory: IDBFactory;
  beforeEach(() => {
    factory = new IDBFactory();
  });

  const ce = (seq: number, eventType: string, data: Record<string, unknown> = {}): CachedEvent => ({
    seq,
    event: { eventType, timestamp: seq, data } as DashboardEvent,
  });
  const start = (seq: number) => ce(seq, "message_start", { message: { role: "assistant", content: [] } });
  const text = (seq: number, t = `t${seq}`) =>
    ce(seq, "message_update", { message: { role: "assistant", content: [{ type: "text", text: t }] } });
  const end = (seq: number, role = "assistant") =>
    ce(seq, "message_end", { message: { role, content: [{ type: "text", text: "final" }] } });
  const range = (from: number, n: number, f: (seq: number) => CachedEvent) =>
    Array.from({ length: n }, (_, i) => f(from + i));

  async function persisted(cache: ReplayCache, sid: string) {
    return (await cache.get(sid, KEY))?.payload.map((e) => e.seq);
  }

  it("E10: a live message_end collapses a descended buffer; maxSeq unchanged", async () => {
    const cache = createReplayCache({ factory });
    const p = createReplayPersister(cache, 0, () => KEY);
    p.record("s", [start(1), ...range(2, 500, text)], "replay");
    p.record("s", [end(502)], "live");
    await p.flush("s");
    const hit = await cache.get("s", KEY);
    expect(hit?.payload.map((e) => e.seq)).toEqual([1, 501, 502]);
    expect(hit?.maxSeq).toBe(502);
  });

  it("E11: a message end from a delta replay collapses live updates recorded earlier", async () => {
    const cache = createReplayCache({ factory });
    const p = createReplayPersister(cache, 0, () => KEY);
    p.seed("s", [start(1)]);
    p.record("s", range(2, 300, text), "live");
    p.record("s", [end(302)], "replay");
    await p.flush("s");
    expect(await persisted(cache, "s")).toEqual([1, 301, 302]);
  });

  it("E12: one replay batch with two finalised messages collapses both", async () => {
    const cache = createReplayCache({ factory });
    const p = createReplayPersister(cache, 0, () => KEY);
    p.record("s", [...range(1, 5, text), end(6), ...range(7, 5, text), end(12)], "replay");
    await p.flush("s");
    expect(await persisted(cache, "s")).toEqual([5, 6, 11, 12]);
  });

  it("E13: a still-streaming message is untouched by unrelated events", async () => {
    const cache = createReplayCache({ factory });
    const p = createReplayPersister(cache, 0, () => KEY);
    p.record("s", range(1, 50, text), "replay");
    p.record("s", [ce(51, "tool_execution_update", { toolCallId: "c" })], "live");
    p.record("s", [end(52, "toolResult")], "live");
    await p.flush("s");
    expect(await persisted(cache, "s")).toEqual(Array.from({ length: 52 }, (_, i) => i + 1));
  });

  it("E14: seed() is not collapsed", async () => {
    const cache = createReplayCache({ factory });
    const p = createReplayPersister(cache, 0, () => KEY);
    const payload = [start(1), text(2), text(3), text(4), end(5)];
    p.seed("s", payload);
    await p.flush("s");
    expect((await cache.get("s", KEY))?.payload).toEqual(payload);
  });

  it("X1: collapsing does not mask a live gap", async () => {
    const { cache, put } = spyCache(createReplayCache({ factory }));
    const p = createReplayPersister(cache, 0, () => KEY);
    p.seed("s", [start(1), text(2)]);
    await p.flush("s");
    put.mockClear();
    p.record("s", [text(4)], "live"); // seq 3 dropped
    p.record("s", [end(5)], "live"); // collapses 2 and 4 → no visible hole
    await p.flush("s");
    expect(put).not.toHaveBeenCalled();
  });

  it("X2: a contaminated buffer stays contaminated after a collapse; seed() restores it", async () => {
    const { cache, put } = spyCache(createReplayCache({ factory }));
    const p = createReplayPersister(cache, 0, () => KEY);
    p.record("s", [text(1), text(2), text(3)], "live");
    p.record("s", [end(4)], "live");
    await p.flush("s");
    expect(put).not.toHaveBeenCalled();
    p.seed("s", [start(1), text(2), end(3)]);
    await p.flush("s");
    expect(put).toHaveBeenCalledTimes(1);
  });
});

describe("replay-persist — stored max seq (reduce-client-per-event-cost D1)", () => {
  /** An event whose `seq` reads are counted. */
  function counted(seq: number, onRead: () => void): CachedEvent {
    const { event } = evt(seq);
    return {
      get seq() {
        onRead();
        return seq;
      },
      event,
    };
  }

  it("recording one event reads no seq of already buffered events", () => {
    const p = createReplayPersister(createReplayCache({ factory: new IDBFactory() }), 60_000, () => KEY);
    let reads = 0;
    const onRead = () => {
      reads++;
    };
    p.record("s1", [1, 2, 3, 4, 5].map((n) => counted(n, onRead)), "replay");
    reads = 0;
    p.record("s1", [evt(6)], "live");
    expect(reads).toBe(0);
    p.resetBuffers();
  });

  it("an unordered seed keeps dedup and the persisted maxSeq correct", async () => {
    const { cache, put } = spyCache(createReplayCache({ factory: new IDBFactory() }));
    const p = createReplayPersister(cache, 60_000, () => KEY);
    p.seed("s1", [evt(3), evt(7), evt(5)]);
    await p.flush("s1");
    expect(put.mock.calls[0][1].maxSeq).toBe(7);

    p.record("s1", [evt(6), evt(7), evt(8)], "live");
    await p.flush("s1");
    expect(put.mock.calls[1][1].maxSeq).toBe(8);
    expect(put.mock.calls[1][1].payload.map((e) => e.seq)).toEqual([3, 7, 5, 8]);
  });

  it.each(["drop", "resetBuffers"] as const)("%s clears the stored max, so a restarted sequence is recorded", async (clear) => {
    const { cache, put } = spyCache(createReplayCache({ factory: new IDBFactory() }));
    const p = createReplayPersister(cache, 60_000, () => KEY);
    p.seed("s1", [evt(50)]);
    if (clear === "drop") await p.drop("s1");
    else p.resetBuffers();
    p.record("s1", [evt(1), evt(2)], "replay");
    await p.flush("s1");
    expect(put.mock.calls[0][1].maxSeq).toBe(2);
    expect(put.mock.calls[0][1].payload.map((e) => e.seq)).toEqual([1, 2]);
  });

  it("drops over-cap buffer, deletes cache, and stops recording until seed()", async () => {
    const { cache, put, del } = spyCache(createReplayCache({ factory: new IDBFactory() }));
    const p = createReplayPersister(cache, 0, () => KEY, 200);
    p.record("s1", [evt(1)], "replay");
    await p.flush("s1");
    expect(put).toHaveBeenCalledTimes(1);
    put.mockClear();

    const bigEvent: CachedEvent = {
      seq: 2,
      event: {
        sessionId: "s1",
        eventType: "message_end",
        timestamp: 2,
        data: { text: "x".repeat(300) },
      } as unknown as DashboardEvent,
    };
    p.record("s1", [bigEvent], "live");
    expect(del).toHaveBeenCalledWith("s1");

    // Subsequent small live events are ignored while unpersistable.
    p.record("s1", [evt(3)], "live");
    await p.flush("s1");
    expect(put).not.toHaveBeenCalled();

    // A fresh seed() within the cap restores recording.
    p.seed("s1", [evt(4)]);
    await p.flush("s1");
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0][1].maxSeq).toBe(4);
  });

  it("abandon() stops recording without deleting IndexedDB until seed()", async () => {
    const { cache, put, del } = spyCache(createReplayCache({ factory: new IDBFactory() }));
    const p = createReplayPersister(cache, 0, () => KEY);
    p.seed("s1", [evt(1)]);
    await p.flush("s1");
    put.mockClear();

    p.abandon("s1");
    expect(del).not.toHaveBeenCalled();

    p.record("s1", [evt(2)], "live");
    await p.flush("s1");
    expect(put).not.toHaveBeenCalled();
    expect(await cache.get("s1", KEY)).not.toBeNull();

    p.seed("s1", [evt(3)]);
    await p.flush("s1");
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0][1].maxSeq).toBe(3);
  });

  it("release() flushes a persistable buffer and frees memory without deleting IndexedDB", async () => {
    const { cache, put, del } = spyCache(createReplayCache({ factory: new IDBFactory() }));
    const p = createReplayPersister(cache, 60_000, () => KEY);
    p.record("s1", [evt(1), evt(2)], "replay");

    await p.release("s1");
    expect(put).toHaveBeenCalledTimes(1);
    expect(del).not.toHaveBeenCalled();
    expect((await cache.get("s1", KEY))?.maxSeq).toBe(2);

    // Memory buffer is freed: a subsequent flush writes nothing more.
    put.mockClear();
    await p.flush("s1");
    expect(put).not.toHaveBeenCalled();
  });

  it("over-cap record('live') on a non-descended buffer abandons without deleting IndexedDB", async () => {
    const { cache, del } = spyCache(createReplayCache({ factory: new IDBFactory() }));
    await cache.put("s1", { maxSeq: 1, payload: [evt(1)] }, KEY);
    const p = createReplayPersister(cache, 0, () => KEY, 200);

    const bigLiveEvent: CachedEvent = {
      seq: 2,
      event: {
        sessionId: "s1",
        eventType: "message_end",
        timestamp: 2,
        data: { text: "x".repeat(300) },
      } as unknown as DashboardEvent,
    };
    p.record("s1", [bigLiveEvent], "live");

    expect(del).not.toHaveBeenCalled();
    expect((await cache.get("s1", KEY))?.maxSeq).toBe(1);
  });
});
