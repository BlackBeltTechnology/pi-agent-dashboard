/**
 * `useCodegraphStats(cwd)` — subscribe to a folder's SHARED index status + trigger init / sync / reindex.
 *
 * The state machine (fetch, 1s poll while a job runs, poll-miss tolerance, double-submit guard) lives in the
 * module-level per-cwd store; this hook is a thin `useSyncExternalStore` subscription, so the dialog, the sidebar
 * row and the worktree-card row of one folder share ONE snapshot and ONE poll loop. It carries NO binary facts —
 * those are host-global (`useCodegraphBinary`). Mirrors `useKbStats`.
 *
 * See change: add-codegraph-code-plane (task 5.3).
 */
import { useMemo, useSyncExternalStore } from "react";
import type { CodegraphJobKind } from "../shared/codegraph-plugin-types.js";
import { EMPTY_STATUS_SNAPSHOT, getStatusStore, type StatusSnapshot } from "./codegraph-store.js";

export { LONG_LIVED_POLL_MS, MAX_POLL_MISSES, POLL_MS, resetCodegraphStores } from "./codegraph-store.js";

export interface UseCodegraphStatsResult extends StatusSnapshot {
  run: (kind: CodegraphJobKind) => void;
  refetch: () => void;
}

const noop = (): void => {};
const noSubscribe = (): (() => void) => noop;
const emptySnapshot = (): StatusSnapshot => EMPTY_STATUS_SNAPSHOT;

export function useCodegraphStats(cwd: string | null | undefined): UseCodegraphStatsResult {
  // A null cwd has no store entry — the hook stays inert.
  const store = cwd ? getStatusStore(cwd) : null;
  const snap = useSyncExternalStore(store ? store.subscribe : noSubscribe, store ? store.getSnapshot : emptySnapshot, store ? store.getSnapshot : emptySnapshot);
  return useMemo(
    () => ({ ...snap, run: (kind: CodegraphJobKind) => void store?.run(kind), refetch: () => store?.refetch() }),
    [snap, store],
  );
}
