/**
 * Module-level mirror of `App`'s `sessionStates`, read by the two plugin hooks
 * that expose shell state. A plugin consumer subscribes to the values it reads,
 * so a streamed frame of one session does not re-render the consumers of others.
 *
 * `App` publishes in a layout effect: a consumer rendered in the same commit may
 * read the previous value once, and re-renders with the new one before paint.
 *
 * See change: reduce-client-per-event-cost (D3).
 */
import { useSyncExternalStore } from "react";
import type { InteractiveUiRequest, SessionState } from "../chat/event-reducer.js";

let current: ReadonlyMap<string, SessionState> = new Map();
const listeners = new Set<() => void>();
const NO_REQUESTS: readonly InteractiveUiRequest[] = Object.freeze([]);

export function publishSessionStates(next: ReadonlyMap<string, SessionState>): void {
  if (next === current) return;
  current = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Host implementation of the plugin hook `useSessionInteractiveRequests`. */
export function useMirroredInteractiveRequests(sessionId: string): readonly InteractiveUiRequest[] {
  return useSyncExternalStore(subscribe, () => current.get(sessionId)?.interactiveRequests ?? NO_REQUESTS);
}

/** Host implementation of the plugin hook `useSessionPluginState`. */
export function useMirroredPluginState(pluginId: string, sessionId: string): unknown {
  return useSyncExternalStore(subscribe, () => current.get(sessionId)?.pluginState.get(pluginId));
}
