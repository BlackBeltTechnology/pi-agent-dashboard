// Acknowledgement records for documented DOX rows (the staleness sidecar).
// Leaf module: imported by dox.ts (lint), dox-triage.ts (triage), verdict.ts
// (query-time freshness) and kb-extension (ack-on-edit) — deliberately
// dependency-free so lint and query time can never disagree through divergent
// copies. See change: add-kb-trust-verdicts-and-search-guard (sidecar v2).
import { randomBytes } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync, writeSync } from "node:fs";
import { dirname } from "node:path";

/** An acknowledgement record for one documented file. v2 records the stat
 *  baseline beside the hash so query-time freshness can skip the read; a v1
 *  (hash-only) record reads back with `size`/`mtimeMs` unknown — never zero. */
export interface AckRecord {
  sha256: string;
  size?: number;
  mtimeMs?: number;
}

/** Sidecar version. v1 = bare `Record<path, sha256>` (legacy, no version key);
 *  v2 = `{ version: 2, files: Record<path, AckRecord> }`. A FUTURE version is
 *  rejected by readers so its records can never silently misread as v2. */
export const STALENESS_VERSION = 2;

export interface StalenessFile {
  version: number;
  files: Record<string, AckRecord>;
}

/** Read a staleness sidecar, tolerant of v1 (sha-only strings) and v2 (records
 *  with the stat baseline). Unknown/corrupt shapes read as empty — never a
 *  crash, never a guessed record. Consumed by lint, triage, ack-on-edit, and
 *  query-time verdicts so all four agree on what "acknowledged" means. */
export function readStaleness(stalenessFile: string): Record<string, AckRecord> {
  if (!existsSync(stalenessFile)) return {};
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(stalenessFile, "utf8"));
  } catch {
    return {};
  }
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) return {};
  if (!("version" in raw)) {
    // v1: Record<path, sha256-string>
    const out: Record<string, AckRecord> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === "string") out[k] = { sha256: v };
    }
    return out;
  }
  if ((raw as { version?: unknown }).version !== STALENESS_VERSION) return {};
  const files = (raw as { files?: unknown }).files;
  if (files == null || typeof files !== "object" || Array.isArray(files)) return {};
  const out: Record<string, AckRecord> = {};
  for (const [k, rec] of Object.entries(files as Record<string, unknown>)) {
    if (rec == null || typeof rec !== "object") continue;
    const r = rec as { sha256?: unknown; size?: unknown; mtimeMs?: unknown };
    if (typeof r.sha256 !== "string") continue;
    out[k] = {
      sha256: r.sha256,
      size: typeof r.size === "number" ? r.size : undefined,
      mtimeMs: typeof r.mtimeMs === "number" ? r.mtimeMs : undefined,
    };
  }
  return out;
}

/** The sidecar's on-disk version, or null when absent/unversioned/unreadable.
 *  Writers use this to fail closed: a sidecar from a NEWER version must never
 *  be silently rewritten as v2 (that would delete its records). */
export function stalenessVersionOnDisk(stalenessFile: string): number | null {
  if (!existsSync(stalenessFile)) return null;
  try {
    const raw = JSON.parse(readFileSync(stalenessFile, "utf8")) as { version?: unknown };
    return typeof raw?.version === "number" ? raw.version : null;
  } catch {
    return null;
  }
}

// ── write serialization (change: redesign-kb-folder-page-and-stale-resolver, D6) ─────────────

/** A lock whose `at` is older than this is broken even when its pid is alive. */
const LOCK_STALE_MS = 30_000;
/** The holder refreshes `at` this often while it holds the lock. */
const LOCK_HEARTBEAT_MS = 2_000;
/** Default time a writer waits for the lock before giving up. */
const LOCK_DEFAULT_WAIT_MS = 10_000;
const LOCK_POLL_MS = 25;

export interface StalenessLockOptions {
  /** Max time to wait for a held lock (default {@link LOCK_DEFAULT_WAIT_MS}). */
  waitMs?: number;
  /** Heartbeat period (default {@link LOCK_HEARTBEAT_MS}); tests may shorten it. */
  heartbeatMs?: number;
  /** Age after which a live holder's lock is broken (default {@link LOCK_STALE_MS}). */
  staleMs?: number;
}

/** The lock could not be taken within the wait budget; the lock was NOT broken. */
export class StalenessLockTimeoutError extends Error {
  readonly code = "ELOCKTIMEOUT";
  constructor(lockFile: string, waitMs: number) {
    super(`dox-staleness lock ${lockFile} still held after ${waitMs} ms`);
  }
}

interface LockRecord {
  pid: number;
  at: number;
  token?: string;
}

function readLock(lockFile: string): LockRecord | "unreadable" | null {
  let text: string;
  try {
    text = readFileSync(lockFile, "utf8");
  } catch {
    return null; // gone
  }
  try {
    const rec = JSON.parse(text) as Partial<LockRecord>;
    if (typeof rec.pid === "number" && typeof rec.at === "number") return rec as LockRecord;
  } catch {
    /* half-written by its creator */
  }
  return "unreadable";
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0); // ban:process-kill-ok kb self-contained (no shared dep); signal 0 = liveness probe only
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM"; // exists, not ours
  }
}

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** True when the lock may be broken: its pid is dead or its heartbeat is older than `staleMs`.
 *  An unreadable file (creator mid-write) counts only by its mtime, never as dead. */
function lockBreakable(lockFile: string, rec: LockRecord | "unreadable", staleMs: number): boolean {
  if (rec === "unreadable") {
    try {
      return Date.now() - statSync(lockFile).mtimeMs > staleMs;
    } catch {
      return false;
    }
  }
  return !pidAlive(rec.pid) || Date.now() - rec.at > staleMs;
}

/** O_EXCL-create the lock holding `{pid, at, token}`; false when it already exists. */
function tryCreateLock(lockFile: string, token: string): boolean {
  try {
    const fd = openSync(lockFile, "wx");
    try {
      writeSync(fd, JSON.stringify({ pid: process.pid, at: Date.now(), token } satisfies LockRecord));
    } finally {
      closeSync(fd);
    }
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw e;
  }
}

/** Unlink a held lock when it is breakable (dead pid / stale `at`); true when the caller should retry at once. */
function breakIfBreakable(lockFile: string, staleMs: number): boolean {
  const held = readLock(lockFile);
  if (held === null) return true; // vanished between the failed create and the read
  if (!lockBreakable(lockFile, held, staleMs)) return false;
  // Re-read right before unlinking so a lock another writer just re-created is not removed.
  if (JSON.stringify(readLock(lockFile)) === JSON.stringify(held)) {
    try {
      unlinkSync(lockFile);
    } catch (e) {
      return (e as NodeJS.ErrnoException).code === "ENOENT"; // already broken by someone else; any other failure = wait/timeout
    }
  }
  return true;
}

/** Refresh `at` while `token` still owns the lock. Returns the timer (unref'd). */
function startHeartbeat(lockFile: string, token: string, everyMs: number): ReturnType<typeof setInterval> {
  const beat = setInterval(() => {
    try {
      const mine = readLock(lockFile);
      if (mine && mine !== "unreadable" && mine.token === token) writeFileSync(lockFile, JSON.stringify({ pid: process.pid, at: Date.now(), token }));
    } catch {
      /* best effort; a missed beat only matters after staleMs */
    }
  }, everyMs);
  beat.unref();
  return beat;
}

/** Take `<stalenessFile>.lock` (O_EXCL, `{pid, at}`), waiting up to `waitMs`. Starts a heartbeat that
 *  refreshes `at` (effective while the holder yields to the event loop). Returns the release function.
 *  A held lock is never broken unless its pid is dead or its `at` is stale. Throws {@link StalenessLockTimeoutError}. */
export function acquireStalenessLock(stalenessFile: string, opts: StalenessLockOptions = {}): () => void {
  const { waitMs = LOCK_DEFAULT_WAIT_MS, heartbeatMs = LOCK_HEARTBEAT_MS, staleMs = LOCK_STALE_MS } = opts;
  const lockFile = `${stalenessFile}.lock`;
  mkdirSync(dirname(lockFile), { recursive: true });
  const token = randomBytes(8).toString("hex");
  const deadline = Date.now() + waitMs;
  while (!tryCreateLock(lockFile, token)) {
    if (breakIfBreakable(lockFile, staleMs)) continue;
    if (Date.now() >= deadline) throw new StalenessLockTimeoutError(lockFile, waitMs);
    sleepSync(LOCK_POLL_MS);
  }
  const beat = startHeartbeat(lockFile, token, heartbeatMs);
  return () => {
    clearInterval(beat);
    const mine = readLock(lockFile);
    if (mine && mine !== "unreadable" && mine.token === token) {
      try {
        unlinkSync(lockFile);
      } catch {
        /* already gone */
      }
    }
  };
}

/** Run `fn` (a whole read-modify-write of the sidecar) holding the staleness lock. */
export function withStalenessLock<T>(stalenessFile: string, fn: () => T, opts?: StalenessLockOptions): T {
  const release = acquireStalenessLock(stalenessFile, opts);
  try {
    return fn();
  } finally {
    release();
  }
}

/** Write the sidecar by atomic rename so a killed writer never leaves a torn file. */
export function writeStalenessFile(stalenessFile: string, map: Record<string, AckRecord>): void {
  mkdirSync(dirname(stalenessFile), { recursive: true });
  const tmp = `${stalenessFile}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`;
  try {
    writeFileSync(tmp, `${JSON.stringify({ version: STALENESS_VERSION, files: map } satisfies StalenessFile, null, 2)}\n`, "utf8");
    renameSync(tmp, stalenessFile);
  } catch (e) {
    try {
      unlinkSync(tmp);
    } catch {
      /* nothing to clean */
    }
    throw e;
  }
}
