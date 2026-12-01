/**
 * Parent-mailbox questions fold into the run's FlowState: open / close, the
 * ignore rules, first close wins, no reopen, the runId guard, the terminal
 * freeze and the run-end cancel. test-plan #E1–#E7, #X3.
 * See change: adopt-flow-parent-mailbox (D1).
 */
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { describe, expect, it } from "vitest";
import { flowStateToGraphSteps } from "../client/FlowGraph.js";
import { closeLine, openQuestionsFor, questionHistoryFor } from "../flow-questions.js";
import { reduceFlowEvent } from "../reducer.js";
import type { FlowState } from "../types.js";

function ev(type: string, data: Record<string, unknown>): DashboardEvent {
  return { seq: 1, timestamp: 0, sessionId: "s1", eventType: type, data } as unknown as DashboardEvent;
}

function fold(events: Array<[string, Record<string, unknown>]>, from: FlowState | null = null): FlowState {
  let s: FlowState | null = from;
  for (const [t, d] of events) s = reduceFlowEvent(s, ev(t, d));
  return s as FlowState;
}

const start = (runId?: string): Array<[string, Record<string, unknown>]> => [
  [
    "flow_started",
    {
      flowName: "ship",
      task: "t",
      ...(runId ? { runId } : {}),
      steps: [{ id: "implement", stepType: "agent", agent: "implementer", blockedBy: [] }],
    },
  ],
  ["flow_agent_started", { agentName: "implementer", stepId: "implement" }],
];

const ask = (id: string, extra: Record<string, unknown> = {}): [string, Record<string, unknown>] => [
  "flow_question",
  { question_id: id, stepId: "implement", question: "REST or tRPC?", options: ["REST", "tRPC"], ...extra },
];

describe("flow reducer: questions (E1)", () => {
  it("starts empty and opens then closes a question with its answer", () => {
    expect(fold(start()).questions).toEqual({});
    const s = fold([...start(), ask("q1", { expiresAt: 1000 }), ["flow_answer", { question_id: "q1", via: "reply", answer: "REST" }]]);
    expect(s.questions?.q1.closed).toEqual({ via: "reply", answer: "REST" });
    expect(s.questions?.q1.expiresAt).toBe(1000);
    expect(questionHistoryFor(s, "implement")).toHaveLength(1);
    expect(openQuestionsFor(s, "implement")).toEqual([]);
  });

  it("records notes and decide on the close", () => {
    const s = fold([...start(), ask("q1"), ["flow_answer", { question_id: "q1", via: "reply", decide: true, notes: "n" }]]);
    expect(s.questions?.q1.closed).toEqual({ via: "reply", decide: true, notes: "n" });
  });
});

describe("flow reducer: ignore rules (E2)", () => {
  it("malformed or unknown events leave the state deep-equal", () => {
    const s = fold([...start(), ask("q1")]);
    for (const d of [{}, { question_id: 7 }, { question_id: "zz" }]) {
      expect(reduceFlowEvent(s, ev("flow_answer", d))).toEqual(s);
    }
    expect(reduceFlowEvent(s, ev("flow_question", {}))).toEqual(s);
  });
});

describe("flow reducer: question state only moves forward", () => {
  it("E3: first close wins", () => {
    const s = fold([
      ...start(),
      ask("q1"),
      ["flow_answer", { question_id: "q1", via: "timeout", answer: "rework" }],
      ["flow_answer", { question_id: "q1", via: "reply", answer: "REST" }],
    ]);
    expect(s.questions?.q1.closed).toEqual({ via: "timeout", answer: "rework" });
  });

  it("E4: a repeated flow_question does not reopen", () => {
    const s = fold([...start(), ask("q1"), ["flow_answer", { question_id: "q1", via: "reply" }], ask("q1")]);
    expect(s.questions?.q1.closed).toBeDefined();
    expect(openQuestionsFor(s, "implement")).toEqual([]);
  });

  it("E5: another run's question is ignored; absent run id accepts", () => {
    const withRun = fold([...start("r2"), ask("q9", { runId: "r1" })]);
    expect(withRun.questions?.q9).toBeUndefined();
    const noRun = fold([...start(), ask("q9", { runId: "r1" })]);
    expect(noRun.questions?.q9).toBeDefined();
  });

  it("E6: a terminal run is frozen", () => {
    const s = fold([...start(), ["flow_complete", { status: "success" }], ask("q5")]);
    expect(s.questions?.q5).toBeUndefined();
    expect(flowStateToGraphSteps(s).some((g) => g.asking)).toBe(false);
  });
});

describe("flow reducer: run end closes leftovers (E7, X3)", () => {
  it("a non-rejected complete cancels open questions; a rejected one does not", () => {
    const open = fold([...start(), ask("q1")]);
    const done = fold([["flow_complete", { status: "success" }]], open);
    expect(done.questions?.q1.closed?.via).toBe("cancel");
    const rejected = fold([["flow_complete", { status: "rejected" }]], open);
    expect(rejected.questions?.q1.closed).toBeUndefined();
  });

  it("X3: a lost answer reads cancelled and no node asks", () => {
    const s = fold([...start(), ask("q1"), ["flow_complete", { status: "success" }]]);
    expect(closeLine(s.questions!.q1)).toBe("cancelled");
    expect(questionHistoryFor(s, "implement").map((q) => closeLine(q))).toEqual(["cancelled"]);
    expect(flowStateToGraphSteps(s).some((g) => g.asking)).toBe(false);
  });

  it("closed questions keep their close at run end", () => {
    const s = fold([
      ...start(),
      ask("q1"),
      ["flow_answer", { question_id: "q1", via: "reply", answer: "REST" }],
      ["flow_complete", { status: "error" }],
    ]);
    expect(s.questions?.q1.closed).toEqual({ via: "reply", answer: "REST" });
  });
});

describe("flow reducer: item questions", () => {
  it("routes item.index onto the item card", () => {
    const s = fold([...start(), ask("q1", { stepId: "review", item: { index: 2, count: 3 } })]);
    expect(openQuestionsFor(s, "review")).toEqual([]);
    expect(openQuestionsFor(s, "review", 2)).toHaveLength(1);
  });
});
