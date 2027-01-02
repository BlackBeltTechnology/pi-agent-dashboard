/**
 * Debounced replay-cache persister (Strategy A write path).
 *
 * Owns the per-session RAW event buffer the client accumulates from `event` and
 * `event_replay` messages, and flushes it to the durable replay cache on a
 * debounce so a reload can delta-subscribe (`lastSeq = maxSeq`). The buffer is
 * monotonic by `seq` (appends skip already-seen seqs); a reset replaces it.
 *
 * Invalidation (Phase 4): `drop(sessionId)` clears the buffer AND deletes the
 * persisted entry so a `session_state_reset` never stitches stale history onto
 * reset sequence numbers.
 *
 * PROVENANCE: `browser-gateway` broadcasts live events to every browser socket,
 * so a tab accumulates buffers for sessions it never opened. A cursor derived
 * from such a buffer is self-consistent but represents no history at all. Only a
 * buffer DESCENDED from a replay this tab received is persistable; a
 * non-descended flush is skipped SILENTLY and never deletes (the store is shared
 * across tabs, buffers are per-tab).
 *
 * See change: reduce-session-replay-traffic, fix-replay-cache-partial-payload-cursor.
 */
import { collapseSnapshotRuns } from "@blackbelt-technology/pi-dashboard-shared/collapse-snapshot-runs.js";
import { type CachedEvent, DEFAULT_MAX_BYTES_PER_SESSION, type ReplayCache, replayCache } from "./replay-cache.js";

/** Where a batch came from. `replay` answers this tab's own subscribe and is
 *  therefore authoritative; `live` is an unsolicited broadcast fan-out. */
type RecordOrigin = "live" | "replay";

/** A received event. `coalescedFrom` (live only, never persisted): the lowest
 *  `seq` the server left out on purpose before this one.
 *  See change: reduce-live-stream-bandwidth (D3). */
type RecordedEvent = CachedEvent & { coalescedFrom?: number };

export interface ReplayPersister {
  /** Append events (dedup by seq) and schedule a debounced persist. */
  record(sessionId: string, events: RecordedEvent[], origin: RecordOrigin): void;
  /** Replace the buffer wholesale (rehydrate seeding / replay reset). */
  seed(sessionId: string, events: CachedEvent[]): void;
  /** Clear buffer + delete the persisted entry (invalidation). Awaitable so a
   *  fast reload/close after session_state_reset can't race a surviving entry. */
  drop(sessionId: string): Promise<void>;
  /** Force an immediate flush (tests / unmount). */
  flush(sessionId: string): Promise<void>;
  /** Discard ALL in-memory buffers, timers and provenance (server switch).
   *  Purely in-memory and cannot fail — NOT an invalidation: the durable store
   *  is untouched, because entries are server-scoped and the previous server's
   *  entries stay valid for a switch back. */
  resetBuffers(): void;
  /** Mark `sessionId` unpersistable and drop its in-memory buffer without
   *  deleting any existing IndexedDB entry (used for windowed/oversized streams). */
  abandon(sessionId: string): void;
  /** Flush if dirty & persistable, then free all in-memory state for `sessionId`
   *  WITHOUT deleting any existing IndexedDB entry. */
  release(sessionId: string): Promise<void>;
}

/** Append the events of `events` newer than `max` to `buf` (dedup by seq).
 *  Returns the new max seq, and whether a live frame was dropped (a live seq gap). */
function appendNewEvents(
  buf: CachedEvent[],
  events: RecordedEvent[],
  origin: RecordOrigin,
  max: number,
): { max: number; gap: boolean } {
  let gap = false;
  for (const e of events) {
    // A live subagent end the gateway deferred under back-pressure is a
    // bounded projection (no timeline, cut result): never cache it. The seq
    // hole it leaves contaminates the buffer at the next live frame, so the
    // next load fully replays the real end from the server store.
    // Live only: a replay batch comes from the server store, which holds the
    // full end. See change: fix-background-subagent-ghost-rows (D6).
    if (origin === "live" && (e.event?.data as { deferredProjection?: unknown } | undefined)?.deferredProjection === true) {
      continue;
    }
    if (e.seq <= max) continue;
    // Live frames are contiguous by construction, so a jump means a frame
    // was dropped (gateway back-pressure) and the cursor would skip it
    // permanently. Replay-path gaps are legitimate (compaction) — exempt, and
    // so is a declared omission, but only the part it declares.
    if (origin === "live" && max > 0 && (e.coalescedFrom ?? e.seq) > max + 1) gap = true;
    buf.push({ seq: e.seq, event: e.event });
    max = e.seq;
  }
  return { max, gap };
}

/** `buf` with the snapshot runs of assistant ends at or after `from` collapsed
 *  (the same array when nothing was removed). */
function collapseAppended(buf: CachedEvent[], from: number): CachedEvent[] {
  const collapsed = collapseSnapshotRuns(buf, (e) => e.event, from);
  return collapsed === buf ? buf : [...collapsed];
}

export function createReplayPersister(
  cache: ReplayCache = replayCache,
  debounceMs = 1000,
  /** Current server identity, read at FLUSH time (not construction time) so a
   *  buffer flushed after a switch is attributed to the server now connected. */
  getServerKey: () => string = () => "",
  maxBytesPerSession = DEFAULT_MAX_BYTES_PER_SESSION,
): ReplayPersister {
  const buffers = new Map<string, CachedEvent[]>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Sessions whose buffer descends from a replay this tab received. */
  const descended = new Set<string>();
  /** Sessions whose buffer holds unauthorized live content (a stray broadcast
   *  row, or a hole left by a dropped live frame). A replay batch CANNOT clear
   *  this: `record()` dedups by seq, so replayed rows at or below the buffered
   *  max are discarded and the contaminated buffer would survive unchanged
   *  while gaining provenance. Only `seed()`, which replaces the buffer
   *  wholesale, can restore it. */
  const contaminated = new Set<string>();
  /** Highest seq per buffered session, so a live event never scans the buffer.
   *  See change: reduce-client-per-event-cost (D1). */
  const maxSeqs = new Map<string, number>();
  /** Sessions whose stream is windowed or over the byte cap; skip recording until `seed()`. */
  const unpersistable = new Set<string>();
  /** Running byte-length estimate per buffered session to avoid JSON.stringify on every event. */
  const approxBytes = new Map<string, number>();

  function clearTimer(sessionId: string): void {
    const t = timers.get(sessionId);
    if (t) {
      clearTimeout(t);
      timers.delete(sessionId);
    }
  }

  function clearSessionMemory(sessionId: string): void {
    clearTimer(sessionId);
    buffers.delete(sessionId);
    maxSeqs.delete(sessionId);
    descended.delete(sessionId);
    contaminated.delete(sessionId);
    approxBytes.delete(sessionId);
  }

  function abandon(sessionId: string): void {
    clearSessionMemory(sessionId);
    unpersistable.add(sessionId);
  }

  async function release(sessionId: string): Promise<void> {
    clearTimer(sessionId);
    const buf = buffers.get(sessionId);
    const maxSeq = maxSeqs.get(sessionId) ?? 0;
    const canPersist =
      !!buf &&
      buf.length > 0 &&
      descended.has(sessionId) &&
      !unpersistable.has(sessionId) &&
      JSON.stringify(buf).length <= maxBytesPerSession;
    clearSessionMemory(sessionId);
    unpersistable.delete(sessionId);
    if (canPersist) {
      await cache.put(sessionId, { maxSeq, payload: buf }, getServerKey());
    }
  }

  async function flush(sessionId: string): Promise<void> {
    clearTimer(sessionId);
    if (unpersistable.has(sessionId)) return;
    const buf = buffers.get(sessionId);
    if (!buf || buf.length === 0) return;
    // No provenance → skip silently. Never delete: a sibling tab may hold a
    // valid entry for this session (design D2/D3).
    if (!descended.has(sessionId)) return;
    if (JSON.stringify(buf).length > maxBytesPerSession) {
      abandon(sessionId);
      await cache.delete(sessionId);
      return;
    }
    await cache.put(sessionId, { maxSeq: maxSeqs.get(sessionId) ?? 0, payload: buf }, getServerKey());
  }

  function schedule(sessionId: string): void {
    clearTimer(sessionId);
    timers.set(
      sessionId,
      setTimeout(() => {
        timers.delete(sessionId);
        void flush(sessionId);
      }, debounceMs),
    );
  }

  function trackWithinCap(
    sessionId: string,
    buf: CachedEvent[],
    collapsed: CachedEvent[],
    appendedFrom: number,
  ): boolean {
    let deltaBytes = 0;
    for (let i = appendedFrom; i < buf.length; i++) {
      deltaBytes += JSON.stringify(buf[i]).length + 1;
    }
    const prevBytes = approxBytes.get(sessionId) ?? 2;
    if (collapsed !== buf || prevBytes + deltaBytes > maxBytesPerSession) {
      const exact = JSON.stringify(collapsed).length;
      if (exact > maxBytesPerSession) {
        const wasDescended = descended.has(sessionId);
        abandon(sessionId);
        if (wasDescended) void cache.delete(sessionId);
        return false;
      }
      approxBytes.set(sessionId, exact);
    } else {
      approxBytes.set(sessionId, prevBytes + deltaBytes);
    }
    return true;
  }

  function record(sessionId: string, events: RecordedEvent[], origin: RecordOrigin): void {
    if (events.length === 0 || unpersistable.has(sessionId)) return;
    const buf = buffers.get(sessionId) ?? [];
    const appendedFrom = buf.length;
    const appended = appendNewEvents(buf, events, origin, maxSeqs.get(sessionId) ?? 0);
    maxSeqs.set(sessionId, appended.max);
    if (appended.gap) {
      descended.delete(sessionId);
      contaminated.add(sessionId);
    }
    // Live rows appended to a buffer with no provenance are unauthorized
    // content: it can never be promoted, only replaced by seed().
    if (origin === "live" && !descended.has(sessionId)) contaminated.add(sessionId);
    // A replay envelope only ever answers this tab's own subscribe — but it can
    // only vouch for a buffer it actually constituted.
    if (origin === "replay" && !contaminated.has(sessionId)) descended.add(sessionId);
    // Drop superseded text snapshots of every assistant message finalised in
    // this call (live or replay). The message_end itself is never removed, so
    // the max seq — and the gap check above on the next frame — is unchanged.
    // seed() is not collapsed: its payload is an already-compacted full sweep.
    // See change: bound-client-session-memory (D2).
    const collapsed = collapseAppended(buf, appendedFrom);
    if (!trackWithinCap(sessionId, buf, collapsed, appendedFrom)) return;
    buffers.set(sessionId, collapsed);
    schedule(sessionId);
  }

  function seed(sessionId: string, events: CachedEvent[]): void {
    unpersistable.delete(sessionId);
    const bytes = JSON.stringify(events).length;
    if (bytes > maxBytesPerSession) {
      abandon(sessionId);
      void cache.delete(sessionId);
      return;
    }
    // Wholesale replacement: no unauthorized row survives, so provenance is
    // restorable even after contamination.
    buffers.set(sessionId, [...events]);
    approxBytes.set(sessionId, bytes);
    // The payload order is not guaranteed, so take the max, not the last row.
    let max = 0;
    for (const e of events) if (e.seq > max) max = e.seq;
    maxSeqs.set(sessionId, max);
    contaminated.delete(sessionId);
    descended.add(sessionId);
    schedule(sessionId);
  }

  async function drop(sessionId: string): Promise<void> {
    clearSessionMemory(sessionId);
    unpersistable.delete(sessionId);
    await cache.delete(sessionId);
  }

  function resetBuffers(): void {
    // Clear timers so no pending debounce fires against the new server's key
    // (flush reads getServerKey() at fire time). The ordering is NOT itself
    // load-bearing — both clears run in one synchronous tick, so no timer can
    // fire between them. clearTimeout cancels the pending debounce; the buffer
    // clear is the backstop for a callback already queued past cancellation,
    // since flush() early-returns on an empty buffer.
    for (const t of timers.values()) clearTimeout(t);
    timers.clear();
    buffers.clear();
    maxSeqs.clear();
    descended.clear();
    contaminated.clear();
    unpersistable.clear();
    approxBytes.clear();
  }

  return { record, seed, drop, flush, resetBuffers, abandon, release };
}
