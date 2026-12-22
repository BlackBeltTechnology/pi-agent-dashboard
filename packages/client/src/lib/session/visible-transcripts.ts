/**
 * Which sessions have a transcript view mounted right now. One entry per
 * mounted view: the route view and a plugin's `ui:chat-view` may show the same
 * session. `useVisibleTranscriptsDispatcher` declares the set to the server.
 * See change: reduce-live-stream-bandwidth (D5).
 */
const views = new Set<{ sessionId: string }>();
const listeners = new Set<() => void>();

const notify = () => {
  for (const listener of listeners) listener();
};

/** Mark one mounted view of `sessionId`; returns its (idempotent) release. */
export function registerVisibleTranscript(sessionId: string): () => void {
  const view = { sessionId };
  views.add(view);
  notify();
  return () => {
    if (views.delete(view)) notify();
  };
}

/** The distinct session ids on screen, sorted. */
export function visibleTranscriptIds(): string[] {
  return [...new Set([...views].map((view) => view.sessionId))].sort();
}

export function subscribeVisibleTranscripts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
