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
