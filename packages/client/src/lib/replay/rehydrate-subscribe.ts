import type { SessionState } from "../chat/event-reducer.js";

/**
 * Monotonic per-session generation helpers for gating async `rehydrateSession`
 * callbacks against rapid evict -> re-select races.
 */
export function nextSubscriptionGen(gens: Map<string, number>, sid: string): number {
  const next = (gens.get(sid) ?? 0) + 1;
  gens.set(sid, next);
  return next;
}

export function isCurrentSubscription(
  gens: ReadonlyMap<string, number>,
  subscribed: ReadonlySet<string>,
  sid: string,
  gen: number,
): boolean {
  return subscribed.has(sid) && gens.get(sid) === gen;
}

/**
 * True when `state` contains only `model` / `thinkingLevel` metadata (created
 * by `session_updated`) and no transcript/live session state. Such an entry
 * must not block restoring the cached transcript prefix on re-selection.
 */
export function isMetadataOnlySessionState(state: SessionState): boolean {
  return (
    state.messages.length === 0 &&
    state.toolCalls.size === 0 &&
    state.streamingText === "" &&
    state.streamingThinking === "" &&
    !state.isStreaming &&
    state.turnStats.length === 0 &&
    state.interactiveRequests.length === 0 &&
    state.pluginState.size === 0 &&
    state.turnCount === 0 &&
    state.assistantInferenceSeq === 0 &&
    state.tokensIn === 0 &&
    state.tokensOut === 0 &&
    state.cacheRead === 0 &&
    state.cacheWrite === 0 &&
    state.cost === 0 &&
    state.status === "idle" &&
    !state.hasFileChanges &&
    state.pendingInputBehavior === undefined &&
    state.lastError === undefined &&
    !state.retryCancelled &&
    state.notice === undefined &&
    state.retryState === undefined &&
    state.btw === undefined &&
    (state.model !== undefined || state.thinkingLevel !== undefined)
  );
}

/**
 * Apply a cached `SessionState` without clobbering live transcript state, while
 * still restoring the cached prefix if only metadata (`model`/`thinkingLevel`)
 * was recorded before rehydration resolved (preserving the newer metadata).
 */
export function mergeRehydratedSessionState(
  prev: Map<string, SessionState>,
  sid: string,
  cachedState: SessionState,
): Map<string, SessionState> {
  const existing = prev.get(sid);
  if (!existing) {
    const next = new Map(prev);
    next.set(sid, cachedState);
    return next;
  }
  if (!isMetadataOnlySessionState(existing)) return prev;
  const next = new Map(prev);
  const merged: SessionState = { ...cachedState };
  if (existing.model !== undefined) merged.model = existing.model;
  if (existing.thinkingLevel !== undefined) merged.thinkingLevel = existing.thinkingLevel;
  next.set(sid, merged);
  return next;
}

/**
 * Record a plugin-initiated `subscribe` only while connected so disconnected
 * sends never leave phantom entries in `subscribed` / `pluginSubscribed`.
 */
export function recordPluginSubscribe(
  msg: unknown,
  status: string,
  subscribed: Set<string>,
  pluginSubscribed: Set<string>,
): void {
  if (
    status === "connected" &&
    typeof msg === "object" &&
    msg !== null &&
    (msg as { type?: unknown }).type === "subscribe" &&
    typeof (msg as { sessionId?: unknown }).sessionId === "string"
  ) {
    const sid = (msg as { sessionId: string }).sessionId;
    subscribed.add(sid);
    pluginSubscribed.add(sid);
  }
}

/**
 * Reset subscription records synchronously when the connection transitions to
 * `"connected"` so child `useEffect`s (e.g. plugin panes subscribing on
 * connect) run AFTER the reset rather than having their fresh entries wiped by
 * a parent `useEffect`.
 */
export function resetSubscriptionsOnConnect(
  status: string,
  prevStatusRef: { current: string },
  subscribed: Set<string>,
  pluginSubscribed: Set<string>,
): void {
  if (status === "connected" && prevStatusRef.current !== "connected") {
    subscribed.clear();
    pluginSubscribed.clear();
  }
  prevStatusRef.current = status;
}
