/**
 * Slot-claim predicate for the goal-plugin.
 *
 * `hasGoal` reads the plugin per-session event store synchronously (safe
 * outside React) so the `session-card-badge` slot only mounts `GoalChip`
 * when an active/paused/done snapshot exists.
 *
 * The fold is memoized per event-array reference (stable until the next
 * publish): the slot gate asks on every render and every event batch.
 *
 * See change: add-goal-continuation-plugin, reduce-client-per-event-cost (D5).
 */

import { getSessionEvents } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { DashboardEvent, DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { deriveSnapshot } from "./goal-state.js";

const goalByEvents = new WeakMap<readonly DashboardEvent[], boolean>();

export function hasGoal(session: DashboardSession | null | undefined): boolean {
  if (!session?.id) return false;
  const events = getSessionEvents(session.id);
  let has = goalByEvents.get(events);
  if (has === undefined) {
    has = deriveSnapshot(events) !== null;
    goalByEvents.set(events, has);
  }
  return has;
}
