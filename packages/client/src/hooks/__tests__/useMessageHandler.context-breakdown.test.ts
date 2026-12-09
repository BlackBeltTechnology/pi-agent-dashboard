/**
 * Per-session context-breakdown store in client state (test-plan #E64, #E65).
 * See change: add-context-breakdown-view.
 */
import type { ServerToBrowserMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ContextRing } from "../../components/session/ContextRing.js";
import { makeBreakdown, USAGE } from "../../lib/__tests__/context-breakdown-fixtures.js";
import { createInitialState, type SessionState } from "../../lib/chat/event-reducer.js";
import { useMessageHandler } from "../useMessageHandler.js";

afterEach(cleanup);

const PENDING = "Breakdown appears after the next model request.";

function setup() {
  const states = { current: new Map<string, SessionState>([["sA", createInitialState()], ["sB", createInitialState()]]) };
  const setters = {
    setSessionStates: vi.fn((u: unknown) => {
      states.current = typeof u === "function" ? (u as (p: Map<string, SessionState>) => Map<string, SessionState>)(states.current) : (u as Map<string, SessionState>);
    }),
  } as never;
  const deps = {
    send: vi.fn(),
    navigate: vi.fn(),
    maxSeqMapRef: { current: new Map<string, number>() },
    selectedSessionIdRef: { current: undefined },
    loadingHistoryTimersRef: { current: new Map() },
    replayInFlightTimersRef: { current: new Map() },
    subscribedRef: { current: new Set() },
    spawningCwdsRef: { current: new Set() },
  } as never;
  const { result } = renderHook(() => useMessageHandler(new Proxy(setters as object, { get: (t, k) => (t as Record<string | symbol, unknown>)[k] ?? vi.fn() }) as never, deps));
  return { dispatch: (m: unknown) => result.current(m as ServerToBrowserMessage), states };
}

function openPopoverFor(state: SessionState | undefined) {
  render(createElement(ContextRing, { usage: USAGE, breakdown: state?.contextBreakdown }));
  fireEvent.click(screen.getByTestId("context-ring"));
}

describe("context breakdown client store", () => {
  it("E64 a breakdown for S-B does not appear on S-A", () => {
    const { dispatch, states } = setup();
    dispatch(makeBreakdown({ sessionId: "sB" }));
    expect(states.current.get("sB")?.contextBreakdown?.sessionId).toBe("sB");
    openPopoverFor(states.current.get("sA"));
    expect(screen.getByText(PENDING)).toBeTruthy();
  });

  it("E65 session_state_reset drops the breakdown", () => {
    const { dispatch, states } = setup();
    dispatch(makeBreakdown({ sessionId: "sA" }));
    expect(states.current.get("sA")?.contextBreakdown).toBeDefined();
    dispatch({ type: "session_state_reset", sessionId: "sA" });
    expect(states.current.get("sA")?.contextBreakdown).toBeUndefined();
    openPopoverFor(states.current.get("sA"));
    expect(screen.getByText(PENDING)).toBeTruthy();
  });

  it("a newer breakdown replaces the stored one", () => {
    const { dispatch, states } = setup();
    dispatch(makeBreakdown({ sessionId: "sA", counts: { tools: 45, contextFiles: 3, skills: 130 } }));
    dispatch(makeBreakdown({ sessionId: "sA", counts: { tools: 46, contextFiles: 3, skills: 130 } }));
    expect(states.current.get("sA")?.contextBreakdown?.counts.tools).toBe(46);
  });
});
