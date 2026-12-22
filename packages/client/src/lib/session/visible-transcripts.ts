/**
 * Which sessions have a transcript view mounted right now. Ref-counted: the
 * route view and a plugin's `ui:chat-view` may show the same session.
 * `useVisibleTranscriptsDispatcher` declares the set to the server.
 * See change: reduce-live-stream-bandwidth (D5).
 */
const counts = new Map<string, number>();
const listeners = new Set<() => void>();

function change(sessionId: string, by: 1 | -1): void {
  const count = (counts.get(sessionId) ?? 0) + by;
  if (count > 0) counts.set(sessionId, count);
  else counts.delete(sessionId);
  for (const listener of listeners) listener();
}

/** Mark one mounted view of `sessionId`; returns its (idempotent) release. */
export function registerVisibleTranscript(sessionId: string): () => void {
  change(sessionId, 1);
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    change(sessionId, -1);
  };
}

/** The distinct session ids on screen, sorted. */
export function visibleTranscriptIds(): string[] {
  return [...counts.keys()].sort();
}

export function subscribeVisibleTranscripts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
