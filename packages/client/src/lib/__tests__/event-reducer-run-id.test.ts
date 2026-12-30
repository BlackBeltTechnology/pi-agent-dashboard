/**
 * Run marker: a real `agent_start` names the current run, tool rows carry it,
 * and the synthetic start of a mid-turn reconnect keeps it.
 * See change: keep-last-tool-call-open (design D2, test-plan #F8).
 */
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { describe, expect, it } from "vitest";
import { createInitialState, reduceEvent, type SessionState } from "../chat/event-reducer.js";

function ev(eventType: string, timestamp: number, data: Record<string, unknown> = {}): DashboardEvent {
  return { eventType, timestamp, data } as DashboardEvent;
}
const fold = (events: DashboardEvent[], from: SessionState = createInitialState()) =>
  events.reduce((s, e) => reduceEvent(s, e), from);
const rowRun = (s: SessionState, toolCallId: string) => s.messages.find((m) => m.toolCallId === toolCallId)?.runId;

describe("F8: session run marker", () => {
  it("stamps tool rows with the run of the last real agent_start", () => {
    const first = fold([ev("agent_start", 100), ev("tool_execution_start", 110, { toolCallId: "a", toolName: "read" })]);
    expect(first.runId).toBe(100);
    const second = fold(
      [ev("agent_settled", 120), ev("agent_start", 200), ev("tool_execution_start", 210, { toolCallId: "b", toolName: "read" })],
      first,
    );
    expect(second.runId).toBe(200);
    expect(rowRun(second, "a")).toBe(100);
    expect(rowRun(second, "b")).toBe(200);
  });

  it("a synthetic agent_start keeps the current run", () => {
    const s = fold([
      ev("agent_start", 100),
      ev("tool_execution_start", 110, { toolCallId: "a", toolName: "read" }),
      ev("agent_start", 300, { synthetic: true }),
    ]);
    expect(s.runId).toBe(100);
    expect(s.status).toBe("streaming");
  });

  it("history without a run start leaves the run unknown", () => {
    const s = fold([
      ev("tool_execution_start", 110, { toolCallId: "a", toolName: "read" }),
      ev("agent_start", 300, { synthetic: true }),
    ]);
    expect(s.runId).toBeUndefined();
    expect(rowRun(s, "a")).toBeUndefined();
  });
});
