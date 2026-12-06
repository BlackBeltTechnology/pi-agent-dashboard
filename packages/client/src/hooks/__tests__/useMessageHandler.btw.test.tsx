/**
 * `btw_state` (replace) and `btw_delta` (append when it matches) WS messages fold into
 * `SessionState.btw` and never into `messages`. See change: add-btw-side-thread (D8).
 */
import type { ServerToBrowserMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import type { BtwStateSnapshot } from "@blackbelt-technology/pi-dashboard-shared/btw.js";
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createInitialState, type SessionState } from "../../lib/chat/event-reducer.js";
import { useMessageHandler } from "../useMessageHandler.js";

function setup() {
  const states = { current: new Map<string, SessionState>() };
  const setSessionStates = vi.fn((updater: unknown) => {
    states.current = typeof updater === "function" ? (updater as (p: Map<string, SessionState>) => Map<string, SessionState>)(states.current) : (updater as Map<string, SessionState>);
  });
  const noop = vi.fn();
  const setters = {
    setSessions: noop, setSessionStates, setSessionCommands: noop, setSessionFlows: noop, setFileResults: noop,
    setOpenspecMap: noop, setModelsMap: noop, setRolesMap: noop, setSpawnResult: noop, setSessionOrderMap: noop,
    setPinnedDirectories: noop, setFavoriteModels: noop, setTerminals: noop, setEditorStatuses: noop,
    setDiscoveredServers: noop, setSpawnErrors: noop, setResumeErrors: noop,
  };
  const deps = {
    send: vi.fn(), navigate: vi.fn(), clearSpawningCwd: vi.fn(), spawningCwdsRef: { current: new Set() },
    subscribedRef: { current: new Set() }, pendingTerminalCwdRef: { current: null },
    lastCreatedTerminalIdRef: { current: null }, maxSeqMapRef: { current: new Map() }, selectedSessionIdRef: { current: undefined },
  };
  const { result } = renderHook(() => useMessageHandler(setters as never, deps as never));
  return { dispatch: (m: ServerToBrowserMessage) => result.current(m), states };
}

const snapshot = (over: Partial<BtwStateSnapshot> = {}): BtwStateSnapshot => ({
  thread: null, inFlight: null, draft: null, busy: false, staleness: null, ...over,
});
const flight = { turnId: "t2", kind: "turn" as const, question: "q", partial: "ab", seq: 2, startedAt: 0 };

describe("useMessageHandler — btw_state / btw_delta", () => {
  it("btw_state replaces the slice (also for a session with no state yet) and adds no chat row", () => {
    const { dispatch, states } = setup();
    dispatch({ type: "btw_state", sessionId: "s1", state: snapshot({ inFlight: flight }) });
    expect(states.current.get("s1")?.btw?.inFlight?.partial).toBe("ab");
    dispatch({ type: "btw_state", sessionId: "s1", state: snapshot() });
    expect(states.current.get("s1")?.btw?.inFlight).toBeNull();
    expect(states.current.get("s1")?.messages).toEqual([]);
  });

  it("btw_delta appends only for the in-flight turn with a newer seq", () => {
    const { dispatch, states } = setup();
    dispatch({ type: "btw_state", sessionId: "s1", state: snapshot({ inFlight: flight }) });
    const delta = (turnId: string, seq: number, text: string) =>
      dispatch({ type: "btw_delta", sessionId: "s1", threadId: "th", turnId, seq, delta: text });
    delta("t2", 3, "c");
    delta("t2", 3, "DUP");
    delta("t2", 2, "OLD");
    delta("other", 4, "WRONG");
    delta("t2", 4, "d");
    expect(states.current.get("s1")?.btw?.inFlight).toMatchObject({ partial: "abcd", seq: 4 });
  });

  it("btw_delta for an unknown session or with no in-flight turn is ignored", () => {
    const { dispatch, states } = setup();
    dispatch({ type: "btw_delta", sessionId: "nope", threadId: "th", turnId: "t2", seq: 1, delta: "x" });
    expect(states.current.size).toBe(0);
    states.current.set("s1", createInitialState());
    dispatch({ type: "btw_delta", sessionId: "s1", threadId: "th", turnId: "t2", seq: 1, delta: "x" });
    expect(states.current.get("s1")?.btw).toBeUndefined();
  });
});
