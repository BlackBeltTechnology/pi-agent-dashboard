import type { ContextUsageInfo } from "../components/session/SessionList.js";

/** Minimal shape of an event-reduced session state needed for context usage. */
interface StateLike {
  contextUsage?: { tokens: number | null; contextWindow: number };
  compaction?: import("../components/session/SessionList.js").ContextUsageInfo["compaction"];
}

/** Minimal shape of a server-persisted session needed for context usage. */
interface SessionLike {
  contextTokens?: number | null;
  contextWindow?: number;
}

/**
 * Build the per-session context-usage map consumed by both the session card
 * and the content header. Two-tier for TOKENS: the live event-reducer value wins;
 * otherwise fall back to server-persisted contextTokens so a session shows usage
 * even before a live turn event arrives this connection.
 *
 * The WINDOW (the denominator) is the session's server-resolved `contextWindow`
 * whenever it is a positive number, for both tiers: it is bound to the current
 * model, so a model switch or a register correction shows immediately, while the
 * reducer's event-derived window can be a stale heuristic. A missing or non-positive
 * session window falls back to the reducer's value (tier one) or omits the session
 * (tier two).
 * See changes: align-content-header-context-usage, authoritative-context-window (D7).
 */
export function buildContextUsageMap(
  sessionStates: Map<string, StateLike>,
  sessions: Map<string, SessionLike>,
): Map<string, ContextUsageInfo> {
  const map = new Map<string, ContextUsageInfo>();
  // First: populate from event-reduced state (live sessions). Merge in the
  // compaction metadata (sibling field on the reducer state) so the
  // ContextUsageBar can render its badge. See change: adopt-pi-074-080-features.
  for (const [id, state] of sessionStates) {
    if (state.contextUsage) {
      const sessionWindow = sessions.get(id)?.contextWindow;
      map.set(id, {
        ...state.contextUsage,
        ...(typeof sessionWindow === "number" && sessionWindow > 0 ? { contextWindow: sessionWindow } : {}),
        ...(state.compaction ? { compaction: state.compaction } : {}),
      });
    }
  }
  // Second: fill in from server-persisted session data (covers all sessions).
  for (const [id, session] of sessions) {
    if (!map.has(id) && session.contextWindow && session.contextTokens !== undefined) {
      map.set(id, { tokens: session.contextTokens ?? null, contextWindow: session.contextWindow });
    }
  }
  return map;
}
