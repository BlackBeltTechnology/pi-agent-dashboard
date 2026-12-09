/**
 * Context-breakdown relay: caches the latest validated `context_breakdown`
 * per session, fans it out to the session's subscribers (the `stats_update`
 * audience), and serves the cache to a late subscriber. A side map — never on
 * `DashboardSession`, never in the event store, snapshot or persistence.
 *
 * See change: add-context-breakdown-view (design D8).
 */

import type { ServerToBrowserMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import type { ContextBreakdownMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";

export interface BreakdownRelay {
  /** Replace the cache for the session and fan out to its subscribers. */
  set(sessionId: string, msg: ContextBreakdownMessage): void;
  /** Send the cached breakdown (if any) to one late subscriber. */
  replayTo(sessionId: string, send: (msg: ServerToBrowserMessage) => void): void;
  /** Cached breakdown (test seam / diagnostics). */
  get(sessionId: string): ContextBreakdownMessage | undefined;
  /** Drop the cache (session gone). */
  forget(sessionId: string): void;
}

export interface BreakdownRelayDeps {
  sendToSubscribers(sessionId: string, msg: ServerToBrowserMessage): void;
}

export function createBreakdownRelay(deps: BreakdownRelayDeps): BreakdownRelay {
  const cache = new Map<string, ContextBreakdownMessage>();
  return {
    set(sessionId, msg) {
      cache.set(sessionId, msg);
      deps.sendToSubscribers(sessionId, msg);
    },
    replayTo(sessionId, send) {
      const msg = cache.get(sessionId);
      if (msg) send(msg);
    },
    get: (sessionId) => cache.get(sessionId),
    forget(sessionId) {
      cache.delete(sessionId);
    },
  };
}
