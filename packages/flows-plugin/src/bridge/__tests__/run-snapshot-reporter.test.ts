/**
 * Bridge active-run snapshot (test-plan E18–E22, P1, X2, X3): on each report
 * ask the bridge reports only the run active in this pi process, rebuilt from
 * its own session entries, debounced 300 ms, never throwing.
 * See change: fix-flow-reattach-per-run-state (D3, D4).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PluginForwardRegistry } from "../../../../extension/src/plugin-event-forward-registry.js";
import { REAL3_RUNS, real3Records, runRecords, sessionEntries, T_D585 } from "../../__tests__/real3-fixture.js";
import { FLOW_CATALOG_CHANNEL } from "../../flow-catalog-contract.js";
import { FLOW_FILES_REQUEST_EVENT } from "../../flow-files-contract.js";
import { deserializeFlowState, type RunSnapshotData, SNAPSHOT_BUDGET_BYTES } from "../../flow-state-serialize.js";
import activate from "../index.js";
import { buildRunSnapshot, RUN_SNAPSHOT_CHANNEL, startRunSnapshotReporter } from "../run-snapshot-reporter.js";

type Handler = (...args: unknown[]) => void;

function fakePi() {
  const emitted: Array<{ channel: string; data: unknown }> = [];
  const busHandlers = new Map<string, Handler[]>();
  const piHandlers = new Map<string, Handler[]>();
  const add = (m: Map<string, Handler[]>, name: string, h: Handler) => m.set(name, [...(m.get(name) ?? []), h]);
  const pi = {
    emitted,
    on: (name: string, h: Handler) => add(piHandlers, name, h),
    fire: (name: string, ...args: unknown[]) => {
      for (const h of piHandlers.get(name) ?? []) h(...args);
    },
    events: {
      emit: (channel: string, data: unknown) => {
        emitted.push({ channel, data });
        for (const h of busHandlers.get(channel) ?? []) h(data);
      },
      on: (channel: string, h: Handler) => {
        add(busHandlers, channel, h);
        return () => busHandlers.set(channel, (busHandlers.get(channel) ?? []).filter((x) => x !== h));
      },
    },
  };
  return pi;
}

const snapshots = (pi: ReturnType<typeof fakePi>) =>
  pi.emitted.filter((e) => e.channel === RUN_SNAPSHOT_CHANNEL).map((e) => e.data as RunSnapshotData);

function setup(getEntries?: () => unknown[]) {
  const pi = fakePi();
  startRunSnapshotReporter(pi);
  if (getEntries) pi.fire("session_start", { type: "session_start" }, { sessionManager: { getEntries } });
  return pi;
}
const ask = (pi: ReturnType<typeof fakePi>) => pi.events.emit(FLOW_FILES_REQUEST_EVENT, {});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("Bridge reports the active run", () => {
  it("E18: one snapshot of d585f5b9 with its start time and only its own cards", () => {
    const entries = sessionEntries(real3Records());
    const pi = setup(() => entries);
    pi.events.emit("flow:flow-started", { runId: "d585f5b9", flowName: "batch:apply" });
    ask(pi);
    vi.advanceTimersByTime(299);
    expect(snapshots(pi)).toHaveLength(0);
    vi.advanceTimersByTime(1);
    const snaps = snapshots(pi);
    expect(snaps).toHaveLength(1);
    expect(snaps[0].runId).toBe("d585f5b9");
    expect(snaps[0].startedAt).toBe(T_D585);
    const state = deserializeFlowState(snaps[0].state)!;
    expect([...state.agents.keys()]).toEqual(REAL3_RUNS[2].steps);
    expect(state.status).toBe("running");
    expect(state.runId).toBe("d585f5b9");
  });

  it("E19: a completed run is not reported", () => {
    const pi = setup(() => sessionEntries(real3Records()));
    pi.events.emit("flow:flow-started", { runId: "d585f5b9" });
    pi.events.emit("flow:complete", { runId: "d585f5b9", status: "success" });
    ask(pi);
    vi.advanceTimersByTime(300);
    expect(snapshots(pi)).toHaveLength(0);
  });

  it("E20: a rejection (no runId) keeps the run active", () => {
    const pi = setup(() => sessionEntries(real3Records()));
    pi.events.emit("flow:flow-started", { runId: "d585f5b9" });
    pi.events.emit("flow:complete", { status: "rejected", flowName: "x" });
    ask(pi);
    vi.advanceTimersByTime(300);
    expect(snapshots(pi).map((s) => s.runId)).toEqual(["d585f5b9"]);
  });

  it("E21: a persisted run never started in this process is not reported", () => {
    const pi = setup(() => sessionEntries(real3Records()));
    ask(pi);
    vi.advanceTimersByTime(300);
    expect(snapshots(pi)).toHaveLength(0);
  });

  it("E22: a run completing during the debounce is not reported", () => {
    const pi = setup(() => sessionEntries(real3Records()));
    pi.events.emit("flow:flow-started", { runId: "d585f5b9" });
    ask(pi);
    vi.advanceTimersByTime(100);
    pi.events.emit("flow:complete", { runId: "d585f5b9", status: "aborted" });
    vi.advanceTimersByTime(200);
    expect(snapshots(pi)).toHaveLength(0);
  });

  it("session_shutdown clears the active run", () => {
    const pi = setup(() => sessionEntries(real3Records()));
    pi.events.emit("flow:flow-started", { runId: "d585f5b9" });
    pi.fire("session_shutdown", {});
    ask(pi);
    vi.advanceTimersByTime(300);
    expect(snapshots(pi)).toHaveLength(0);
  });
});

describe("Bridge snapshot build (P1 outcome)", () => {
  // The ≤ 50 ms median build-time bound lives in `run-snapshot-reporter.budget.test.ts` (budget lane).
  it("builds a ~2 MB run behind 20 000 unrelated entries into a snapshot within SNAPSHOT_BUDGET_BYTES", () => {
    const unrelated = Array.from({ length: 20_000 }, (_, i) => ({ type: "message", id: `m${i}`, message: { role: "user", content: "x" } }));
    const run = runRecords({ ...REAL3_RUNS[2], outputBytes: 4_800 });
    const entries = [...unrelated, ...sessionEntries(run)];
    expect(JSON.stringify(entries).length).toBeGreaterThan(1_900_000);
    const snap = buildRunSnapshot(entries, "d585f5b9");
    expect(snap).toBeDefined();
    expect(JSON.stringify(snap).length).toBeLessThanOrEqual(SNAPSHOT_BUDGET_BYTES);
  });
});

describe("Bridge snapshot never throws (X2)", () => {
  it("a throwing getEntries or a missing sessionManager emits nothing; the catalog still publishes", () => {
    for (const getEntries of [
      () => {
        throw new Error("boom");
      },
      undefined,
    ]) {
      const pi = fakePi();
      pi.events.on("flow:list-flows", (probe) => {
        (probe as { flows?: unknown[] }).flows = [];
      });
      activate(pi);
      if (getEntries) pi.fire("session_start", { type: "session_start" }, { sessionManager: { getEntries } });
      pi.events.emit("flow:flow-started", { runId: "R" });
      pi.emitted.length = 0;
      expect(() => {
        ask(pi);
        vi.advanceTimersByTime(300);
      }).not.toThrow();
      expect(snapshots(pi)).toHaveLength(0);
      expect(pi.emitted.some((e) => e.channel === FLOW_CATALOG_CHANNEL)).toBe(true);
    }
  });
});

describe("Bridge snapshot while not connected (X3)", () => {
  it("is retained and flushed behind earlier buffered run events", () => {
    const pi = fakePi();
    let connected = false;
    const sent: string[] = [];
    const registry = new PluginForwardRegistry(pi.events, {
      send: (eventType) => sent.push(eventType),
      isSessionReady: () => true,
      isActive: () => true,
      isConnected: () => connected,
      isCoreChannel: () => false,
    });
    registry.attach();
    registry.setOwnership({ eventTypes: { "flow_*": "flows" } });
    activate(pi);
    pi.events.emit("flow:agent-started", { runId: "R", stepId: "s1" });
    pi.events.emit(RUN_SNAPSHOT_CHANNEL, { runId: "R", flowName: "f", startedAt: 1, state: {} });
    expect(sent.filter((t) => t.startsWith("flow_") && t !== "flow_catalog")).toEqual([]);
    connected = true;
    registry.flush();
    expect(sent.filter((t) => t === "flow_agent_started" || t === "flow_run_snapshot")).toEqual(["flow_agent_started", "flow_run_snapshot"]);
  });
});

describe("Flows bridge reports its active run as background work", () => {
  const BW_PROBE = "dashboard:background-work";
  const BW_CHANGED = "dashboard:background-work-changed";
  const probe = (pi: ReturnType<typeof fakePi>) => {
    const p = { entries: [] as unknown[] };
    pi.events.emit(BW_PROBE, p);
    return p.entries;
  };
  const changes = (pi: ReturnType<typeof fakePi>) => pi.emitted.filter((e) => e.channel === BW_CHANGED).length;

  it("E27: active run answers {flow,1,label} + change signal; complete clears + signals (test-plan #E27)", () => {
    const pi = setup();
    expect(probe(pi)).toEqual([]);
    pi.events.emit("flow:flow-started", { runId: "R", flowName: "batch:apply" });
    expect(probe(pi)).toEqual([{ kind: "flow", count: 1, label: "batch:apply" }]);
    expect(changes(pi)).toBe(1);
    pi.events.emit("flow:complete", { runId: "R" });
    expect(probe(pi)).toEqual([]);
    expect(changes(pi)).toBe(2);
  });

  it("E27: pushes (never replaces) alongside another responder (test-plan #E27)", () => {
    const pi = setup();
    pi.events.emit("flow:flow-started", { runId: "R", flowName: "f" });
    const p = { entries: [{ kind: "subagent", count: 2 }] as unknown[] };
    pi.events.emit(BW_PROBE, p);
    expect(p.entries).toHaveLength(2);
  });

  it("E27: session_shutdown clears the run and signals (test-plan #E27)", () => {
    const pi = setup();
    pi.events.emit("flow:flow-started", { runId: "R", flowName: "f" });
    pi.fire("session_shutdown", {});
    expect(probe(pi)).toEqual([]);
    expect(changes(pi)).toBe(2);
  });

  it("E27: a rejection (no runId) is not background work (test-plan #E27)", () => {
    const pi = setup();
    pi.events.emit("flow:flow-started", { flowName: "f" });
    expect(probe(pi)).toEqual([]);
    expect(changes(pi)).toBe(0);
  });
});
