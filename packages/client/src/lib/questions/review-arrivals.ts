/**
 * Pending "review arrival" signals: `sessionId → unreadAt` for a LIVE unread
 * edge (or refresh) seen on a loaded session. `useMessageHandler` records them
 * from the `session_updated` branch; each `QuestionStack` mount rings once per
 * `(id, unreadAt)` it has not rung yet that is now listed (design D5). The map
 * is not destructive per mount (App mounts the list twice), bounded to one
 * entry per session, dropped when the session is read / removed, and cleared
 * on a server switch. Snapshots, paging and lookups never record here.
 * See change: add-review-rows-to-question-stack.
 */
import { useSyncExternalStore } from "react";

/** Hard cap; the oldest insertion is evicted first. */
const MAX_PENDING = 200;

export class ReviewArrivalStore {
  private pending: ReadonlyMap<string, number> = new Map();
  private readonly listeners = new Set<() => void>();

  getSnapshot = (): ReadonlyMap<string, number> => this.pending;

  /** Record (or refresh) the pending arrival for a session. No-op when unchanged. */
  record = (sessionId: string, unreadAt: number): void => {
    if (this.pending.get(sessionId) === unreadAt) return;
    const next = new Map(this.pending);
    next.delete(sessionId); // re-insert so the newest arrival is evicted last
    next.set(sessionId, unreadAt);
    while (next.size > MAX_PENDING) {
      const oldest = next.keys().next().value as string;
      next.delete(oldest);
    }
    this.publish(next);
  };

  /** The session was read or removed. */
  drop = (sessionId: string): void => {
    if (!this.pending.has(sessionId)) return;
    const next = new Map(this.pending);
    next.delete(sessionId);
    this.publish(next);
  };

  /** Server switch / tests. */
  reset = (): void => {
    if (this.pending.size === 0) return;
    this.publish(new Map());
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private publish(next: ReadonlyMap<string, number>): void {
    this.pending = next;
    for (const l of this.listeners) l();
  }
}

export const reviewArrivals = new ReviewArrivalStore();

export function useReviewArrivals(store: ReviewArrivalStore = reviewArrivals): ReadonlyMap<string, number> {
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}
