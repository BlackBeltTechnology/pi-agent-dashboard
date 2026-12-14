/**
 * `session_updated` → `reviewArrivals`: live unread edges on LOADED sessions are
 * recorded once (StrictMode-safe); unknown sessions and read/removed sessions are not
 * / are dropped. See change: add-review-rows-to-question-stack (test-plan #F5, #X2).
 * Harness copied from `useMessageHandler.closed-reason.test.tsx`.
 */
import type { ServerToBrowserMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reviewArrivals } from "../../lib/questions/review-arrivals.js";
import { useMessageHandler } from "../useMessageHandler.js";

function setup() {
  const session = { id: "s1", cwd: "/tmp/repo", source: "tui", status: "idle", startedAt: 1 } as DashboardSession;
  const sessionsRef = { current: new Map([["s1", session]]) };
  const setSessions = vi.fn((updater: any) => {
    sessionsRef.current = typeof updater === "function" ? updater(sessionsRef.current) : updater;
  });
  const setters: any = {
    setSessions, setSessionStates: vi.fn(), setSessionCommands: vi.fn(),
    setFileResults: vi.fn(), setChangedOnDisk: vi.fn(), setOpenspecMap: vi.fn(), setFolderGitMap: vi.fn(),
    setOpenspecGroupsMap: vi.fn(), setModelsMap: vi.fn(), setModelRefreshErrorsMap: vi.fn(),
    setRolesMap: vi.fn(), setSpawnResult: vi.fn(), setSessionOrderMap: vi.fn(),
    setPinnedDirectories: vi.fn(), setFavoriteModels: vi.fn(), setWorkspaces: vi.fn(), setTerminals: vi.fn(),
    setDiscoveredServers: vi.fn(), setSpawnErrors: vi.fn(), setResumeErrors: vi.fn(),
    setDisplayPrefs: vi.fn(), setLoadingHistory: vi.fn(), setReplayInFlight: vi.fn(), setCanvasMap: vi.fn(),
  };
  const deps: any = {
    send: vi.fn(), navigate: vi.fn(), clearSpawningCwd: vi.fn(),
    spawningCwdsRef: { current: new Set() }, subscribedRef: { current: new Set() },
    pendingTerminalCwdRef: { current: null }, lastCreatedTerminalIdRef: { current: null },
    maxSeqMapRef: { current: new Map() }, selectedSessionIdRef: { current: undefined },
    pendingSpawnsRef: { current: new Map() }, loadingHistoryTimersRef: { current: new Map() },
    replayInFlightTimersRef: { current: new Map() }, showToast: vi.fn(), sessionsRef,
  };
  const { result } = renderHook(() => useMessageHandler(setters, deps), { wrapper: StrictMode });
  return { dispatch: (m: unknown) => result.current(m as ServerToBrowserMessage), sessionsRef };
}

const updated = (sessionId: string, updates: Record<string, unknown>) => ({ type: "session_updated", sessionId, updates });

beforeEach(() => reviewArrivals.reset());
afterEach(() => reviewArrivals.reset());

describe("session_updated → reviewArrivals", () => {
  it("F5: one live unread edge records exactly one pending entry (StrictMode)", () => {
    const { dispatch } = setup();
    dispatch(updated("s1", { unread: true, unreadReason: "turn_end", unreadAt: 1000 }));
    expect([...reviewArrivals.getSnapshot()]).toEqual([["s1", 1000]]);
  });

  it("a later refresh (new unreadAt, no unread key) records the new time", () => {
    const { dispatch } = setup();
    dispatch(updated("s1", { unread: true, unreadReason: "input", unreadAt: 1000 }));
    dispatch(updated("s1", { unreadReason: "turn_end", unreadAt: 2000 }));
    expect(reviewArrivals.getSnapshot().get("s1")).toBe(2000);
  });

  it("the same unreadAt twice records nothing new (reconcile of an already-held edge)", () => {
    const { dispatch } = setup();
    dispatch(updated("s1", { unread: true, unreadAt: 1000 }));
    reviewArrivals.reset();
    dispatch(updated("s1", { unreadAt: 1000 }));
    expect(reviewArrivals.getSnapshot().size).toBe(0);
  });

  it("X2: reason/time for a session the client does not hold creates no row and records nothing", () => {
    const { dispatch, sessionsRef } = setup();
    expect(() => dispatch(updated("ghost", { unreadReason: "crash", unreadAt: 5 }))).not.toThrow();
    expect(sessionsRef.current.has("ghost")).toBe(false);
    expect(reviewArrivals.getSnapshot().size).toBe(0);
  });

  it("going read drops the entry", () => {
    const { dispatch } = setup();
    dispatch(updated("s1", { unread: true, unreadAt: 1000 }));
    dispatch(updated("s1", { unread: false }));
    expect(reviewArrivals.getSnapshot().size).toBe(0);
  });

  it("B2: a sessions_snapshot (reconnect load) clears every pending arrival", () => {
    const { dispatch } = setup();
    dispatch(updated("s1", { unread: true, unreadAt: 1000 }));
    dispatch({ type: "sessions_snapshot", sessions: [], orders: {} });
    expect(reviewArrivals.getSnapshot().size).toBe(0);
  });

  it("B2: archiving the session drops its entry", () => {
    const { dispatch } = setup();
    dispatch(updated("s1", { unread: true, unreadAt: 1000 }));
    dispatch({ type: "session_archived", sessionId: "s1" });
    expect(reviewArrivals.getSnapshot().size).toBe(0);
  });

  it("same-millisecond re-unread edge is recorded (unread flips false→true with an equal unreadAt)", () => {
    const { dispatch } = setup();
    dispatch(updated("s1", { unread: true, unreadAt: 1000 }));
    dispatch(updated("s1", { unread: false }));
    dispatch(updated("s1", { unread: true, unreadAt: 1000 }));
    expect(reviewArrivals.getSnapshot().get("s1")).toBe(1000);
  });

  it("a stale refresh carrying only unreadAt for an already-read session records nothing", () => {
    const { dispatch } = setup();
    dispatch(updated("s1", { unreadAt: 4242 }));
    expect(reviewArrivals.getSnapshot().size).toBe(0);
  });

  it("removal drops the entry", () => {
    const { dispatch } = setup();
    dispatch(updated("s1", { unread: true, unreadAt: 1000 }));
    dispatch({ type: "session_removed", sessionId: "s1" });
    expect(reviewArrivals.getSnapshot().size).toBe(0);
  });
});
