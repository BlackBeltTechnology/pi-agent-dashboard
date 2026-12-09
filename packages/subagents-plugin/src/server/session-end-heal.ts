/**
 * Subagent orphan heal, owned by the plugin. On every session end reported by
 * `ctx.onSessionStatusEnded` (unregister, status set to ended, end-reason
 * re-fire; never a relocation) it appends a synthesized `subagent_failed` for
 * every subagent that was created/started and never reached a terminal frame.
 *
 * Idempotent by construction: the appended `subagent_failed` lands in the same
 * stream, so a re-fired end finds nothing open. NOT turn-scoped (a subagent
 * outlives one `agent_start`) and independent of any tool-call `agentId`.
 *
 * Moved from core `session/open-tool-calls.ts`.
 * See change: move-subagents-to-plugin (D4).
 */
import type { ServerPluginContext } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";

const SESSION_ENDED_RESULT = "parent session ended";
const SESSION_ENDED_MARKER = "session_ended";

/** Minimal shape of a stored event (`{ seq, event }`). */
export interface StoredEventLike {
  event: DashboardEvent;
}

/**
 * Subagents whose latest lifecycle frame is `created`/`started`, in first-seen
 * order. A steered background agent starts again after a terminal frame, so a
 * `subagent_started` after its end reopens it. See change: subagent-multi-run-liveness.
 */
export function findOpenSubagents(events: readonly StoredEventLike[]): string[] {
  // Map insertion order = first-seen order; the value is "open after the latest frame".
  const open = new Map<string, boolean>();
  const slot = new Map<string, number>();

  for (const { event } of events) {
    const id = event.data?.id;
    if (typeof id !== "string") continue;
    const t = event.eventType;
    if (t !== "subagent_created" && t !== "subagent_started" && t !== "subagent_completed" && t !== "subagent_failed") continue;
    const later = startsLaterRun(slot.get(id), event);
    const s = slotOf(event);
    if (s !== undefined && s > (slot.get(id) ?? -Infinity)) slot.set(id, s);
    if (!open.has(id)) open.set(id, t === "subagent_created" || t === "subagent_started");
    else if (t === "subagent_completed" || t === "subagent_failed") open.set(id, false);
    // A late duplicate start of a finished run carries no later slot and does not reopen.
    else if (t === "subagent_started" && (open.get(id) || later)) open.set(id, true);
  }

  return [...open].filter(([, isOpen]) => isOpen).map(([id]) => id);
}

/** `details.slotGrantedAt` of a lifecycle frame: each producer run gets a fresh, later slot. */
export function slotOf(event: DashboardEvent): number | undefined {
  const v = (event.data?.details as Record<string, unknown> | undefined)?.slotGrantedAt;
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

/** True for a `subagent_started` of a run later than every frame seen (`prevSlot`) of its agent. */
export function startsLaterRun(prevSlot: number | undefined, event: DashboardEvent): boolean {
  const s = slotOf(event);
  return event.eventType === "subagent_started" && s !== undefined && (prevSlot === undefined || s > prevSlot);
}

/** The synthesized `subagent_failed` that terminates an orphaned subagent. */
export function synthesizeSessionEndedSubagentFail(id: string, now: number): DashboardEvent {
  return {
    eventType: "subagent_failed",
    timestamp: now,
    data: { id, error: SESSION_ENDED_RESULT, healedBy: SESSION_ENDED_MARKER },
  };
}

/** Subscribe the heal to the status-ended seam. Returns the unsubscribe fn. */
export function registerSessionEndHeal(
  ctx: Pick<ServerPluginContext, "onSessionStatusEnded" | "eventStore" | "appendEvent" | "logger">,
): () => void {
  return ctx.onSessionStatusEnded((sessionId) => {
    try {
      const stored = ctx.eventStore.getEvents(sessionId) as StoredEventLike[];
      const now = Date.now();
      for (const id of findOpenSubagents(stored)) {
        ctx.appendEvent(sessionId, synthesizeSessionEndedSubagentFail(id, now));
      }
    } catch (err) {
      ctx.logger.warn(`subagent session-end heal failed for ${sessionId}:`, err instanceof Error ? err.message : err);
    }
  });
}
