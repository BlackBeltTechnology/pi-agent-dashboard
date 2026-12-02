/**
 * Flows store policy against the real memory event store (test-plan E24–E26):
 * a run snapshot is stored intact and only the newest per run stays resident;
 * every other flow event keeps the generic caps.
 * See change: fix-flow-reattach-per-run-state (D4).
 */
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { describe, expect, it } from "vitest";
import { createMemoryEventStore } from "../../../server/src/persistence/memory-event-store.js";
import { createPluginPolicyRegistry } from "../../../server/src/plugin-policy-registry.js";
import { FLOW_RUN_SNAPSHOT_EVENT, SNAPSHOT_BUDGET_BYTES } from "../flow-state-serialize.js";
import { FLOWS_STORE_POLICY } from "../server/index.js";

function store(withPolicy = true) {
  const registry = createPluginPolicyRegistry();
  registry.setOwnership("flows", { eventTypes: ["flow_*"], tools: [] });
  if (withPolicy) registry.registerStorePolicy("flows", FLOWS_STORE_POLICY);
  return createMemoryEventStore(() => false, undefined, undefined, undefined, undefined, undefined, undefined, (e) =>
    registry.resolveStorePolicy(e),
  );
}

function snapshotEvent(runId: string, agents = 25): DashboardEvent {
  const deep = { a: { b: { c: { d: { e: { f: "deep" } } } } } };
  const state = {
    flowName: "f",
    task: "",
    status: "running",
    runId,
    agents: Array.from({ length: agents }, (_, i) => [
      `s${i}`,
      {
        agentName: `s${i}`,
        stepId: `s${i}`,
        status: "running",
        blockedBy: [],
        recentTools: [],
        detailHistory: [{ kind: "tool", toolName: "read", input: deep, output: "o".repeat(1000), isError: false }],
      },
    ]),
  };
  return { eventType: FLOW_RUN_SNAPSHOT_EVENT, timestamp: 1, data: { runId, flowName: "f", startedAt: 1, state } } as DashboardEvent;
}

const resident = (s: ReturnType<typeof store>) => s.getEvents("s1", 1).map((e) => e.event);

describe("Run snapshots are stored intact, newest only", () => {
  it("E24: a 25-agent snapshot with deep history is stored unchanged", () => {
    const s = store();
    const ev = snapshotEvent("R");
    expect(JSON.stringify(ev.data).length).toBeLessThanOrEqual(SNAPSHOT_BUDGET_BYTES);
    s.insertEvent("s1", ev);
    const [stored] = resident(s);
    expect(stored.data).toEqual(ev.data);
    const text = JSON.stringify(stored.data);
    expect(text).not.toContain("[array truncated]");
    expect(text).not.toContain("[truncated: deep]");
  });

  it("E24 control: without the policy the generic caps collapse it", () => {
    const s = store(false);
    const ev = snapshotEvent("R");
    s.insertEvent("s1", ev);
    expect(resident(s)[0].data).not.toEqual(ev.data);
  });

  it("E25: a newer snapshot of the same run drops the older one; other runs stay", () => {
    const s = store();
    const s1 = snapshotEvent("R", 2);
    const other = snapshotEvent("X", 2);
    const s2 = snapshotEvent("R", 3);
    s.insertEvent("s1", s1);
    s.insertEvent("s1", other);
    s.insertEvent("s1", s2);
    const left = resident(s).map((e) => [(e.data as { runId: string }).runId, (e.data as { state: { agents: unknown[] } }).state.agents.length]);
    expect(left).toEqual([
      ["X", 2],
      ["R", 3],
    ]);
  });
});

describe("Store policy leaves other flow events alone (E26)", () => {
  it("a flow_tool_result string is still capped (same as without the policy)", () => {
    const outputs = [true, false].map((withPolicy) => {
      const s = store(withPolicy);
      s.insertEvent("s1", { eventType: "flow_tool_result", timestamp: 1, data: { runId: "R", stepId: "a", output: "x".repeat(10_000) } } as DashboardEvent);
      return (resident(s)[0].data as { output: string }).output;
    });
    expect(outputs[0].length).toBeLessThan(4_200);
    expect(outputs[0]).toBe(outputs[1]);
  });
});
