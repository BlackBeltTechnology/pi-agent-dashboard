/**
 * Run-snapshot serialization and byte budget (test-plan E15–E17).
 * See change: fix-flow-reattach-per-run-state (D4).
 */
import type { FlowDetailEntry } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { describe, expect, it } from "vitest";
import {
  deserializeFlowState,
  type RunSnapshotData,
  SNAPSHOT_BUDGET_BYTES,
  serializeFlowState,
  trimToBudget,
} from "../flow-state-serialize.js";
import type { FlowAgentState, FlowState } from "../types.js";

const KiB = 1024;
const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

function card(stepId: string, extra: Partial<FlowAgentState> = {}): FlowAgentState {
  return { agentName: stepId, stepId, status: "running", blockedBy: [], recentTools: [], detailHistory: [], ...extra };
}

function sampleState(): FlowState {
  return {
    flowName: "batch:apply",
    task: "t",
    status: "running",
    runId: "r1",
    questions: { q1: { id: "q1", question: "ok?", options: ["y", "n"] } },
    agents: new Map([
      ["a", card("a", { detailHistory: [{ kind: "text", text: "x".repeat(5000) }] })],
      ["b", card("b", { status: "complete", tokens: { input: 1, output: 2 } })],
      ["c", card("c", { nodeKind: "code", recentTools: [{ toolName: "read", inputPreview: "f" }] })],
    ]),
    groups: { b: [card("b[0]", { itemIndex: 0, itemKey: "b[0]" })] },
    dagSteps: [{ id: "a", stepType: "agent", agent: "a", blockedBy: [] }, { id: "c", stepType: "code", blockedBy: ["a"] }],
  };
}

describe("serializeFlowState / deserializeFlowState (E15)", () => {
  it("round-trips through JSON; strings over 4000 chars are capped at 4000", () => {
    const s = sampleState();
    const back = deserializeFlowState(JSON.parse(JSON.stringify(serializeFlowState(s))));
    expect(back).not.toBeNull();
    expect(back!.agents).toBeInstanceOf(Map);
    expect([...back!.agents.keys()]).toEqual(["a", "b", "c"]);
    const expected = sampleState();
    expected.agents.set("a", card("a", { detailHistory: [{ kind: "text", text: "x".repeat(4000) }] }));
    expect(back).toEqual(expected);
  });

  it("returns null for a missing or malformed state", () => {
    expect(deserializeFlowState(undefined)).toBeNull();
    expect(deserializeFlowState({ __truncated: true })).toBeNull();
    expect(deserializeFlowState({ flowName: "f", status: "running", agents: [["a"]] })).toBeNull();
  });
});

/** A snapshot envelope whose JSON is exactly `target` bytes. */
function envelopeOf(target: number): RunSnapshotData {
  const history: FlowDetailEntry[] = [];
  const data: RunSnapshotData = {
    runId: "r1",
    flowName: "f",
    startedAt: 1,
    state: { ...serializeFlowState(sampleState()), agents: [["a", card("a", { detailHistory: history })], ["b", card("b")]] },
  };
  while (bytes(data) < target - 4000) history.push({ kind: "tool", toolName: "read", input: "i", output: "o".repeat(3000), isError: false });
  const last: FlowDetailEntry = { kind: "text", text: "" };
  history.push(last);
  last.text = "p".repeat(target - bytes(data));
  expect(bytes(data)).toBe(target);
  return data;
}

describe("trimToBudget (E16)", () => {
  it("keeps 191 KiB and 192 KiB unchanged; trims 193 KiB to the budget with every card", () => {
    expect(SNAPSHOT_BUDGET_BYTES).toBe(192 * KiB);
    for (const size of [191 * KiB, 192 * KiB]) {
      const d = envelopeOf(size);
      const out = trimToBudget(d);
      expect(out).toBe(d);
      expect(out.state.historyTrimmed).toBeUndefined();
    }
    const over = envelopeOf(193 * KiB);
    const out = trimToBudget(over);
    expect(bytes(out)).toBeLessThanOrEqual(192 * KiB);
    expect(out.state.historyTrimmed).toBe(true);
    expect(out.state.agents.map(([k]) => k)).toEqual(["a", "b"]);
  });
});

describe("trimToBudget trim order (E17)", () => {
  it("empties the oldest tool bodies first and keeps every code-step log byte-identical", () => {
    const tools: FlowDetailEntry[] = Array.from({ length: 6 }, (_, i) => ({
      kind: "tool" as const,
      toolName: `t${i}`,
      input: { path: `f${i}` },
      output: String(i).repeat(50 * KiB),
      isError: false,
    }));
    const logs: FlowDetailEntry[] = [
      { kind: "text", text: "log one" },
      { kind: "text", text: "log two ✓" },
      { kind: "text", text: "l".repeat(3000) },
    ];
    const data: RunSnapshotData = {
      runId: "r1",
      flowName: "f",
      startedAt: 1,
      state: {
        ...serializeFlowState(sampleState()),
        agents: [
          ["a", card("a", { detailHistory: tools })],
          ["c", card("c", { nodeKind: "code", detailHistory: logs })],
        ],
      },
    };
    const out = trimToBudget(data);
    expect(bytes(out)).toBeLessThanOrEqual(SNAPSHOT_BUDGET_BYTES);
    const outTools = out.state.agents[0][1].detailHistory;
    expect(outTools).toHaveLength(6);
    const emptied = outTools.map((e) => e.kind === "tool" && e.input === "" && e.output === "");
    // Emptied entries form a prefix (oldest first), and at least one was emptied.
    expect(emptied[0]).toBe(true);
    expect(emptied.indexOf(false)).toBeGreaterThan(0);
    expect(emptied.slice(emptied.indexOf(false)).every((x) => !x)).toBe(true);
    outTools.forEach((e, i) => expect(e.kind === "tool" && e.toolName).toBe(`t${i}`));
    expect(out.state.agents[1][1].detailHistory).toEqual(logs);
    // Input not mutated.
    expect((data.state.agents[0][1].detailHistory[0] as { output: string }).output).toHaveLength(50 * KiB);
  });
});
