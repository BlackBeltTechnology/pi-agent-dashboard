/**
 * Client-side collapse of superseded assistant text snapshots at each
 * finalised message (change: bound-client-session-memory, design D1).
 *
 * pi's `message_update` carries the FULL accumulated assistant message, so a
 * long-lived tab that keeps every live snapshot grows with message length ×
 * update count. When an assistant `message_end` lands, the events between the
 * previous `message_end` (or the array start) and it are scanned and a
 * non-thinking text snapshot is removed when the next non-thinking event after
 * it is ALSO a text snapshot. Thinking updates are skipped over (never removed,
 * never a break); any other event ends a run, so the snapshot before a
 * `tool_execution_start` (the reducer's flush point) survives.
 *
 * Reduce-equivalence: a removed snapshot only writes `streamingText`, and the
 * next snapshot overwrites it under the same `streamingTextFlushed` value
 * before any event that reads it. Guarded by
 * `packages/server/src/__tests__/collapse-snapshot-runs-equivalence.test.ts`.
 *
 * Deliberately NOT the server's `compactEventsForReplay`: that rule is
 * whole-window and drops more; this one is local to one message and keeps no
 * state across calls. Pure: never mutates the input or any item.
 */
import type { DashboardEvent } from "./types.js";

/** Same predicate as the server's replay compaction (`replay-compaction.ts`). */
export function isThinkingUpdate(event: DashboardEvent): boolean {
  if (event.eventType !== "message_update") return false;
  const ame = event.data?.assistantMessageEvent as { type?: unknown } | undefined;
  return typeof ame?.type === "string" && ame.type.startsWith("thinking");
}

/** A non-thinking update the reducer reads as a snapshot (overwrites `streamingText`). */
export function isTextSnapshot(event: DashboardEvent): boolean {
  if (event.eventType !== "message_update" || isThinkingUpdate(event)) return false;
  return (event.data?.message as { role?: unknown } | null | undefined)?.role === "assistant";
}

function isMessageEnd(event: DashboardEvent): boolean {
  return event.eventType === "message_end";
}

function isAssistantMessageEnd(event: DashboardEvent): boolean {
  return isMessageEnd(event) && (event.data?.message as { role?: unknown } | null | undefined)?.role === "assistant";
}

/**
 * Collapse the snapshot runs of every assistant `message_end` at index
 * `fromIndex` or later. A range may extend before `fromIndex` (back to the
 * previous `message_end`), so updates recorded in an earlier call are collapsed
 * when their message ends now.
 *
 * Returns the input reference unchanged when nothing is removed; otherwise a
 * new array holding the surviving items by reference, in order.
 */
export function collapseSnapshotRuns<T>(
  items: readonly T[],
  getEvent: (item: T) => DashboardEvent,
  fromIndex = 0,
): readonly T[] {
  const removed = new Set<number>();
  for (let endIdx = Math.max(0, fromIndex); endIdx < items.length; endIdx++) {
    if (isAssistantMessageEnd(getEvent(items[endIdx]))) markSupersededBefore(items, getEvent, endIdx, removed);
  }
  if (removed.size === 0) return items;
  return items.filter((_, i) => !removed.has(i));
}

/** Walk back from `endIdx` to the previous `message_end`, adding to `removed`
 *  every text snapshot whose next non-thinking event is also a text snapshot. */
function markSupersededBefore<T>(
  items: readonly T[],
  getEvent: (item: T) => DashboardEvent,
  endIdx: number,
  removed: Set<number>,
): void {
  let nextIsSnapshot = false;
  for (let i = endIdx - 1; i >= 0; i--) {
    const event = getEvent(items[i]);
    if (isMessageEnd(event)) return;
    if (isThinkingUpdate(event)) continue;
    const snapshot = isTextSnapshot(event);
    if (snapshot && nextIsSnapshot) removed.add(i);
    nextIsSnapshot = snapshot;
  }
}
