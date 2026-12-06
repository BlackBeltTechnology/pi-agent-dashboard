/**
 * Side-thread relay: caches the latest `btw_state` per session, applies
 * `btw_delta` frames on top (seq dedupe), fans both out to the session's
 * subscribers, serves the cache to a late subscriber, and marks an in-flight
 * turn `interrupted` when the bridge stays gone past the grace.
 *
 * The bridge is authoritative: every (re)connect sends a fresh `btw_state`
 * carrying the in-flight `{turnId, partial, seq}`, which REPLACES the cache.
 * Nothing here is persisted and `btw_*` frames are never stored as chat
 * events. Never logs question/answer text.
 *
 * See change: add-btw-side-thread (design D8).
 */

import type { ServerToBrowserMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import type { BtwStateSnapshot } from "@blackbelt-technology/pi-dashboard-shared/btw.js";
import type { BtwDeltaMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";

/** Bridge-lost grace before an in-flight turn is marked interrupted. */
export const BTW_BRIDGE_LOST_GRACE_MS = 10_000;

export interface BtwRelay {
  /** Bridge → server `btw_state`: replace the cache, cancel a pending grace, fan out. */
  onState(sessionId: string, state: BtwStateSnapshot): void;
  /** Bridge → server `btw_delta`: dedupe against the cache, apply, fan out. */
  onDelta(msg: BtwDeltaMessage): void;
  /** Bridge socket closed: arm the grace when a turn is in flight. */
  onBridgeLost(sessionId: string): void;
  /** Bridge (re)registered: cancel a pending grace. */
  onBridgeBack(sessionId: string): void;
  /** Send the cached state (if any) to one late subscriber. */
  replayTo(sessionId: string, send: (msg: ServerToBrowserMessage) => void): void;
  /** Cached snapshot (test seam / diagnostics). */
  getState(sessionId: string): BtwStateSnapshot | undefined;
  /** Drop the cache and any timer (session gone). */
  forget(sessionId: string): void;
}

export interface BtwRelayDeps {
  /** Fan a frame out to every subscriber of the session. */
  sendToSubscribers(sessionId: string, msg: ServerToBrowserMessage): void;
  graceMs?: number;
}

export function createBtwRelay(deps: BtwRelayDeps): BtwRelay {
  const graceMs = deps.graceMs ?? BTW_BRIDGE_LOST_GRACE_MS;
  const cache = new Map<string, BtwStateSnapshot>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  const cancelGrace = (sessionId: string): void => {
    const t = timers.get(sessionId);
    if (t) clearTimeout(t);
    timers.delete(sessionId);
  };

  const publish = (sessionId: string, state: BtwStateSnapshot): void => {
    cache.set(sessionId, state);
    deps.sendToSubscribers(sessionId, { type: "btw_state", sessionId, state });
  };

  return {
    onState(sessionId, state) {
      cancelGrace(sessionId);
      publish(sessionId, state);
    },

    onDelta(msg) {
      const state = cache.get(msg.sessionId);
      const inFlight = state?.inFlight;
      // The bridge's `btw_state` always precedes a turn's deltas on the same
      // socket, so a delta with no matching in-flight turn is stale: drop it.
      if (!state || !inFlight || inFlight.turnId !== msg.turnId) return;
      // At or below the snapshot's seq: already folded into `partial`.
      if (msg.seq <= inFlight.seq) return;
      cache.set(msg.sessionId, {
        ...state,
        inFlight: { ...inFlight, partial: inFlight.partial + msg.delta, seq: msg.seq },
      });
      deps.sendToSubscribers(msg.sessionId, msg);
    },

    onBridgeLost(sessionId) {
      cancelGrace(sessionId);
      if (!cache.get(sessionId)?.inFlight) return;
      const timer = setTimeout(() => {
        timers.delete(sessionId);
        const state = cache.get(sessionId);
        const inFlight = state?.inFlight;
        if (!state || !inFlight) return;
        publish(sessionId, {
          ...state,
          inFlight: null,
          busy: false,
          interrupted: { turnId: inFlight.turnId, partial: inFlight.partial },
        });
      }, graceMs);
      timer.unref?.();
      timers.set(sessionId, timer);
    },

    onBridgeBack(sessionId) {
      cancelGrace(sessionId);
    },

    replayTo(sessionId, send) {
      const state = cache.get(sessionId);
      if (state) send({ type: "btw_state", sessionId, state });
    },

    getState(sessionId) {
      return cache.get(sessionId);
    },

    forget(sessionId) {
      cancelGrace(sessionId);
      cache.delete(sessionId);
    },
  };
}
