import { getSessionEvents } from "@blackbelt-technology/dashboard-plugin-runtime";
import { clearSessionEvents } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import type { ServerToBrowserMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { act, renderHook } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createReplayCache } from "../../lib/replay/replay-cache.js";
import { createReplayPersister } from "../../lib/replay/replay-persist.js";
import { type MessageHandlerSetters, useMessageHandler } from "../useMessageHandler.js";

function noopSetters(): MessageHandlerSetters {
  return new Proxy({}, { get: () => vi.fn() }) as unknown as MessageHandlerSetters;
}

function liveEvent(sessionId: string, seq: number): Extract<ServerToBrowserMessage, { type: "event" }> {
  return {
    type: "event",
    sessionId,
    seq,
    event: { sessionId, eventType: "message_end", timestamp: seq, data: {} } as unknown as DashboardEvent,
  };
}

const KEY = "a:8000";

describe("useMessageHandler — Strategy A replay-cache invalidation", () => {
  let factory: IDBFactory;
  beforeEach(() => {
    factory = new IDBFactory();
  });

  it("session_state_reset purges the persisted cache entry", async () => {
    const cache = createReplayCache({ factory });
    const persister = createReplayPersister(cache, 0, () => KEY);

    const { result } = renderHook(() => {
      const maxSeqMapRef = useRef(new Map<string, number>());
      const deps: any = {
        send: vi.fn(),
        navigate: vi.fn(),
        clearSpawningCwd: vi.fn(),
        spawningCwdsRef: useRef(new Set<string>()),
        subscribedRef: useRef(new Set<string>()),
        pendingTerminalCwdRef: useRef(null),
        lastCreatedTerminalIdRef: useRef(null),
        maxSeqMapRef,
        selectedSessionIdRef: useRef(undefined),
        pendingSpawnsRef: useRef(new Map()),
        loadingHistoryTimersRef: useRef(new Map()),
        replayInFlightTimersRef: useRef(new Map()),
        replayPersister: persister,
      };
      return useMessageHandler(noopSetters(), deps);
    });

    const handle = result.current;
    // A replay envelope establishes provenance (only a buffer descended from
    // THIS tab's own replay is persistable — fix-replay-cache-partial-payload-cursor).
    handle({
      type: "event_replay",
      sessionId: "s1",
      events: [{ seq: 1, event: liveEvent("s1", 1).event }],
      isLast: true,
    } as ServerToBrowserMessage);
    // Live events then accumulate into the durable buffer and persist.
    handle(liveEvent("s1", 2));
    await persister.flush("s1");
    expect(await cache.get("s1", KEY)).not.toBeNull();

    // A server-side seq reset must purge the entry → next load full-replays.
    handle({ type: "session_state_reset", sessionId: "s1" } as ServerToBrowserMessage);
    // drop() fires cache.delete; give the microtask queue a tick.
    await persister.flush("s1");
    expect(await cache.get("s1", KEY)).toBeNull();
  });

  it("windowed history_window abandons buffer and skips subsequent live events until fresh full replay", async () => {
    const cache = createReplayCache({ factory });
    const persister = createReplayPersister(cache, 0, () => KEY);
    const abandonSpy = vi.spyOn(persister, "abandon");

    const { result } = renderHook(() => {
      const maxSeqMapRef = useRef(new Map<string, number>());
      const deps: any = {
        send: vi.fn(),
        navigate: vi.fn(),
        clearSpawningCwd: vi.fn(),
        spawningCwdsRef: useRef(new Set<string>()),
        subscribedRef: useRef(new Set<string>()),
        pendingTerminalCwdRef: useRef(null),
        lastCreatedTerminalIdRef: useRef(null),
        maxSeqMapRef,
        selectedSessionIdRef: useRef(undefined),
        pendingSpawnsRef: useRef(new Map()),
        loadingHistoryTimersRef: useRef(new Map()),
        replayInFlightTimersRef: useRef(new Map()),
        replayPersister: persister,
      };
      return useMessageHandler(noopSetters(), deps);
    });

    const handle = result.current;
    handle({
      type: "history_window",
      sessionId: "s1",
      headMaxSeq: 10,
      tailMinSeq: 50,
      oldestGapSeq: 11,
      gapCount: 39,
    });
    expect(abandonSpy).toHaveBeenCalledWith("s1");

    handle({
      type: "event_replay",
      sessionId: "s1",
      events: [{ seq: 50, event: liveEvent("s1", 50).event }],
      isLast: true,
    } as ServerToBrowserMessage);
    handle(liveEvent("s1", 51));
    await persister.flush("s1");
    expect(await cache.get("s1", KEY)).toBeNull();

    // Fresh non-windowed full replay clears the gap and seeds the persister again.
    handle({
      type: "history_window",
      sessionId: "s1",
      headMaxSeq: 0,
      tailMinSeq: 1,
      oldestGapSeq: 0,
      gapCount: 0,
    });
    handle({
      type: "event_replay",
      sessionId: "s1",
      events: [{ seq: 1, event: liveEvent("s1", 1).event }],
      isLast: true,
    } as ServerToBrowserMessage);
    await persister.flush("s1");
    expect((await cache.get("s1", KEY))?.maxSeq).toBe(1);
  });
});

// ── archive-sessions-lazy-load: snapshot + eviction semantics ────────────
// #E31: `sessions_snapshot` REPLACES `archivedCountByCwd` atomically.
// #E32: `session_archived` DELETES the id (distinct from `session_removed`,
// which keeps the row as ended). See change: archive-sessions-lazy-load.
describe("useMessageHandler — archived counts (archive-sessions-lazy-load)", () => {
  function setupArchived(initialSessions: DashboardSessionLike[]) {
    const sessionsRef = { current: new Map(initialSessions.map((s) => [s.id, s])) };
    const countsRef = { current: new Map<string, number>([["/repoA", 5]]) };
    const setSessions = vi.fn((updater: any) => {
      sessionsRef.current = typeof updater === "function" ? updater(sessionsRef.current) : updater;
    });
    const setArchivedCountMap = vi.fn((updater: any) => {
      countsRef.current = typeof updater === "function" ? updater(countsRef.current) : updater;
    });
    const setters: any = new Proxy(
      { setSessions, setArchivedCountMap },
      { get: (target: any, prop: string) => (prop in target ? target[prop] : vi.fn()) },
    );
    const deps: any = {
      send: vi.fn(),
      navigate: vi.fn(),
      clearSpawningCwd: vi.fn(),
      spawningCwdsRef: { current: new Set() },
      subscribedRef: { current: new Set() },
      pendingTerminalCwdRef: { current: null },
      lastCreatedTerminalIdRef: { current: null },
      maxSeqMapRef: { current: new Map() },
      selectedSessionIdRef: { current: undefined },
      sessionsRef,
    };
    const { result } = renderHook(() => useMessageHandler(setters, deps));
    return { dispatch: (msg: any) => result.current(msg), sessionsRef, countsRef };
  }

  type DashboardSessionLike = { id: string; cwd: string; status: string; [k: string]: unknown };

  function archivedSession(id: string, overrides: Record<string, unknown> = {}): DashboardSessionLike {
    return {
      id,
      cwd: "/repoA",
      source: "tui",
      status: "ended",
      startedAt: 1,
      tokensIn: 0,
      tokensOut: 0,
      cost: 0,
      ...overrides,
    };
  }

  it("E31: snapshot replaces archivedCountByCwd completely — stale cwd dropped", () => {
    const { dispatch, countsRef } = setupArchived([]);
    // Seeded with { "/repoA": 5 } above.
    dispatch({
      type: "sessions_snapshot",
      sessions: [],
      orders: {},
      endedTotals: {},
      archivedCountByCwd: { "/repoB": 312 },
    });
    expect(countsRef.current.get("/repoA")).toBeUndefined();
    expect(countsRef.current.get("/repoB")).toBe(312);
  });

  it("E31: tolerates a snapshot from a pre-change server (missing field → empty)", () => {
    const { dispatch, countsRef } = setupArchived([]);
    dispatch({ type: "sessions_snapshot", sessions: [], orders: {}, endedTotals: {} });
    expect(countsRef.current.size).toBe(0);
  });

  it("E32: session_archived deletes the id and sets the folder count", () => {
    const oldZ = archivedSession("old-z");
    const kept = archivedSession("kept-y");
    const { dispatch, sessionsRef, countsRef } = setupArchived([oldZ, kept]);

    dispatch({ type: "session_archived", sessionId: "old-z", cwd: "/repoA", count: 6 });

    expect(sessionsRef.current.has("old-z")).toBe(false);
    expect(countsRef.current.get("/repoA")).toBe(6);
    // Unrelated ids are untouched.
    expect(sessionsRef.current.has("kept-y")).toBe(true);
  });

  it("E32: session_removed still KEEPS the row (marks ended, preserves)", () => {
    const other = archivedSession("other-w", { status: "active" });
    const { dispatch, sessionsRef } = setupArchived([other]);

    dispatch({ type: "session_removed", sessionId: "other-w" });

    const row = sessionsRef.current.get("other-w");
    expect(row).toBeDefined();
    expect((row as any).status).toBe("ended");
  });
});

describe("useMessageHandler — subscription gating & purgeSessionQueuesRef", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    clearSessionEvents("s-sub");
    clearSessionEvents("s-unsub");
    clearSessionEvents("s-evicted");
  });

  afterEach(() => {
    clearSessionEvents("s-sub");
    clearSessionEvents("s-unsub");
    clearSessionEvents("s-evicted");
    vi.useRealTimers();
  });

  it("ignores live events for unsubscribed sessions when gateLiveEventsBySubscription is true and purges queued events before flush", async () => {
    const cache = createReplayCache({ factory: new IDBFactory() });
    const persister = createReplayPersister(cache, 0, () => KEY);
    const recordSpy = vi.spyOn(persister, "record");
    const setSessionStates = vi.fn();
    const setters: any = new Proxy(
      { setSessionStates },
      { get: (target: any, prop: string) => (prop in target ? target[prop] : vi.fn()) },
    );

    let maxSeqMapRef!: React.MutableRefObject<Map<string, number>>;
    let subscribedRef!: React.MutableRefObject<Set<string>>;
    let purgeSessionQueuesRef!: React.MutableRefObject<((sessionId: string) => void) | null>;

    const { result } = renderHook(() => {
      maxSeqMapRef = useRef(new Map<string, number>());
      subscribedRef = useRef(new Set<string>(["s-sub"]));
      purgeSessionQueuesRef = useRef<((sessionId: string) => void) | null>(null);
      const deps: any = {
        send: vi.fn(),
        navigate: vi.fn(),
        clearSpawningCwd: vi.fn(),
        spawningCwdsRef: useRef(new Set<string>()),
        subscribedRef,
        pendingTerminalCwdRef: useRef(null),
        lastCreatedTerminalIdRef: useRef(null),
        maxSeqMapRef,
        selectedSessionIdRef: useRef(undefined),
        pendingSpawnsRef: useRef(new Map()),
        loadingHistoryTimersRef: useRef(new Map()),
        replayInFlightTimersRef: useRef(new Map()),
        replayPersister: persister,
        purgeSessionQueuesRef,
        gateLiveEventsBySubscription: true,
      };
      return useMessageHandler(setters, deps);
    });

    const handle = result.current;

    // Unsubscribed session event is dropped before maxSeq, replayPersister, or queue.
    handle(liveEvent("s-unsub", 5));
    expect(maxSeqMapRef.current.has("s-unsub")).toBe(false);
    expect(recordSpy).not.toHaveBeenCalled();

    // Queue a live event for subscribed session, then purge before rAF fires.
    handle(liveEvent("s-sub", 1));
    expect(maxSeqMapRef.current.get("s-sub")).toBe(1);
    purgeSessionQueuesRef.current?.("s-sub");

    act(() => {
      vi.runAllTimers();
    });

    expect(setSessionStates).not.toHaveBeenCalled();

    // Subsequent event for subscribed session that is not purged DOES flush.
    handle(liveEvent("s-sub", 2));
    act(() => {
      vi.runAllTimers();
    });
    expect(setSessionStates).toHaveBeenCalledTimes(1);
  });

  it("drops in-flight event_replay arriving after eviction and leaves maxSeqMapRef, sessionStates, and session-events-store empty", async () => {
    vi.useRealTimers();
    const cache = createReplayCache({ factory: new IDBFactory() });
    const persister = createReplayPersister(cache, 0, () => KEY);
    const seedSpy = vi.spyOn(persister, "seed");
    const recordSpy = vi.spyOn(persister, "record");
    const abandonSpy = vi.spyOn(persister, "abandon");

    let sessionStates = new Map<string, unknown>();
    const setSessionStates = vi.fn((updater: any) => {
      sessionStates = typeof updater === "function" ? updater(sessionStates) : updater;
    });
    const setters: any = new Proxy(
      { setSessionStates },
      { get: (target: any, prop: string) => (prop in target ? target[prop] : vi.fn()) },
    );

    let maxSeqMapRef!: React.MutableRefObject<Map<string, number>>;
    let subscribedRef!: React.MutableRefObject<Set<string>>;

    const { result } = renderHook(() => {
      maxSeqMapRef = useRef(new Map<string, number>());
      // Session was evicted, so it is no longer in subscribedRef.
      subscribedRef = useRef(new Set<string>(["s-sub"]));
      const deps: any = {
        send: vi.fn(),
        navigate: vi.fn(),
        clearSpawningCwd: vi.fn(),
        spawningCwdsRef: useRef(new Set<string>()),
        subscribedRef,
        pendingTerminalCwdRef: useRef(null),
        lastCreatedTerminalIdRef: useRef(null),
        maxSeqMapRef,
        selectedSessionIdRef: useRef(undefined),
        pendingSpawnsRef: useRef(new Map()),
        loadingHistoryTimersRef: useRef(new Map()),
        replayInFlightTimersRef: useRef(new Map()),
        replayPersister: persister,
        gateLiveEventsBySubscription: true,
      };
      return useMessageHandler(setters, deps);
    });

    const handle = result.current;

    handle({
      type: "event_replay",
      sessionId: "s-evicted",
      events: [
        { seq: 1, event: liveEvent("s-evicted", 1).event },
        { seq: 2, event: liveEvent("s-evicted", 2).event },
      ],
      isLast: true,
    } as ServerToBrowserMessage);

    expect(maxSeqMapRef.current.has("s-evicted")).toBe(false);
    expect(setSessionStates).not.toHaveBeenCalled();
    expect(sessionStates.has("s-evicted")).toBe(false);
    expect(getSessionEvents("s-evicted")).toHaveLength(0);
    expect(seedSpy).not.toHaveBeenCalled();
    expect(recordSpy).not.toHaveBeenCalled();
    expect(abandonSpy).not.toHaveBeenCalled();
    await persister.flush("s-evicted");
    expect(await cache.get("s-evicted", KEY)).toBeNull();
  });

  it("does not create metadata-only sessionStates entry on session_updated for unsubscribed sessions", () => {
    vi.useRealTimers();
    let sessionStates = new Map<string, any>();
    const setSessionStates = vi.fn((updater: any) => {
      sessionStates = typeof updater === "function" ? updater(sessionStates) : updater;
    });
    const setters: any = new Proxy(
      { setSessionStates },
      { get: (target: any, prop: string) => (prop in target ? target[prop] : vi.fn()) },
    );

    const { result } = renderHook(() =>
      useMessageHandler(setters, {
        send: vi.fn(),
        navigate: vi.fn(),
        clearSpawningCwd: vi.fn(),
        spawningCwdsRef: useRef(new Set<string>()),
        subscribedRef: useRef(new Set<string>(["s-sub"])),
        pendingTerminalCwdRef: useRef(null),
        lastCreatedTerminalIdRef: useRef(null),
        maxSeqMapRef: useRef(new Map<string, number>()),
        selectedSessionIdRef: useRef(undefined),
        pendingSpawnsRef: useRef(new Map()),
        loadingHistoryTimersRef: useRef(new Map()),
        replayInFlightTimersRef: useRef(new Map()),
        replayPersister: createReplayPersister(createReplayCache({ factory: new IDBFactory() }), 0, () => KEY),
        gateLiveEventsBySubscription: true,
      } as any),
    );

    const handle = result.current;
    handle({
      type: "session_updated",
      sessionId: "s-evicted",
      updates: { model: "claude-4", thinkingLevel: "high" },
    } as ServerToBrowserMessage);
    expect(sessionStates.has("s-evicted")).toBe(false);

    handle({
      type: "session_updated",
      sessionId: "s-sub",
      updates: { model: "claude-4", thinkingLevel: "medium" },
    } as ServerToBrowserMessage);
    expect(sessionStates.get("s-sub")?.model).toBe("claude-4");
    expect(sessionStates.get("s-sub")?.thinkingLevel).toBe("medium");
  });
});
