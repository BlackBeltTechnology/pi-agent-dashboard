/**
 * Pure question helpers: remaining-time format, close lines, options summary
 * and the whole-run waiting state. test-plan #E9, #E10 (summary), #E12, #E14.
 * See change: adopt-flow-parent-mailbox (D1).
 */
import { describe, expect, it } from "vitest";
import {
  closeLine,
  formatRemaining,
  nearestExpiry,
  optionsSummary,
  waitingState,
} from "../flow-questions.js";
import type { FlowAgentState, FlowQuestionState, FlowState } from "../types.js";

describe("formatRemaining (E9)", () => {
  it.each([
    [0, "<1m"],
    [59_999, "<1m"],
    [60_000, "1m"],
    [3_599_999, "59m"],
    [3_600_000, "1h 0m"],
    [3_900_000, "1h 5m"],
    [86_399_999, "23h 59m"],
    [86_400_000, "1d 0h"],
    [-1, "due"],
  ])("%i ms → %s", (ms, text) => {
    expect(formatRemaining(1_000_000 + ms, 1_000_000)).toBe(text);
  });
});

const q = (closed: FlowQuestionState["closed"]): FlowQuestionState => ({ id: "q", question: "?", closed });

describe("closeLine (E12)", () => {
  it.each([
    [{ via: "reply", decide: true }, "sent to the fork decider"],
    [{ via: "reply", answer: "REST" }, "answered: REST"],
    [{ via: "reply", answer: ["security", "perf"] }, "answered: security, perf"],
    [{ via: "reply", answer: "" }, "answered"],
    [{ via: "reply", answer: [] }, "answered"],
    [{ via: "reply" }, "answered"],
    [{ via: "timeout", answer: "rework" }, "timed out, took default: rework"],
    [{ via: "timeout" }, "timed out"],
    [{ via: "cancel" }, "cancelled"],
  ] as Array<[NonNullable<FlowQuestionState["closed"]>, string]>)("%j → %s", (closed, line) => {
    expect(closeLine(q(closed))).toBe(line);
  });

  it("an open question has no close line", () => {
    expect(closeLine(q(undefined))).toBe("");
  });
});

describe("optionsSummary (E10)", () => {
  it.each([
    [undefined, "free answer"],
    [[], "free answer"],
    [["REST"], "REST"],
    [["a".repeat(16), "b".repeat(16), "c".repeat(16), "d".repeat(16)], ["a", "b", "c", "d"].map((c) => c.repeat(16)).join(" · ")],
    [["a", "b", "c", "d", "e"], "5 options"],
    [["x".repeat(17)], "1 options"],
  ] as Array<[string[] | undefined, string]>)("%j → %s", (options, text) => {
    expect(optionsSummary(options)).toBe(text);
  });
});

function card(stepId: string, status: FlowAgentState["status"], extra: Partial<FlowAgentState> = {}): FlowAgentState {
  return { agentName: stepId, stepId, status, blockedBy: [], recentTools: [], detailHistory: [], ...extra };
}
function state(cards: FlowAgentState[], questions: FlowQuestionState[], groups?: FlowState["groups"]): FlowState {
  return {
    flowName: "f",
    task: "t",
    status: "running",
    agents: new Map(cards.map((c) => [c.stepId, c])),
    questions: Object.fromEntries(questions.map((x) => [x.id, x])),
    ...(groups ? { groups } : {}),
  };
}
const open = (id: string, stepId: string, extra: Partial<FlowQuestionState> = {}): FlowQuestionState => ({
  id,
  stepId,
  question: "?",
  ...extra,
});

describe("waitingState (E14)", () => {
  it("(a) running, no open question → null", () => {
    expect(waitingState(state([card("implement", "running")], []))).toBeNull();
  });
  it("(b) the only running card asks → waiting, 1", () => {
    expect(waitingState(state([card("implement", "running")], [open("q1", "implement")]))).toEqual({ kind: "waiting", n: 1 });
  });
  it("(c) another step still works → mixed, 1", () => {
    expect(
      waitingState(state([card("implement", "running"), card("migrate", "running")], [open("q1", "implement")])),
    ).toEqual({ kind: "mixed", n: 1 });
  });
  it("(d) fan-out item 0 asks and item 1 runs → mixed", () => {
    const items = [card("review", "running", { itemIndex: 0 }), card("review", "running", { itemIndex: 1 })];
    const s = state([card("review", "running")], [open("q1", "review", { item: { index: 0 } })], { review: items });
    expect(waitingState(s)?.kind).toBe("mixed");
  });
  it("(e) an open question and no running card → waiting", () => {
    expect(waitingState(state([card("implement", "complete")], [open("q1", "gate")]))?.kind).toBe("waiting");
  });
  it("a closed question never waits; a finished run never waits", () => {
    expect(waitingState(state([card("implement", "running")], [open("q1", "implement", { closed: { via: "reply" } })]))).toBeNull();
    expect(waitingState({ ...state([card("implement", "running")], [open("q1", "implement")]), status: "success" })).toBeNull();
  });
});

describe("nearestExpiry", () => {
  it("takes the smallest expiresAt of open questions only", () => {
    const s = state([], [
      open("a", "x", { expiresAt: 500 }),
      open("b", "x", { expiresAt: 100, closed: { via: "reply" } }),
      open("c", "x", { expiresAt: 300 }),
      open("d", "x"),
    ]);
    expect(nearestExpiry(s)).toBe(300);
    expect(nearestExpiry(state([], [open("d", "x")]))).toBeUndefined();
  });
});
