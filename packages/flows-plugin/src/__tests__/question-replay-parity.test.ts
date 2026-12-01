/**
 * Live and replayed questions fold identically: the same `flow_question` /
 * `flow_answer` events, folded live and as persisted `flow-event` records
 * through `replayEntriesAsEvents`, give equal question state (no receive-time
 * fields; countdowns read `expiresAt`). test-plan #E8.
 * See change: adopt-flow-parent-mailbox (D1).
 */
import { replayEntriesAsEvents } from "@blackbelt-technology/pi-dashboard-shared/state-replay.js";
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { describe, expect, it } from "vitest";
import { reduceFlowEvent } from "../reducer.js";
import type { FlowState } from "../types.js";

const EVENTS: Array<[string, Record<string, unknown>]> = [
  [
    "flow_started",
    {
      flowName: "ship",
      task: "t",
      runId: "r1",
      steps: [{ id: "implement", stepType: "agent", agent: "implementer", blockedBy: [] }],
    },
  ],
  ["flow_agent_started", { agentName: "implementer", stepId: "implement", runId: "r1" }],
  [
    "flow_question",
    {
      question_id: "q1",
      runId: "r1",
      stepId: "implement",
      agent: "implementer",
      kind: "agent",
      question: "REST or tRPC?",
      options: ["REST", "tRPC"],
      timeoutS: 3600,
      expiresAt: 1_700_000_000_000,
      context: { values: { api: "unset" } },
    },
  ],
  [
    "flow_question",
    { question_id: "q2", runId: "r1", stepId: "implement", question: "Paginate?", expiresAt: 1_700_000_100_000 },
  ],
  ["flow_answer", { question_id: "q2", stepId: "implement", via: "reply", answer: "REST", notes: "matches /api/*" }],
];

function foldLive(): FlowState {
  let s: FlowState | null = null;
  EVENTS.forEach(([eventType, data], i) => {
    s = reduceFlowEvent(s, { seq: i + 1, timestamp: 1000 + i, sessionId: "s1", eventType, data } as unknown as DashboardEvent);
  });
  return s as unknown as FlowState;
}

function foldReplay(): FlowState {
  const entries = EVENTS.map(([eventType, data], i) => ({
    type: "custom",
    customType: "flow-event",
    timestamp: new Date(5_000_000 + i * 7).toISOString(),
    data: { seq: i + 1, eventType, data },
  }));
  const msgs = replayEntriesAsEvents("s1", entries, undefined, { replayEntryTypes: ["flow-event"] });
  let s: FlowState | null = null;
  for (const m of msgs) {
    const e = m.event as { eventType: string; timestamp: number; data: Record<string, unknown> };
    s = reduceFlowEvent(s, { seq: 0, sessionId: "s1", ...e } as unknown as DashboardEvent);
  }
  return s as unknown as FlowState;
}

describe("question replay parity (E8)", () => {
  it("live and replayed folds give deep-equal questions, incl. expiresAt and answer", () => {
    const live = foldLive();
    const replay = foldReplay();
    expect(live.questions?.q1.expiresAt).toBe(1_700_000_000_000);
    expect(live.questions?.q2.closed).toEqual({ via: "reply", answer: "REST", notes: "matches /api/*" });
    expect(replay.questions).toEqual(live.questions);
  });
});
