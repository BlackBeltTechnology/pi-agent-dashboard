/**
 * Bridge-side drain of non-message usage entries (design D2).
 *
 * pi records model-attributed usage that is not an assistant message as
 * session entries: `usage` entries (cache warming, …) and the `usage` of
 * compaction / branch-summary entries. pi dispatches no event for them to
 * extensions, so the bridge reads `ctx.sessionManager.getEntries()` past a
 * cursor `{ sessionId, lastEntryId }` at its drain points (`turn_end`,
 * `agent_settled`, `cache_warming_decision`, `session_shutdown`) and forwards
 * each allowlisted entry as a `usage_recorded` message.
 *
 * Invariants:
 * - Baseline + seed share ONE snapshot: `baseline()` sets the cursor to the
 *   snapshot's last entry and returns that snapshot's full totals (every kind)
 *   — the `usageSeed` sent with `session_register`. Nothing in the snapshot is
 *   ever forwarded.
 * - Keyed by session id, not session-file path (pi creates the file lazily).
 * - A reconnect never touches the cursor.
 * - A vanished `lastEntryId` (or a different session id) re-baselines and
 *   forwards nothing; no seed is resent.
 * - Message entries are never forwarded (tool-result usage's live source is
 *   the forwarded `message_end`).
 *
 * Compaction announcement (design B10): every drain also collects the
 * `compaction` entries it passes into a pending list; `peekCompactions` looks
 * past the cursor read-only (never moves it). The bridge flushes the list as
 * synthesized `session_compact` events, deduped by an announced-id set.
 *
 * See changes: count-non-message-usage, context-manager-blackhole-fork.
 */
import type { EventForwardMessage, UsageRecordedMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import {
  drainableEntryUsage,
  sumEntryUsage,
  type UsageTotals,
} from "@blackbelt-technology/pi-dashboard-shared/usage-totals.js";

/** The slice of pi's `ReadonlySessionManager` the drain reads. */
export interface DrainSessionManager {
  getSessionId(): string;
  getEntries(): readonly unknown[];
}

interface Cursor {
  sessionId: string;
  lastEntryId: string | null;
}

/** The `usage_recorded` message for a drainable entry, or `undefined` when it carries no usage. */
function usageMessageOf(entry: { id?: unknown }, sessionId: string): UsageRecordedMessage | undefined {
  const u = drainableEntryUsage(entry);
  if (!u) return undefined;
  return {
    type: "usage_recorded",
    sessionId,
    kind: u.kind,
    usage: u.usage,
    ...(u.provider !== undefined ? { provider: u.provider } : {}),
    ...(u.model !== undefined ? { model: u.model } : {}),
    ...(typeof entry.id === "string" ? { entryId: entry.id } : {}),
  };
}

/** Index just after the entry with `id` (reverse scan), or -1 when it is gone. */
function indexAfter(entries: readonly unknown[], id: string): number {
  for (let i = entries.length - 1; i >= 0; i--) {
    if ((entries[i] as { id?: unknown } | undefined)?.id === id) return i + 1;
  }
  return -1;
}

function lastIdOf(entries: readonly unknown[]): string | null {
  const last = entries[entries.length - 1] as { id?: unknown } | undefined;
  return typeof last?.id === "string" ? last.id : null;
}

function entryTimestamp(entry: { timestamp?: unknown }): number {
  // Same rule as the replay converter (`state-replay.ts`): the entry's timestamp.
  const ts = entry.timestamp ? new Date(entry.timestamp as string).getTime() : Date.now();
  return Number.isFinite(ts) ? ts : Date.now();
}

export class UsageDrain {
  private cursor: Cursor | null = null;
  /** Unannounced `compaction` entries seen so far (id → entry timestamp), entry order. */
  private pendingCompactions = new Map<string, number>();
  /** Ids of compactions already on the wire (real, synthesized or replayed). */
  private announcedCompactions = new Set<string>();

  /** Clear the pending list and the announced set (session change / shutdown). */
  clearCompactions(): void {
    this.pendingCompactions.clear();
    this.announcedCompactions.clear();
  }

  /** Record the id of a `session_compact` that reached the wire (before redaction). */
  noteCompactionAnnounced(id: string): void {
    this.announcedCompactions.add(id);
    this.pendingCompactions.delete(id);
  }

  /** Record the ids of the `compaction` entries a replay just sent. */
  noteCompactionsReplayed(entries: readonly unknown[]): void {
    for (const e of entries) {
      const entry = e as { type?: unknown; id?: unknown } | undefined;
      if (entry?.type === "compaction" && typeof entry.id === "string") this.noteCompactionAnnounced(entry.id);
    }
  }

  private collectCompaction(entry: { type?: unknown; id?: unknown; timestamp?: unknown }): void {
    if (entry.type !== "compaction" || typeof entry.id !== "string") return;
    if (this.announcedCompactions.has(entry.id) || this.pendingCompactions.has(entry.id)) return;
    this.pendingCompactions.set(entry.id, entryTimestamp(entry));
  }

  /**
   * Read-only look past the cursor: collect `compaction` entries appended after
   * it into the pending list WITHOUT moving the cursor or forwarding usage. One
   * `getEntries()` copy plus a reverse scan to `lastEntryId` (no full-log
   * rescan). Collects nothing before a baseline, on a session-id mismatch or
   * when the cursor entry vanished (the next drain re-baselines).
   */
  peekCompactions(sm: DrainSessionManager): void {
    const cursor = this.cursor;
    if (!cursor || cursor.sessionId !== sm.getSessionId()) return;
    const entries = sm.getEntries();
    let start = 0;
    if (cursor.lastEntryId !== null) {
      start = -1;
      for (let i = entries.length - 1; i >= 0; i--) {
        if ((entries[i] as { id?: unknown } | undefined)?.id === cursor.lastEntryId) {
          start = i + 1;
          break;
        }
      }
      if (start === -1) return;
    }
    for (let i = start; i < entries.length; i++) this.collectCompaction(entries[i] as { type?: unknown; id?: unknown });
  }

  /**
   * Hand every pending unannounced compaction to `send` in entry order, adding
   * its id to the announced set only AFTER the hand-off succeeds (a throwing
   * `send` keeps that entry and the rest pending).
   */
  flushCompactions(sessionId: string, send: (msg: EventForwardMessage) => void): void {
    for (const [id, timestamp] of this.pendingCompactions) {
      if (!this.announcedCompactions.has(id)) {
        send({
          type: "event_forward",
          sessionId,
          event: { eventType: "session_compact", timestamp, data: { type: "session_compact" } },
        });
        this.announcedCompactions.add(id);
      }
      this.pendingCompactions.delete(id);
    }
  }

  /**
   * Take one `getEntries()` snapshot, move the cursor to its end, and return
   * its full usage totals (the `usageSeed`).
   */
  baseline(sm: DrainSessionManager): UsageTotals {
    const entries = sm.getEntries();
    this.cursor = { sessionId: sm.getSessionId(), lastEntryId: lastIdOf(entries) };
    this.clearCompactions();
    return sumEntryUsage(entries);
  }

  /** Cursor snapshot (tests / diagnostics). */
  getCursor(): Readonly<Cursor> | null {
    return this.cursor ? { ...this.cursor } : null;
  }

  /**
   * Hand each allowlisted usage-bearing entry appended after the cursor to
   * `send` (default: collect and return), advancing the cursor entry by entry
   * only AFTER the hand-off succeeds; a throwing `send` leaves the failed
   * entry and everything after it for the next drain. One `getEntries()` copy
   * plus a reverse scan to `lastEntryId`.
   */
  drain(sm: DrainSessionManager, send?: (msg: UsageRecordedMessage) => void): UsageRecordedMessage[] {
    const sessionId = sm.getSessionId();
    const entries = sm.getEntries();
    const cursor = this.cursor;
    if (!cursor || cursor.sessionId !== sessionId) {
      this.cursor = { sessionId, lastEntryId: lastIdOf(entries) };
      this.clearCompactions();
      return [];
    }
    const start = cursor.lastEntryId === null ? 0 : indexAfter(entries, cursor.lastEntryId);
    if (start === -1) {
      // The last forwarded entry is gone (tree rewrite): re-baseline, forward nothing.
      this.cursor = { sessionId, lastEntryId: lastIdOf(entries) };
      return [];
    }
    const out: UsageRecordedMessage[] = [];
    const emit = send ?? ((msg: UsageRecordedMessage) => { out.push(msg); });
    for (let i = start; i < entries.length; i++) {
      const entry = entries[i] as { id?: unknown };
      const msg = usageMessageOf(entry, sessionId);
      if (msg) emit(msg);
      if (typeof entry.id === "string") cursor.lastEntryId = entry.id;
      this.collectCompaction(entry);
    }
    return out;
  }
}

/**
 * Drain and send. Never throws: a drain point must not disturb the pi event it
 * piggybacks on (`cache_warming_decision` in particular).
 */
export function drainUsageAndSend(
  drain: UsageDrain,
  sm: DrainSessionManager | undefined | null,
  send: (msg: UsageRecordedMessage) => void,
): void {
  try {
    if (!sm) return;
    drain.drain(sm, send);
  } catch (err) {
    console.error("[dashboard] usage drain failed:", err);
  }
}

/** Where the bridge flushes pending compactions (design B10). */
export type CompactionFlushPoint = "turn_start" | "settle" | "shutdown";

/**
 * Peek (at `turn_start` only) and flush pending compactions as synthesized
 * `session_compact` events; `shutdown` also clears the per-session state.
 * Never throws — it must not disturb the pi event it piggybacks on.
 */
export function flushCompactionsAndSend(
  drain: UsageDrain,
  sm: DrainSessionManager | undefined | null,
  sessionId: string,
  point: CompactionFlushPoint,
  send: (msg: EventForwardMessage) => void,
): void {
  try {
    if (sm && point === "turn_start") drain.peekCompactions(sm);
    drain.flushCompactions(sessionId, send);
  } catch (err) {
    console.error("[dashboard] compaction announce failed:", err);
  }
  if (point === "shutdown") drain.clearCompactions();
}

/**
 * Observe-only `cache_warming_decision` handler: a drain point that returns
 * no decision override (`undefined`), so pi applies its own `warm`/`stop`.
 * Synchronous and self-guarded — never throws back into pi.
 */
export function makeCacheWarmingDecisionHandler(runDrain: (ctx: unknown) => void) {
  return (_event: unknown, ctx: unknown): undefined => {
    try {
      runDrain(ctx);
    } catch (err) {
      console.error("[dashboard] cache_warming_decision drain failed:", err);
    }
    return undefined;
  };
}

/**
 * Shutdown ordering: flush undrained usage for the outgoing session BEFORE its
 * `session_unregister` (which ends the session server-side and drives the
 * final sidecar write), on the same socket.
 */
export function sendShutdownUsageThenUnregister(
  runDrain: () => void,
  sendUnregister: () => void,
): void {
  try {
    runDrain();
  } catch (err) {
    console.error("[dashboard] shutdown usage drain failed:", err);
  }
  sendUnregister();
}
