/**
 * Shared team view-model (task 1.2): counts, attention and the current task for every
 * member / team status, in-process members and an empty team.
 * See change: agent-teams-docked-panel.
 */
import { describe, expect, it } from "vitest";
import type { MemberStatus, TeamStatus } from "../../shared/types.js";
import { MEMBER_STATUS, TEAM_STATUS } from "../status-map.js";
import { needsAttention, teamModel } from "../team-model.js";
import { member, snap, task } from "./view-fixtures.js";

const EXPECTED: Record<MemberStatus, { live: number; working: number; attention: number }> = {
  spawning: { live: 1, working: 0, attention: 0 },
  idle: { live: 1, working: 0, attention: 0 },
  busy: { live: 1, working: 1, attention: 0 },
  shutdown_pending: { live: 1, working: 0, attention: 0 },
  disconnected: { live: 1, working: 0, attention: 1 },
  gone: { live: 0, working: 0, attention: 0 },
  failed: { live: 0, working: 0, attention: 1 },
};

describe("teamModel", () => {
  it.each(Object.keys(MEMBER_STATUS) as MemberStatus[])("counts one %s member", (status) => {
    expect(teamModel(snap({ members: [member("a", status)] }))).toMatchObject(EXPECTED[status]);
  });

  it.each(Object.keys(TEAM_STATUS) as TeamStatus[])("derives the same counts in a %s team", (status) => {
    expect(teamModel(snap({ status }))).toMatchObject({ live: 2, working: 1, attention: 0, done: 1, total: 3 });
  });

  it("counts a degraded member as needing attention once, whatever its status", () => {
    expect(needsAttention({ status: "idle", degraded: "guard_unavailable" })).toBe(true);
    expect(teamModel(snap({ members: [member("a", "failed", { degraded: "x" })] })).attention).toBe(1);
  });

  it("treats in-process members like session members", () => {
    expect(teamModel(snap({ members: [member("a", "busy", { childAgentId: "c1" }), member("b", "spawning", { queuePosition: 1 })] }))).toMatchObject({ live: 2, working: 1 });
  });

  it("an empty team is all zeros", () => {
    const m = teamModel(snap({ members: [], tasks: [] }));
    expect(m).toMatchObject({ live: 0, working: 0, attention: 0, done: 0, total: 0 });
    expect(m.taskOf("alice")).toBeUndefined();
  });

  it("names the lowest-id task in progress, and only the member's own", () => {
    const m = teamModel(snap({ tasks: [task("10", "in_progress", { owner: "alice", title: "ten" }), task("9", "in_progress", { owner: "alice", title: "nine" }), task("1", "completed", { owner: "alice" })] }));
    expect(m.taskOf("alice")).toBe("nine");
    expect(m.taskOf("bob")).toBeUndefined();
  });
});
