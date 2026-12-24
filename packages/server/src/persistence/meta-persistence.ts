/**
 * Per-session debounced `.meta.json` writer.
 * Each session gets its own debounce timer — updating session A
 * does not trigger a write for session B.
 *
 * A failed write keeps its entry and is retried with capped backoff until it
 * succeeds, so a full disk delays metadata instead of losing it.
 * See change: harden-log-retention-and-meta-writes (D1).
 */

import type { DisplayPrefs, PartialDisplayPrefs } from "@blackbelt-technology/pi-dashboard-shared/display-prefs.js";
import { mergeSessionMeta, metaPath, readSessionMeta, type SessionMeta, writeSessionMeta } from "@blackbelt-technology/pi-dashboard-shared/session-meta.js";
import type { ClosedReason } from "@blackbelt-technology/pi-dashboard-shared/types.js";

const DEBOUNCE_MS = 1000;
const RETRY_BASE_MS = 1000;
const RETRY_MAX_MS = 60_000;

type Liveness = { live: boolean; liveEpoch?: number; closedReason?: ClosedReason; endedAt?: number };

export interface MetaPersistenceOptions {
  /** Test seam: the sidecar writer (default `writeSessionMeta`). */
  writeMeta?: (sessionFile: string, meta: SessionMeta) => void;
  log?: Pick<Console, "warn" | "info">;
}

export interface MetaPersistence {
  /** Schedule a debounced write of the session's `.meta.json`. */
  save(sessionFile: string, meta: SessionMeta): void;
  /**
   * Synchronously set (or, when `override === null`, delete) the
   * per-session `displayPrefsOverride` field in `.meta.json`. Performs
   * read-modify-write via `mergeSessionMeta`, bypassing the debounce
   * queue so callers see the change reflected immediately on disk.
   * See change: configurable-chat-display.
   */
  setDisplayPrefsOverride(sessionFile: string, override: PartialDisplayPrefs | null): void;
  /**
   * Synchronously write the per-session `processDrawerCollapsed` field in
   * `.meta.json`, bypassing the debounce queue. See change:
   * persist-process-drawer-collapse.
   */
  setProcessDrawerCollapsed(sessionFile: string, collapsed: boolean): void;
  /**
   * Eagerly (atomically, NOT debounced) write the liveness marker fields
   * into `.meta.json`. Used to stamp `{ live, liveEpoch }` while a session
   * runs and `{ live:false, closedReason? }` on close, so the marker is
   * durable on disk before an unclean host shutdown. Merges onto any pending
   * debounced write so an in-flight stats update is not lost.
   * See change: reopen-sessions-after-shutdown.
   *
   * Optional `endedAt` is written in the same atomic write when present (the
   * shutdown-window evidence pairs it with the ending boot's `liveEpoch`). It
   * is NOT a liveness field: when omitted, the base's value is kept.
   * See change: fix-recovery-pi-signal-unregister (D2).
   *
   * Never throws: a failed write is retained and retried.
   */
  setLiveness(sessionFile: string, liveness: Liveness): void;
  /** Attempt all pending writes now. Never throws; failures stay queued. */
  flushAll(): void;
  /**
   * Flush the pending debounced write for ONE session file immediately (no-op
   * when none is pending). Used by the archive transition, which must not lose
   * a queued rename/tag before it writes `archived: true`. See change:
   * archive-sessions-lazy-load. Throws when the write fails; the state stays
   * queued for retry.
   */
  flush(sessionFile: string): void;
  /** Stop all debounce timers. */
  dispose(): void;
}

interface PendingWrite {
  /** Latest full snapshot from `save()`; absent when only liveness is pending. */
  meta?: SessionMeta;
  /** Unwritten liveness, applied on top of the snapshot so `save()` cannot drop it. */
  liveness?: Liveness;
  timer?: ReturnType<typeof setTimeout>;
  /** Delay before the next retry; 0 while the entry is not failing. */
  retryDelayMs: number;
}

/**
 * Liveness fields omitted from the payload MUST be cleared, not carried
 * forward from the prior sidecar — otherwise a stale `closedReason: "manual"`
 * survives a later `{ live:true }` re-activation and wrongly excludes a
 * resumed-then-crashed session from recovery.
 * See change: reopen-sessions-after-shutdown.
 */
function applyLiveness(meta: SessionMeta, liveness: Liveness): void {
  meta.live = liveness.live;
  if (liveness.liveEpoch !== undefined) meta.liveEpoch = liveness.liveEpoch;
  else delete meta.liveEpoch;
  if (liveness.closedReason !== undefined) meta.closedReason = liveness.closedReason;
  else delete meta.closedReason;
  if (liveness.endedAt !== undefined) meta.endedAt = liveness.endedAt;
}

/** Copy the fields the disk has; an absent one stays absent. */
function carryForward<K extends keyof SessionMeta>(meta: SessionMeta, onDisk: SessionMeta | undefined, keys: K[]): void {
  for (const key of keys) {
    if (onDisk?.[key] !== undefined) meta[key] = onDisk[key];
  }
}

/** Build the sidecar content for an entry from its snapshot, the disk and its liveness. */
function composeMeta(sessionFile: string, entry: PendingWrite): SessionMeta {
  const onDisk = readSessionMeta(sessionFile);
  const meta: SessionMeta = { ...(entry.meta ?? onDisk) };
  // The debounced path owns all fields EXCEPT the eager liveness marker
  // (see change: reopen-sessions-after-shutdown / design D2). `save()`
  // performs a full overwrite, so carry forward any on-disk liveness
  // fields the caller did not explicitly set — otherwise a routine stats
  // write would clobber `live`/`liveEpoch`/`closedReason`.
  // Load-bearing for the shutdown-window evidence too: a `live:false`
  // sidecar's `liveEpoch` survives routine stats writes ONLY because
  // `sessionToMeta` enumerates none of these three fields. Adding one of
  // them there silently defeats this read-back.
  // See change: fix-recovery-pi-signal-unregister (D2).
  if (entry.liveness) {
    applyLiveness(meta, entry.liveness);
  } else if (meta.live === undefined && meta.liveEpoch === undefined && meta.closedReason === undefined) {
    carryForward(meta, onDisk, ["live", "liveEpoch", "closedReason"]);
  }
  // Carry the three archive fields forward the same way when the caller did
  // not set them: a routine stats write for a still-archived (or just
  // restored) session must not drop `archived`/`archivedAt`/`restoredAt`.
  // See change: archive-sessions-lazy-load.
  if (meta.archived === undefined && meta.archivedAt === undefined && meta.restoredAt === undefined) {
    carryForward(meta, onDisk, ["archived", "archivedAt", "restoredAt"]);
  }
  return meta;
}

export function createMetaPersistence(options: MetaPersistenceOptions = {}): MetaPersistence {
  const writeMeta = options.writeMeta ?? writeSessionMeta;
  const log = options.log ?? console;
  // Keyed by sessionFile path
  const pending = new Map<string, PendingWrite>();

  function entryFor(sessionFile: string): PendingWrite {
    let entry = pending.get(sessionFile);
    if (!entry) {
      entry = { retryDelayMs: 0 };
      pending.set(sessionFile, entry);
    }
    return entry;
  }

  /**
   * Write the pending entry now. The entry is dropped only after the write
   * returned; on failure a retry is scheduled and the error is rethrown.
   */
  function writeNow(sessionFile: string): void {
    const entry = pending.get(sessionFile);
    if (!entry) return;
    clearTimeout(entry.timer);
    try {
      writeMeta(sessionFile, composeMeta(sessionFile, entry));
    } catch (err) {
      if (entry.retryDelayMs === 0) {
        log.warn(`[meta-persistence] cannot write ${metaPath(sessionFile)}, retrying until it succeeds:`, err);
      }
      entry.retryDelayMs = Math.min(entry.retryDelayMs * 2 || RETRY_BASE_MS, RETRY_MAX_MS);
      entry.timer = setTimeout(() => tryWrite(sessionFile), entry.retryDelayMs);
      throw err;
    }
    pending.delete(sessionFile);
    if (entry.retryDelayMs > 0) log.info(`[meta-persistence] recovered: wrote ${metaPath(sessionFile)}`);
  }

  /** `writeNow` for callers that cannot handle a throw (timers, shutdown). */
  function tryWrite(sessionFile: string): boolean {
    try {
      writeNow(sessionFile);
      return true;
    } catch {
      return false; // logged and rescheduled by writeNow
    }
  }

  return {
    setDisplayPrefsOverride(sessionFile: string, override: PartialDisplayPrefs | null): void {
      const existing = readSessionMeta(sessionFile) ?? {};
      if (override === null) {
        // Remove the field so the session falls back to pure global prefs.
        const { displayPrefsOverride: _drop, ...rest } = existing;
        writeSessionMeta(sessionFile, rest);
      } else {
        mergeSessionMeta(sessionFile, { displayPrefsOverride: override });
      }
    },

    setProcessDrawerCollapsed(sessionFile: string, collapsed: boolean): void {
      mergeSessionMeta(sessionFile, { processDrawerCollapsed: collapsed });
    },

    setLiveness(sessionFile, liveness): void {
      // Folds into any pending debounced write so a queued stats update is not
      // clobbered by this out-of-band write.
      const entry = entryFor(sessionFile);
      entry.liveness = { ...liveness, endedAt: liveness.endedAt ?? entry.liveness?.endedAt };
      // While failing, the scheduled retry carries it; do not shorten the delay.
      if (entry.retryDelayMs === 0) tryWrite(sessionFile);
    },

    save(sessionFile: string, meta: SessionMeta): void {
      const entry = entryFor(sessionFile);
      entry.meta = meta;
      // `endedAt` is not a liveness field: a newer snapshot that sets it wins.
      if (entry.liveness && meta.endedAt !== undefined) entry.liveness.endedAt = undefined;
      if (entry.retryDelayMs > 0) return; // the scheduled retry writes this snapshot
      clearTimeout(entry.timer);
      entry.timer = setTimeout(() => tryWrite(sessionFile), DEBOUNCE_MS);
    },

    flushAll(): void {
      let unwritten = 0;
      for (const sessionFile of [...pending.keys()]) {
        if (!tryWrite(sessionFile)) unwritten += 1;
      }
      if (unwritten > 0) log.warn(`[meta-persistence] flush: ${unwritten} sidecar(s) still unwritten`);
    },

    flush(sessionFile: string): void {
      writeNow(sessionFile);
    },

    dispose(): void {
      for (const entry of pending.values()) {
        clearTimeout(entry.timer);
      }
      pending.clear();
    },
  };
}
