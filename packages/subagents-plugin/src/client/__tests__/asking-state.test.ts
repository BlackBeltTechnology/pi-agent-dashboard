/**
 * Asking state (forwarded `subagent_question` / `subagent_answer`) and the quiet-snapshot
 * branch of the registry reconcile.
 *
 * See change: background-subagent-ux (test-plan #F1–#F4, #X4, #X5).
 * See change: fix-background-subagent-ux-regressions (test-plan #X5: spawn snapshot reuse).
 */
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { describe, expect, it } from "vitest";
import type { SubagentState } from "../../subagent-types.js";
import { subagentSlot, subagentsOf } from "../pluginState.js";
import { type PluginSubagentState, sessionEventReducer } from "../sessionEventReducer.js";
import { type AgentFinalizerState, toolRowFinalizers } from "../toolRowFinalizer.js";

const finalizer = toolRowFinalizers[0];
const ev = (eventType: string, data: Record<string, unknown>, timestamp = 1000): DashboardEvent => ({ eventType, timestamp, data });
const sub = (id: string, status: SubagentState["status"], extra: Partial<PluginSubagentState> = {}): PluginSubagentState => ({
  id,
  type: "t",
  description: "d",
  status,
  background: true,
  ...extra,
});
const stateOf = (subs: PluginSubagentState[]): AgentFinalizerState => {
  const subagents = new Map<string, SubagentState>();
  for (const s of subs) subagents.set(s.id, s);
  return { pluginState: subagentSlot(subagents), messages: [], toolCalls: new Map() };
};
const reduce = (s: AgentFinalizerState, e: DashboardEvent): AgentFinalizerState =>
  finalizer.onSessionEvent!(s, e) ?? (sessionEventReducer.reduce(s, e) as AgentFinalizerState);
const get = (s: AgentFinalizerState, id = "A") => subagentsOf(s).get(id) as PluginSubagentState | undefined;
const question = (qid: string, t = 1000) => ev("subagent_question", { id: "bg-9f01de", agentId: "A", question_id: qid, run: 1 }, t);
const answer = (qid: string, t = 1000) => ev("subagent_answer", { id: "bg-9f01de", agentId: "A", question_id: qid, via: "reply" }, t);

describe("asking state (subagent_question / subagent_answer)", () => {
  it("question then answer: asking with the bg id, then running (#F1)", () => {
    let s = stateOf([sub("A", "running")]);
    s = reduce(s, question("q3", 100));
    expect(get(s)).toMatchObject({ status: "running", backgroundId: "bg-9f01de", asking: { questionId: "q3" } });
    s = reduce(s, answer("q3", 200));
    expect(get(s)?.status).toBe("running");
    expect(get(s)?.asking).toBeUndefined();
    expect(get(s)?.backgroundId).toBe("bg-9f01de");
  });

  it("ignores a question that lands after the row ended (#F2)", () => {
    const s = stateOf([sub("A", "completed", { result: "ok" })]);
    const next = reduce(s, question("q3"));
    expect(get(next)?.status).toBe("completed");
    expect(get(next)?.asking).toBeUndefined();
  });

  it.each([
    ["completed", ev("subagent_completed", { id: "A", result: "ok" }, 2000), "completed"],
    ["failed", ev("subagent_failed", { id: "A", error: "boom" }, 2000), "failed"],
    [
      "untracked heal",
      ev("subagent_registry_snapshot", { scope: "registry", kind: "init", entries: [], takenAt: 2000 }, 2005),
      "failed",
    ],
  ])("every terminal clears asking: %s (#F3)", (_label, terminal, status) => {
    let s = stateOf([sub("A", "running", { lastFrameAt: 100 })]);
    s = reduce(s, question("q3", 100));
    expect(get(s)?.asking).toBeDefined();
    s = reduce(s, terminal);
    expect(get(s)?.status).toBe(status);
    expect(get(s)?.asking).toBeUndefined();
  });

  it("live and replayed frames reach the same asking state (#F4)", () => {
    const frames = [
      ev("subagent_created", { id: "A", type: "Audit", description: "d", details: { background: true } }, 100),
      ev("subagent_started", { id: "A", details: { background: true } }, 200),
      question("q3", 300),
      answer("q3", 400),
      question("q5", 500),
    ];
    const live = frames.reduce(reduce, stateOf([]));
    const replayed = [...frames].reduce(reduce, stateOf([]));
    expect(subagentsOf(replayed)).toEqual(subagentsOf(live));
    expect(get(live)).toMatchObject({ status: "running", asking: { questionId: "q5" } });
  });
});

describe("quiet registry snapshot (kind: quiet)", () => {
  const snap = (kind: "init" | "quiet", entries: Array<Record<string, unknown>>, takenAt = 2000) =>
    ev("subagent_registry_snapshot", { scope: "registry", kind, entries, takenAt }, takenAt + 5);

  it("never ends a row by absence; an init snapshot still does (#X4)", () => {
    let s = stateOf([sub("A", "running", { lastFrameAt: 100 }), sub("B", "running", { lastFrameAt: 100 })]);
    s = reduce(s, snap("quiet", []));
    s = reduce(s, snap("quiet", [{ agentId: "B", status: "running" }]));
    expect(get(s, "A")?.status).toBe("running");
    expect(get(s, "B")?.status).toBe("running");
    s = reduce(s, snap("init", [], 3000));
    expect(get(s, "A")).toMatchObject({ status: "failed", healedBy: "untracked" });
    expect(get(s, "B")).toMatchObject({ status: "failed", healedBy: "untracked" });
  });

  it("applies a listed terminal status (#X5)", () => {
    const s = reduce(stateOf([sub("A", "running", { lastFrameAt: 100 })]), snap("quiet", [{ agentId: "A", status: "completed" }]));
    expect(get(s)?.status).toBe("completed");
  });

  it("stores the bg id and the parsed question from snapshot entries", () => {
    const s = reduce(
      stateOf([sub("A", "running", { lastFrameAt: 100 })]),
      snap("quiet", [{ agentId: "A", id: "bg-1", status: "running", asking: { questionId: "q3", question: "Include tests?" } }]),
    );
    expect(get(s)).toMatchObject({ status: "running", backgroundId: "bg-1", asking: { questionId: "q3", question: "Include tests?" } });
  });

  it("a spawn snapshot links the bg id and leaves unlisted rows untouched (fix #X5)", () => {
    let s = stateOf([sub("A", "created", { lastFrameAt: 100 }), sub("B", "running", { lastFrameAt: 100 })]);
    s = reduce(s, snap("quiet", [{ agentId: "A", id: "bg-1", status: "running" }]));
    expect(get(s, "A")?.backgroundId).toBe("bg-1");
    expect(get(s, "B")?.status).toBe("running");
    expect(get(s, "B")?.healedBy).toBeUndefined();
  });
});
