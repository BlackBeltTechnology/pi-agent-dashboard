/**
 * A steered background subagent runs again after its previous run completed.
 * The producer emits `subagent_completed` per run, then `subagent_started` for
 * the next run with a later `slotGrantedAt`. The row must go back to running,
 * and the next `subagent_completed` must end it again.
 */
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { describe, expect, it } from "vitest";
import { createInitialState, reduceEvent } from "../../../client/src/lib/chat/event-reducer.js";
import { subagentsOf } from "../test-support/client-reducer-slice.js";

const ev = (eventType: string, data: Record<string, unknown>, timestamp: number): DashboardEvent =>
  ({ eventType, timestamp, data }) as DashboardEvent;
const fold = (events: DashboardEvent[]) => events.reduce((s, e) => reduceEvent(s, e), createInitialState());
const bg = { agentId: "a", background: true };
const started = (slotGrantedAt: number, ts: number) =>
  ev("subagent_started", { id: "a", type: "react", description: "d", details: { ...bg, status: "running", slotGrantedAt } }, ts);
const completed = (slotGrantedAt: number, ts: number, result: string) =>
  ev("subagent_completed", { id: "a", result, details: { ...bg, status: "completed", slotGrantedAt } }, ts);

describe("background subagent continued by steer", () => {
  it("a new run revives a completed row, and its end completes it again", () => {
    let s = fold([started(100, 100), completed(100, 200, "run 1")]);
    expect(subagentsOf(s).get("a")?.status).toBe("completed");

    s = [started(300, 300)].reduce((x, e) => reduceEvent(x, e), s);
    expect(subagentsOf(s).get("a")?.status).toBe("running");

    s = [completed(300, 400, "run 2")].reduce((x, e) => reduceEvent(x, e), s);
    expect(subagentsOf(s).get("a")?.status).toBe("completed");
    expect(subagentsOf(s).get("a")?.result).toBe("run 2");
  });

  it("a late progress frame of the finished run does not revive it", () => {
    let s = fold([started(100, 100), completed(100, 200, "run 1")]);
    s = [started(100, 150)].reduce((x, e) => reduceEvent(x, e), s);
    expect(subagentsOf(s).get("a")?.status).toBe("completed");
  });
});

describe("multi-run ordering", () => {
  const snapshot = (status: string, takenAt: number, ts: number) =>
    ev("subagent_registry_snapshot", { scope: "registry", kind: "quiet", takenAt, background: true, entries: [{ agentId: "a", id: "bg-1", status }] }, ts);

  it("a deferred end of the previous run does not end the next run", () => {
    let s = fold([started(100, 100), started(300, 300)]);
    s = [completed(100, 400, "run 1 late")].reduce((x, e) => reduceEvent(x, e), s);
    expect(subagentsOf(s).get("a")?.status).toBe("running");
  });

  it("a snapshot listing a completed row as running revives it (lost started)", () => {
    let s = fold([started(100, 100), completed(100, 200, "run 1")]);
    s = [snapshot("running", 500, 500)].reduce((x, e) => reduceEvent(x, e), s);
    expect(subagentsOf(s).get("a")?.status).toBe("running");
    expect(subagentsOf(s).get("a")?.result).toBeUndefined();
  });

  it("a snapshot taken before the end does not revive the row", () => {
    let s = fold([started(100, 100), completed(100, 200, "run 1")]);
    s = [snapshot("running", 150, 500)].reduce((x, e) => reduceEvent(x, e), s);
    expect(subagentsOf(s).get("a")?.status).toBe("completed");
  });
});
