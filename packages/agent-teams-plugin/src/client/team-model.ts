/**
 * The one derivation of a team snapshot shared by every surface (Team view route,
 * docked panel, composer chip, TEAM card section): live / working members, done / total
 * tasks, the task a member works on, and who needs attention. Pure plus one memo hook.
 * See change: agent-teams-docked-panel (design "Share one view-model with the route").
 */
import { useMemo } from "react";
import type { SnapshotMember, SnapshotTask } from "../shared/snapshot.js";
import type { TeamUiSnapshot } from "../shared/ui-protocol.js";

const numeric = (id: string): number => (/^\d+$/.test(id) ? Number(id) : Number.POSITIVE_INFINITY);

/** In-progress tasks a member owns, lowest id first (ties by string order). */
export function currentTasks(tasks: readonly SnapshotTask[], member: string): SnapshotTask[] {
  return tasks.filter((t) => t.status === "in_progress" && t.owner === member).sort((a, b) => numeric(a.id) - numeric(b.id) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** A member the user should look at: disconnected, failed, or running without its guard. */
export function needsAttention(m: Pick<SnapshotMember, "status" | "degraded">): boolean {
  return m.status === "disconnected" || m.status === "failed" || Boolean(m.degraded);
}

export interface TeamModel {
  /** Members still part of the team (not gone, not failed). */
  live: number;
  /** Members running a turn. */
  working: number;
  /** Members that need attention. */
  attention: number;
  done: number;
  total: number;
  /** Title of the task a member works on now. */
  taskOf: (name: string) => string | undefined;
}

type ModelInput = Pick<TeamUiSnapshot, "members" | "tasks">;

export function teamModel(snap: ModelInput): TeamModel {
  return {
    live: snap.members.filter((m) => m.status !== "gone" && m.status !== "failed").length,
    working: snap.members.filter((m) => m.status === "busy").length,
    attention: snap.members.filter(needsAttention).length,
    done: snap.tasks.filter((t) => t.status === "completed").length,
    total: snap.tasks.length,
    taskOf: (name) => currentTasks(snap.tasks, name)[0]?.title,
  };
}

/** Memoised on the snapshot reference (the store keeps it stable on a 304). */
export function useTeamModel(snap: ModelInput): TeamModel {
  return useMemo(() => teamModel(snap), [snap]);
}
