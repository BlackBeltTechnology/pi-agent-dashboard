/**
 * Per-run reduction, latest-started slot and snapshot seeding in
 * `reduceFlowsSessionState` (test-plan E1–E8, E10–E14, X1).
 * See change: fix-flow-reattach-per-run-state (D1, D2, D5).
 */
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { reduceFlowsSessionState } from "../client/FlowsSessionStateContext.js";
import * as serialize from "../flow-state-serialize.js";
import { reduceFlowEvent } from "../reducer.js";
import type { FlowState } from "../types.js";
import { REAL3_RUNS, real3Records, replayEvents, T_D585 } from "./real3-fixture.js";

vi.mock("../flow-state-serialize.js", async (orig) => {
  const actual = await orig<typeof import("../flow-state-serialize.js")>();
  return { ...actual, deserializeFlowState: vi.fn(actual.deserializeFlowState) };
});

afterEach(() => vi.mocked(serialize.deserializeFlowState).mockClear());

let seq = 0;
function ev(eventType: string, timestamp: number, data: Record<string, unknown>): DashboardEvent {
  return { seq: seq++, timestamp, eventType, data } as unknown as DashboardEvent;
}
const started = (flowName: string, runId: string | undefined, ts: number, steps = ["s1", "s2"]) =>
  ev("flow_started", ts, {
    flowName,
    ...(runId ? { runId } : {}),
    task: "",
    steps: steps.map((id) => ({ id, stepType: "agent", agent: id, blockedBy: [] })),
  });
const agentStarted = (runId: string, stepId: string, ts = 0) => ev("flow_agent_started", ts, { runId, agentName: stepId, stepId });
const complete = (flowName: string, runId: string, status: string, ts = 0) => ev("flow_complete", ts, { flowName, runId, status });
const dismissed = (runId?: string) => ev("flow_summary_dismissed", 0, runId ? { runId } : {});

/** A `flow_run_snapshot` for the state folded from `events`. */
function snapshot(runId: string, startedAt: number, state: FlowState | null): DashboardEvent {
  return ev(serialize.FLOW_RUN_SNAPSHOT_EVENT, 0, {
    runId,
    flowName: state?.flowName ?? "f",
    startedAt,
    state: state ? serialize.serializeFlowState(state) : { __truncated: true },
  });
}
function fold(events: DashboardEvent[]): FlowState | null {
  let s: FlowState | null = null;
  for (const e of events) s = reduceFlowEvent(s, e);
  return s;
}

describe("Flow state is reduced per run", () => {
  it("E1: REAL3 — the live run d585f5b9 holds the slot with only its own cards", () => {
    const s = reduceFlowsSessionState(replayEvents(real3Records()));
    expect(s.flowState?.runId).toBe("d585f5b9");
    expect(s.flowState?.status).toBe("running");
    expect([...s.flowState!.agents.keys()]).toEqual(REAL3_RUNS[2].steps);
    // The other runs reduce independently (visible through single-run streams).
    const only = (i: number) => reduceFlowsSessionState(replayEvents(real3Records([REAL3_RUNS[i]]))).flowState!;
    expect(only(0).status).toBe("success");
    expect([...only(0).agents.keys()]).toEqual(REAL3_RUNS[0].steps);
    expect(only(1).status).toBe("aborted");
    expect([...only(1).agents.keys()]).toEqual(REAL3_RUNS[1].steps);
    // In the interleaved stream each run equals its isolated fold.
    expect(s.flowState).toEqual(only(2));
  });

  it("E2: a flow_complete for run B never touches running run C", () => {
    const s = reduceFlowsSessionState([
      started("x", "C", 10),
      agentStarted("C", "s1"),
      complete("x", "B", "aborted"),
    ]);
    expect(s.flowState?.runId).toBe("C");
    expect(s.flowState?.status).toBe("running");
    expect(s.flowState?.agents.get("s1")?.status).toBe("running");
    expect(s.flowState?.agents.get("s2")?.status).toBe("pending");
  });

  it("E3: runId-less events reduce exactly as the single-slot fold", () => {
    const events = [
      started("build", undefined, 1000),
      ev("flow_agent_started", 1100, { agentName: "s1", stepId: "s1" }),
      ev("flow_complete", 1200, { flowName: "build", status: "success" }),
      ev("flow_summary_ready", 1300, { flowName: "build", nextStep: "/x", stats: { agentCount: 2, duration: "1s", fileCount: 0, perAgent: [] } }),
      started("deploy", undefined, 2000),
    ];
    const s = reduceFlowsSessionState(events);
    const legacy = fold(events);
    expect(s.flowState).toEqual(legacy);
    expect(s.flowStates.get("deploy")).toBe(s.flowState);
    expect(s.flowStates.get("build")).toEqual(fold(events.slice(0, 4)));
    expect(s.lastFlowStartedAt).toBe(2000);
    expect(s.orphanRunIds).toBeUndefined();
  });

  it("E4: a runId-less summary applies to the slot run of the same name only", () => {
    const stats = { agentCount: 2, duration: "1s", fileCount: 0, perAgent: [] };
    const base = [started("batch:apply", "C", 10), complete("batch:apply", "C", "success")];
    const s = reduceFlowsSessionState([...base, ev("flow_summary_ready", 0, { flowName: "batch:apply", nextStep: "/opsx:archive", stats })]);
    expect(s.flowState?.nextStep).toBe("/opsx:archive");
    expect(s.flowState?.summaryStats).toEqual(stats);
    const other = reduceFlowsSessionState([...base, ev("flow_summary_ready", 0, { flowName: "other:flow", nextStep: "/y", stats })]);
    expect(other.flowState).toEqual(reduceFlowsSessionState(base).flowState);
  });

  it("E5: a rejected start leaves the running run and records lastRejection", () => {
    const s = reduceFlowsSessionState([
      started("c", "C", 10),
      ev("flow_complete", 20, { status: "rejected", flowName: "x", reason: "busy" }),
    ]);
    expect(s.flowState?.status).toBe("running");
    expect(s.lastRejection?.flowName).toBe("x");
  });
});

describe("Flow slot shows the latest-started run", () => {
  const A = { runId: "A", flowName: "f", steps: ["a"], startTs: Date.parse("2026-11-30T00:00:00Z"), seqFrom: 1312, seqTo: 1517, end: "success" as const };
  const D = { runId: "D", flowName: "f", steps: ["d"], startTs: Date.parse("2026-12-01T00:00:00Z"), seqFrom: 0, seqTo: 821, end: "success" as const };

  it("E6: a newer run with lower seqs wins the slot", () => {
    const s = reduceFlowsSessionState(replayEvents(real3Records([A, D])));
    expect(s.flowState?.runId).toBe("D");
    expect(s.lastFlowStartedAt).toBe(D.startTs);
  });

  it("E7: identical start times — the later first-seen run wins, stably", () => {
    for (let i = 0; i < 3; i++) {
      const s = reduceFlowsSessionState([started("x", "X", 500), started("y", "Y", 500)]);
      expect(s.flowState?.runId).toBe("Y");
    }
  });

  it("E8: dismissing the newest run empties the slot with no fallback", () => {
    const s = reduceFlowsSessionState([
      started("alpha", "A", 100),
      complete("alpha", "A", "success"),
      started("beta", "D", 200),
      complete("beta", "D", "success"),
      dismissed("D"),
    ]);
    expect(s.flowState).toBeNull();
    expect([...s.flowStates.keys()]).toEqual(["alpha"]);
  });

  it("E10: a snapshot's start time ranks it against replayed runs", () => {
    const live = fold([started("f", "D", T_D585), agentStarted("D", "s1")]);
    const s = reduceFlowsSessionState([...replayEvents(real3Records([A])), snapshot("D", T_D585, live)]);
    expect(s.flowState?.runId).toBe("D");
    expect(s.lastFlowStartedAt).toBe(T_D585);
  });

  it("flowStates iterates in ascending rank order", () => {
    const s = reduceFlowsSessionState([started("b", "B", 300), started("a", "A", 100), started("c", "C", 200)]);
    expect([...s.flowStates.keys()]).toEqual(["a", "c", "b"]);
  });
});

describe("Dismissal survives replay and closed beats running", () => {
  it("E11: a dashboard-aborted run stays gone, in either order", () => {
    const abort = complete("f", "r9", "aborted", 20);
    for (const events of [
      [started("f", "r9", 10), dismissed("r9"), abort],
      [dismissed("r9"), started("f", "r9", 10), abort],
    ]) {
      const s = reduceFlowsSessionState(events);
      expect(s.flowState?.runId).not.toBe("r9");
      expect([...s.flowStates.values()].some((x) => x.runId === "r9")).toBe(false);
    }
  });

  it("E12: a running snapshot never re-shows a closed run", () => {
    const live = fold([started("f", "R", 10)]);
    const s = reduceFlowsSessionState([dismissed("R"), snapshot("R", 10, live)]);
    expect(s.flowState?.runId).not.toBe("R");
    expect(s.flowState).toBeNull();
  });
});

describe("A live run reattaches from a snapshot", () => {
  const live = () => fold([started("f", "R", 10, ["build", "test"]), agentStarted("R", "build")]);

  it("E13: live events after the snapshot fold on top of it", () => {
    const s = reduceFlowsSessionState([
      snapshot("R", 10, live()),
      ev("flow_agent_complete", 0, { runId: "R", agentName: "build", stepId: "build", result: { success: true } }),
    ]);
    expect(s.flowState?.agents.get("build")?.status).toBe("complete");
    expect(s.flowState?.agents.get("test")?.status).toBe("pending");
  });

  it("E14: only the last snapshot per run is deserialized", () => {
    const first = live();
    const second = reduceFlowEvent(first, ev("flow_agent_complete", 0, { runId: "R", agentName: "build", stepId: "build", result: { success: true } }))!;
    const s = reduceFlowsSessionState([snapshot("R", 10, first), snapshot("R", 10, second)]);
    expect(s.flowState).toEqual(serialize.deserializeFlowState(serialize.serializeFlowState(second)));
    vi.mocked(serialize.deserializeFlowState).mockClear();
    reduceFlowsSessionState([snapshot("R", 10, first), snapshot("R", 10, second)]);
    expect(serialize.deserializeFlowState).toHaveBeenCalledTimes(1);
  });

  it("X1: a malformed snapshot is ignored and the run keeps its state", () => {
    const events = [started("f", "R", 10), agentStarted("R", "s1")];
    const before = reduceFlowsSessionState(events).flowState;
    let s: ReturnType<typeof reduceFlowsSessionState> | undefined;
    expect(() => {
      s = reduceFlowsSessionState([...events, snapshot("R", 10, null)]);
    }).not.toThrow();
    expect(s!.flowState).toEqual(before);
  });

  it("a malformed last snapshot leaves the newest valid one as the seed", () => {
    const s = reduceFlowsSessionState([snapshot("R", 10, live()), complete("f", "R", "success"), snapshot("R", 10, null)]);
    expect(s.flowState?.runId).toBe("R");
    expect(s.flowState?.status).toBe("success");
  });

  it("an earlier, superseded snapshot still counts as the run's first sight (tie-break)", () => {
    const r = fold([started("r", "R", 500)]);
    const s = reduceFlowsSessionState([snapshot("R", 500, r), started("s", "S", 500), snapshot("R", 500, r)]);
    expect(s.flowState?.runId).toBe("S");
  });

  it("a legacy clear-all also closes orphan runs, so a later snapshot never re-shows them", () => {
    const s = reduceFlowsSessionState([agentStarted("R", "s1"), dismissed(), snapshot("R", 10, live())]);
    expect(s.orphanRunIds).toBeUndefined();
    expect(s.flowState).toBeNull();
  });

  it("orphans: an event without a start is an orphan until finished, closed or snapshotted", () => {
    expect(reduceFlowsSessionState([agentStarted("R", "s1")]).orphanRunIds).toEqual(["R"]);
    expect(reduceFlowsSessionState([agentStarted("R", "s1"), complete("f", "R", "success")]).orphanRunIds).toBeUndefined();
    expect(reduceFlowsSessionState([agentStarted("R", "s1"), dismissed("R")]).orphanRunIds).toBeUndefined();
    expect(reduceFlowsSessionState([agentStarted("R", "s1"), snapshot("R", 10, live())]).orphanRunIds).toBeUndefined();
  });
});
