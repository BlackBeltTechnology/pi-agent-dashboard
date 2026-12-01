/**
 * Tests for `reduceFlowsSessionState` and `useFlowsSessionState`.
 *
 * The pure reducer is tested with synthesized event sequences to verify
 * it matches the shell's pre-deletion behavior (event-reducer.ts:1292-1313)
 * exactly. The hook is smoke-tested via React rendering with a live
 * `useSessionEvents` subscription and direct calls to
 * `publishSessionEvent` to drive the event stream.
 *
 * See change: pluginize-flows-via-registry.
 */
import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, act, cleanup } from "@testing-library/react";
import {
  PluginContextProvider,
  publishSessionEvent,
  clearSessionEvents,
} from "@blackbelt-technology/dashboard-plugin-runtime/host";

// We don't import __resetSessionEventsStoreForTests across the package
// boundary (it's marked @internal). Each test scopes events to a unique
// session id, so isolation comes from the session-id namespace itself.
let __testCounter = 0;
function nextSessionId(): string { return `S-${++__testCounter}`; }
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import {
  reduceFlowsSessionState,
  useFlowsSessionState,
  type FlowsSessionState,
} from "../client/FlowsSessionStateContext.js";

// ── Event factories matching the real protocol shapes ──────────────

function flowStartedEvent(seq: number, flowName = "build"): DashboardEvent {
  return {
    seq,
    timestamp: new Date(seq * 1000).toISOString(),
    eventType: "flow_started",
    data: {
      flowName,
      task: "test task",
      steps: [
        { id: "s1", stepType: "agent", agent: "alpha", blockedBy: [] },
        { id: "s2", stepType: "agent", agent: "beta", blockedBy: ["s1"] },
      ],
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

function flowSummaryDismissedEvent(seq: number): DashboardEvent {
  return {
    seq,
    timestamp: new Date(seq * 1000).toISOString(),
    eventType: "flow_summary_dismissed",
    data: {},
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

function unrelatedEvent(seq: number): DashboardEvent {
  return {
    seq,
    timestamp: new Date(seq * 1000).toISOString(),
    eventType: "tool_start",
    data: { toolName: "Read" },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

// ── Pure reducer tests ─────────────────────────────────────────────

describe("reduceFlowsSessionState (pure)", () => {
  it("returns the same EMPTY_STATE reference for empty input", () => {
    const a = reduceFlowsSessionState([]);
    const b = reduceFlowsSessionState([]);
    expect(a).toBe(b);
    expect(a.flowState).toBeNull();
    expect(a.flowStates.size).toBe(0);
  });

  it("returns EMPTY_STATE when no flow events are present", () => {
    const result = reduceFlowsSessionState([
      unrelatedEvent(1),
      unrelatedEvent(2),
    ]);
    expect(result.flowState).toBeNull();
  });

  it("derives flowState from a flow_started event", () => {
    const result = reduceFlowsSessionState([flowStartedEvent(1, "build")]);
    expect(result.flowState).not.toBeNull();
    expect(result.flowState!.flowName).toBe("build");
    expect(result.flowStates.size).toBe(1);
    expect(result.flowStates.get("build")).toBe(result.flowState);
  });

  it("clears flowStates on flow_summary_dismissed", () => {
    const result = reduceFlowsSessionState([
      flowStartedEvent(1, "build"),
      flowSummaryDismissedEvent(2),
    ]);
    // flow_summary_dismissed clears flowStates per
    // event-reducer.ts:1298-1300 behavior.
    expect(result.flowStates.size).toBe(0);
  });

  it("ignores unrelated events between flow events", () => {
    const result = reduceFlowsSessionState([
      flowStartedEvent(1, "build"),
      unrelatedEvent(2),
      unrelatedEvent(3),
    ]);
    expect(result.flowState!.flowName).toBe("build");
  });
});

// ── Dismissal survives replay (persist-flow-run-close T1–T4) ──────

const runStarted = (flowName: string, runId: string, ts: number) =>
  ev("flow_started", ts, {
    flowName,
    runId,
    task: "",
    steps: [{ id: "s1", stepType: "agent", agent: "alpha", blockedBy: [] }],
  });
const runComplete = (flowName: string, runId: string, ts: number) =>
  ev("flow_complete", ts, { flowName, runId, status: "aborted" });
const runDismissed = (ts: number, runId?: string) =>
  ev("flow_summary_dismissed", ts, runId === undefined ? {} : { runId });

describe("reduceFlowsSessionState — dismissed runs (persist-flow-run-close)", () => {
  it("T1: a dismissed run is absent after replay", () => {
    const s = reduceFlowsSessionState([
      runStarted("batch:apply", "r1", 10),
      runComplete("batch:apply", "r1", 20),
      runDismissed(30, "r1"),
    ]);
    expect(s.flowState).toBeNull();
    expect(s.flowStates.has("batch:apply")).toBe(false);
  });

  it("T2: a close record sorted before its run's events still excludes the run", () => {
    const s = reduceFlowsSessionState([
      runDismissed(5, "r1"),
      runStarted("batch:apply", "r1", 10),
      runComplete("batch:apply", "r1", 20),
    ]);
    expect(s.flowState).toBeNull();
    expect(s.flowStates.size).toBe(0);
  });

  it("T3: only the dismissed run is removed", () => {
    const s = reduceFlowsSessionState([
      runStarted("alpha", "r1", 10),
      runComplete("alpha", "r1", 20),
      runStarted("beta", "r2", 30),
      runComplete("beta", "r2", 40),
      runDismissed(50, "r1"),
    ]);
    expect(s.flowStates.has("alpha")).toBe(false);
    expect(s.flowStates.get("beta")?.runId).toBe("r2");
    expect(s.flowState?.flowName).toBe("beta");
  });

  it("T3b: dismissing the current run nulls flowState but keeps the other run", () => {
    const s = reduceFlowsSessionState([
      runStarted("alpha", "r1", 10),
      runComplete("alpha", "r1", 20),
      runStarted("beta", "r2", 30),
      runComplete("beta", "r2", 40),
      runDismissed(50, "r2"),
    ]);
    expect(s.flowState).toBeNull();
    expect([...s.flowStates.keys()]).toEqual(["alpha"]);
  });

  it("T4: a legacy dismiss without runId clears everything", () => {
    const s = reduceFlowsSessionState([
      runStarted("alpha", "r1", 10),
      runComplete("alpha", "r1", 20),
      runStarted("beta", "r2", 30),
      runComplete("beta", "r2", 40),
      runDismissed(50),
    ]);
    expect(s.flowState).toBeNull();
    expect(s.flowStates.size).toBe(0);
  });
});

// ── attach-flow-before-run derivations (E13) ───────────────────────

function ev(eventType: string, timestamp: number, data: Record<string, unknown>): DashboardEvent {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { seq: timestamp, timestamp, eventType, data } as any;
}

describe("reduceFlowsSessionState — lastFlowStartedAt / lastRejection", () => {
  it("tracks start time and rejections without clobbering; AUTO is gone (X7)", () => {
    const e1 = ev("flow_autonomous_changed", 600, { enabled: false });
    const e2 = ev("flow_started", 700, {
      flowName: "R",
      task: "",
      autonomousMode: true,
      steps: [{ id: "s1", stepType: "agent", agent: "alpha", blockedBy: [] }],
    });
    const e3 = ev("flow_complete", 800, { status: "rejected", flowName: "X", reason: "r" });

    const s1 = reduceFlowsSessionState([e1]);
    expect(s1.flowState).toBeNull();
    expect("lastAutonomousMode" in s1).toBe(false);

    const s2 = reduceFlowsSessionState([e1, e2]);
    expect("lastAutonomousMode" in s2).toBe(false);
    expect(s2.flowState && "autonomousMode" in s2.flowState).toBe(false);
    expect(s2.lastFlowStartedAt).toBe(700);

    const s3 = reduceFlowsSessionState([e1, e2, e3]);
    expect(s3.lastRejection).toEqual({ flowName: "X", reason: "r", timestamp: 800 });
    expect(s3.flowState?.status).toBe("running");
    expect(s3.lastFlowStartedAt).toBe(700);
  });

  it("coerces ISO timestamps for lastFlowStartedAt", () => {
    const s = reduceFlowsSessionState([flowStartedEvent(2, "build")]);
    expect(s.lastFlowStartedAt).toBe(2000);
  });
});

// ── Hook tests (live useSessionEvents subscription) ────────────────

function Probe({ sessionId, onSnapshot }: {
  sessionId: string;
  onSnapshot: (state: FlowsSessionState) => void;
}) {
  const state = useFlowsSessionState(sessionId);
  onSnapshot(state);
  return (
    <div data-testid="probe">
      flow={state.flowState?.flowName ?? "(none)"}
    </div>
  );
}

describe("useFlowsSessionState (hook)", () => {
  afterEach(() => cleanup());

  it("returns EMPTY_STATE for a session with no events", () => {
    const snaps: FlowsSessionState[] = [];
    const sid = nextSessionId();
    render(
      <PluginContextProvider>
        <Probe sessionId={sid} onSnapshot={(s) => snaps.push(s)} />
      </PluginContextProvider>,
    );
    expect(snaps[0].flowState).toBeNull();
  });

  it("re-renders with derived state when a flow event arrives", () => {
    const snaps: FlowsSessionState[] = [];
    const sid = nextSessionId();
    const { getByTestId } = render(
      <PluginContextProvider>
        <Probe sessionId={sid} onSnapshot={(s) => snaps.push(s)} />
      </PluginContextProvider>,
    );
    expect(getByTestId("probe").textContent).toContain("flow=(none)");

    act(() => publishSessionEvent(sid, flowStartedEvent(1, "build")));
    expect(getByTestId("probe").textContent).toContain("flow=build");
  });

  it("scopes derived state per session", () => {
    const snapsA: FlowsSessionState[] = [];
    const snapsB: FlowsSessionState[] = [];
    const sidA = nextSessionId();
    const sidB = nextSessionId();
    render(
      <PluginContextProvider>
        <Probe sessionId={sidA} onSnapshot={(s) => snapsA.push(s)} />
        <Probe sessionId={sidB} onSnapshot={(s) => snapsB.push(s)} />
      </PluginContextProvider>,
    );

    act(() => publishSessionEvent(sidA, flowStartedEvent(1, "alpha-flow")));
    act(() => publishSessionEvent(sidB, flowStartedEvent(2, "beta-flow")));

    const lastA = snapsA[snapsA.length - 1];
    const lastB = snapsB[snapsB.length - 1];
    expect(lastA.flowState!.flowName).toBe("alpha-flow");
    expect(lastB.flowState!.flowName).toBe("beta-flow");
  });

  it("returns a stable state reference across renders that don't change events", () => {
    const snaps: FlowsSessionState[] = [];
    const sid = nextSessionId();
    const { rerender } = render(
      <PluginContextProvider>
        <Probe sessionId={sid} onSnapshot={(s) => snaps.push(s)} />
      </PluginContextProvider>,
    );

    act(() => publishSessionEvent(sid, flowStartedEvent(1, "build")));
    const refAfterPublish = snaps[snaps.length - 1];

    // Force re-render without publishing.
    rerender(
      <PluginContextProvider>
        <Probe sessionId={sid} onSnapshot={(s) => snaps.push(s)} />
      </PluginContextProvider>,
    );
    const refAfterRerender = snaps[snaps.length - 1];

    expect(refAfterRerender).toBe(refAfterPublish);
  });

  it("clears flowStates when the events store is cleared", () => {
    const snaps: FlowsSessionState[] = [];
    const sid = nextSessionId();
    render(
      <PluginContextProvider>
        <Probe sessionId={sid} onSnapshot={(s) => snaps.push(s)} />
      </PluginContextProvider>,
    );

    act(() => publishSessionEvent(sid, flowStartedEvent(1, "build")));
    expect(snaps[snaps.length - 1].flowState).not.toBeNull();

    act(() => clearSessionEvents(sid));
    const last = snaps[snaps.length - 1];
    expect(last.flowState).toBeNull();
    expect(last.flowStates.size).toBe(0);
  });
});
