/**
 * In-memory stale-row summary per canonical folder (change: redesign-kb-folder-page-and-stale-resolver, design D5/D10).
 *
 *  - Counts come from the triage worker (`triage-runner.ts`), never the main thread; one computation runs per folder
 *    and concurrent callers share it (single-flight).
 *  - The cache stays valid while its fingerprint (the sorted drifted acknowledged targets + the staleness file's
 *    mtime) is unchanged. Nothing is ever written under the folder.
 *  - A failed or timed-out computation is negative-cached for {@link NEGATIVE_CACHE_MS}.
 *  - `/stats` reads {@link StaleSummaryService.staleCount}: the valid cache, else the last good value
 *    (stale-while-revalidate), else the drifted-record count, plus at most one background recompute per folder
 *    per {@link RECOMPUTE_INTERVAL_MS}.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { readStaleness } from "@blackbelt-technology/pi-dashboard-kb";
import { stalenessFilePath, type TriageCounts } from "./triage-core.js";
import { type TriageRunner, TriageTimeoutError } from "./triage-runner.js";

/** How long a failed count suppresses a new one for the folder. */
const NEGATIVE_CACHE_MS = 60_000;
/** Minimum spacing of `/stats`-triggered background recomputes per folder. */
const RECOMPUTE_INTERVAL_MS = 60_000;

/**
 * Acknowledged rows whose file drifted since the acknowledgement (sorted). Reads the extension-written
 * `dox-staleness.json` via kb's tolerant `readStaleness` (v1 sha-only strings and v2 records with stat baselines both
 * read; a future version reads as empty — never a false zero). Source-file drift ONLY — markdown drift is out of scope.
 */
export function driftedTargets(cwd: string): string[] {
  const records = readStaleness(stalenessFilePath(cwd));
  const drifted: string[] = [];
  for (const [rowPath, ack] of Object.entries(records)) {
    const abs = isAbsolute(rowPath) ? rowPath : resolve(cwd, rowPath);
    if (!existsSync(abs)) continue;
    let sha: string;
    try {
      sha = createHash("sha256").update(readFileSync(abs)).digest("hex");
    } catch {
      continue;
    }
    if (sha !== ack.sha256) drifted.push(rowPath);
  }
  return drifted.sort();
}

function stalenessMtime(cwd: string): number {
  try {
    return statSync(stalenessFilePath(cwd)).mtimeMs;
  } catch {
    return 0;
  }
}

/** The cache key of a folder's state: its drifted targets and the staleness file's mtime. */
function fingerprintOf(cwd: string, drifted: readonly string[]): string {
  return `${stalenessMtime(cwd)}\0${drifted.join("\0")}`;
}

/** A failed count. `status` is the HTTP answer: `504` for the deadline, `500` otherwise. */
export class SummaryFailure extends Error {
  readonly status: 504 | 500;
  constructor(message: string, status: 504 | 500) {
    super(message);
    this.name = "SummaryFailure";
    this.status = status;
  }
}

export interface StaleSummaryLogger {
  warn(m: string): void;
  error(m: string): void;
}

export interface StaleSummaryService {
  /** The folder's counts: the valid cache, a shared in-flight computation, or a new one. Rejects with {@link SummaryFailure}. */
  get(cwd: string): Promise<TriageCounts>;
  /** `staleCount` for `/stats`; may start one background recompute. Never throws, never writes. */
  staleCount(cwd: string): number;
  /** Drop the cache and failure for `cwd` (its rows changed); an in-flight count is discarded when it lands. */
  invalidate(cwd: string): void;
}

interface Entry {
  cache?: { value: TriageCounts; fingerprint: string };
  lastGood?: number;
  inflight?: Promise<TriageCounts>;
  failure?: { at: number; error: SummaryFailure };
  lastBackgroundAt?: number;
  /** Bumped by `invalidate`: a computation started under an older generation does not store its result. */
  generation: number;
}

export function createStaleSummaryService(opts: { runner: TriageRunner; logger?: StaleSummaryLogger }): StaleSummaryService {
  const { runner, logger } = opts;
  const entries = new Map<string, Entry>();
  const entryOf = (cwd: string): Entry => {
    let e = entries.get(cwd);
    if (!e) entries.set(cwd, (e = { generation: 0 }));
    return e;
  };
  const failureActive = (e: Entry): e is Entry & { failure: NonNullable<Entry["failure"]> } =>
    e.failure !== undefined && Date.now() - e.failure.at < NEGATIVE_CACHE_MS;

  function start(cwd: string, e: Entry, fingerprint: string): Promise<TriageCounts> {
    const generation = e.generation;
    const started = Date.now();
    const p: Promise<TriageCounts> = runner.run(cwd).then(
      (value) => {
        if (e.generation === generation) {
          e.cache = { value, fingerprint };
          e.lastGood = value.stale;
          e.failure = undefined;
        }
        return value;
      },
      (err: unknown) => {
        const timeout = err instanceof TriageTimeoutError;
        const message = err instanceof Error ? err.message : String(err);
        const failure = new SummaryFailure(timeout ? "stale summary timed out" : message, timeout ? 504 : 500);
        if (timeout) logger?.warn(`[kb-plugin] stale triage timed out cwd=${cwd} ms=${Date.now() - started}`);
        else logger?.error(`[kb-plugin] stale triage failed cwd=${cwd}: ${message}`);
        if (e.generation === generation) e.failure = { at: Date.now(), error: failure };
        throw failure;
      },
    );
    const tracked = p.finally(() => {
      if (e.inflight === tracked) e.inflight = undefined;
    });
    e.inflight = tracked;
    return tracked;
  }

  return {
    get(cwd) {
      const e = entryOf(cwd);
      const fingerprint = fingerprintOf(cwd, driftedTargets(cwd));
      if (e.cache && e.cache.fingerprint === fingerprint) return Promise.resolve(e.cache.value);
      if (e.inflight !== undefined) return e.inflight;
      if (failureActive(e)) return Promise.reject(e.failure.error);
      return start(cwd, e, fingerprint);
    },
    staleCount(cwd) {
      const e = entryOf(cwd);
      const drifted = driftedTargets(cwd);
      const fingerprint = fingerprintOf(cwd, drifted);
      if (e.cache && e.cache.fingerprint === fingerprint) return e.cache.value.stale;
      const now = Date.now();
      const due = e.lastBackgroundAt === undefined || now - e.lastBackgroundAt >= RECOMPUTE_INTERVAL_MS;
      if (e.inflight === undefined && !failureActive(e) && due) {
        e.lastBackgroundAt = now;
        start(cwd, e, fingerprint).catch(() => {}); // failure is logged and negative-cached by `start`
      }
      return e.lastGood ?? drifted.length;
    },
    invalidate(cwd) {
      const e = entries.get(cwd);
      if (!e) return;
      e.generation++;
      e.cache = undefined;
      e.failure = undefined;
      e.lastBackgroundAt = undefined;
      e.inflight = undefined;
    },
  };
}
