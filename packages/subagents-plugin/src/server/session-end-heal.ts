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

  for (const { event } of events) {
    const id = event.data?.id;
    if (typeof id !== "string") continue;
    if (event.eventType === "subagent_started") open.set(id, true);
    else if (event.eventType === "subagent_created") {
      if (!open.has(id)) open.set(id, true);
    } else if (event.eventType === "subagent_completed" || event.eventType === "subagent_failed") {
      if (open.has(id)) open.set(id, false);
    }
  }

  return [...open].filter(([, isOpen]) => isOpen).map(([id]) => id);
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
