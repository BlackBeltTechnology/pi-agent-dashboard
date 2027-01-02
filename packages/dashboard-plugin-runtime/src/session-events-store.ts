/**
 * Module-level per-session event store.
 *
 * Plugins consume the store via `useSessionEvents(sessionId)` (in
 * `plugin-context.tsx`); the dashboard shell publishes via
 * `publishSessionEvent` / `clearSessionEvents` from its message
 * handler. The store is a side-channel from the shell's reducer-based
 * `SessionState` — the events are the same; the store gives plugins
 * read access without coupling them to the shell's reducer shape.
 *
 * Implementation: per-session arrays of events plus per-session
 * subscriber Sets. `useSessionEvents` uses `useSyncExternalStore` for
 * tear-free subscription. Array reference is stable across no-op
 * publishes (returned snapshot is the same reference until a new event
 * is appended).
 *
 * Memory: when an assistant `message_end` is published, that message's
 * superseded text snapshots are dropped (`collapseSnapshotRuns`), so the array
 * is replaced rather than extended. Consumers tracking progress by array
 * length must detect a replaced prefix.
 *
 * See change: pluginize-flows-via-registry, bound-client-session-memory.
 */
import { collapseSnapshotRuns } from "@blackbelt-technology/pi-dashboard-shared/collapse-snapshot-runs.js";
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";

export const DEFAULT_MAX_SESSION_EVENTS = 2000;

const STREAMING_EVENT_TYPES = new Set<string>([
  "message_start",
  "message_update",
  "message_end",
  "tool_execution_start",
  "tool_execution_update",
  "tool_execution_end",
  "turn_start",
  "turn_end",
  "agent_start",
  "agent_end",
  "flow_assistant_text",
  "flow_thinking_text",
  "flow_tool_call",
  "flow_tool_result",
]);

const buffers = new Map<string, DashboardEvent[]>();
const snapshots = new Map<string, readonly DashboardEvent[]>();
const subscribers = new Map<string, Set<() => void>>();

const EMPTY_EVENTS: readonly DashboardEvent[] = Object.freeze([]);

const identity = (e: DashboardEvent): DashboardEvent => e;

function trimBuffer(buf: DashboardEvent[]): DashboardEvent[] {
  if (buf.length <= DEFAULT_MAX_SESSION_EVENTS) return buf;
  let streamingCount = 0;
  for (const e of buf) {
    if (STREAMING_EVENT_TYPES.has(e.eventType)) streamingCount++;
  }
  let dropStreaming = Math.max(0, streamingCount - DEFAULT_MAX_SESSION_EVENTS);
  let dropNonStreaming = Math.max(0, buf.length - streamingCount - DEFAULT_MAX_SESSION_EVENTS);
  if (dropStreaming === 0 && dropNonStreaming === 0) return buf;

  const trimmed: DashboardEvent[] = [];
  for (const e of buf) {
    const isStreaming = STREAMING_EVENT_TYPES.has(e.eventType);
    if (isStreaming && dropStreaming > 0) {
      dropStreaming--;
      continue;
    }
    if (!isStreaming && dropNonStreaming > 0) {
      dropNonStreaming--;
      continue;
    }
    trimmed.push(e);
  }
  return trimmed;
}

function appendAndCollapse(sessionId: string, append: (buf: DashboardEvent[]) => void): void {
  let buf = buffers.get(sessionId);
  if (!buf) {
    buf = [];
    buffers.set(sessionId, buf);
  }
  const startIdx = buf.length;
  append(buf);
  const collapsed = collapseSnapshotRuns(buf, identity, startIdx);
  if (collapsed !== buf) {
    buf = [...collapsed];
    buffers.set(sessionId, buf);
  }
  const trimmed = trimBuffer(buf);
  if (trimmed !== buf) {
    buffers.set(sessionId, trimmed);
  }
  snapshots.delete(sessionId);
  notify(sessionId);
}

/**
 * Publish a single event for a session. Plugins subscribed to that
 * session re-render with the extended array. The array reference
 * changes on every publish so React's `useSyncExternalStore` snapshot
 * comparison picks up the change.
 */
export function publishSessionEvent(sessionId: string, event: DashboardEvent): void {
  appendAndCollapse(sessionId, (buf) => {
    buf.push(event);
  });
}

/**
 * Publish a batch of events for a session in one shot: a single array
 * rebuild plus a single notify. Used by the `event_replay` cold-load path
 * so plugin slot consumers rehydrate without N separate appends (O(N)
 * instead of O(N²) per-append) or N subscriber notifications. No-op for an
 * empty batch (preserves the stable reference). See change:
 * replay-persisted-flow-runs.
 */
export function publishSessionEvents(sessionId: string, newEvents: readonly DashboardEvent[]): void {
  if (newEvents.length === 0) return;
  appendAndCollapse(sessionId, (buf) => {
    for (const e of newEvents) buf.push(e);
  });
}

/**
 * Restore a cached event prefix into the store only if no events are already
 * present for `sessionId` (avoids duplicating or reordering events received
 * live while an async replay-cache read was in flight).
 */
export function seedSessionEventsIfEmpty(sessionId: string, events: readonly DashboardEvent[]): boolean {
  if (events.length === 0) return false;
  const existing = buffers.get(sessionId);
  if (existing && existing.length > 0) return false;
  appendAndCollapse(sessionId, (buf) => {
    for (const e of events) buf.push(e);
  });
  return true;
}

/**
 * Clear events for a session. Used on `session_state_reset` (the
 * shell's reducer also resets) so plugins re-derive from a fresh
 * stream after a replay.
 */
export function clearSessionEvents(sessionId: string): void {
  const hadBuf = buffers.delete(sessionId);
  const hadSnap = snapshots.delete(sessionId);
  if (!hadBuf && !hadSnap) return;
  notify(sessionId);
}

/**
 * Read events for a session. Returns a stable reference until the next
 * publish/clear for that session. Returns `EMPTY_EVENTS` (a frozen
 * empty array, also stable) for unknown sessions.
 *
 * @internal — consumed by `useSessionEvents` hook
 */
export function getSessionEvents(sessionId: string): readonly DashboardEvent[] {
  const cached = snapshots.get(sessionId);
  if (cached) return cached;
  const buf = buffers.get(sessionId);
  if (!buf || buf.length === 0) return EMPTY_EVENTS;
  const snap = Object.freeze(buf.slice());
  snapshots.set(sessionId, snap);
  return snap;
}

/**
 * Subscribe to changes for a single session. Returns an unsubscribe
 * function. The callback is invoked with no arguments after every
 * `publishSessionEvent` / `clearSessionEvents` for the matching
 * sessionId.
 *
 * @internal — consumed by `useSessionEvents` hook
 */
export function subscribeSessionEvents(sessionId: string, cb: () => void): () => void {
  let set = subscribers.get(sessionId);
  if (!set) {
    set = new Set();
    subscribers.set(sessionId, set);
  }
  set.add(cb);
  return () => {
    set!.delete(cb);
    if (set!.size === 0) subscribers.delete(sessionId);
  };
}

function notify(sessionId: string): void {
  const set = subscribers.get(sessionId);
  if (!set) return;
  for (const cb of set) cb();
}

/**
 * Clear all events and subscribers. Test-only helper.
 *
 * @internal
 */
export function __resetSessionEventsStoreForTests(): void {
  buffers.clear();
  snapshots.clear();
  subscribers.clear();
}
