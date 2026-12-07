// Scopes (K6): the scope registry and the `lessons` store.
//   - `lessons` = `<root>/.pi/dashboard/context_manager/lessons.db`, `<root>` the git toplevel of the
//     session cwd (cwd fallback). Roots: `lessons:project` = `<root>/.pi/lessons/`, `lessons:global`
//     = `~/.pi/agent/lessons/`. A scope is *configured* when a root directory exists.
//   - Building (K6.1): an absent db is built through kb's atomic first-index path (`runIndexAtomic`,
//     never opened-to-create), coalesced in-process by canonical path on a `Symbol.for` map and guarded
//     across processes by `<lessons.db>.build-claim` (exclusive create, 10 s touch, live only while
//     touched within 30 s and its PID is alive on this host). The claim holder first removes every
//     foreign `<lessons.db>.tmp-<pid>` (+ `-wal`/`-shm`). Later passes are incremental `indexSource`
//     walks on a connection with `busy_timeout` 0: `SQLITE_BUSY` is retried by timer backoff
//     (25 → 400 ms) within the freshness budget, then deferred (one warning per session).
//   - Write generation (round 7): `lessons.writes` (append-only, size = generation) vs `lessons.indexed-gen` (the generation
//     the last successful pass sampled before its walk); every warm read marks the db dirty when they differ.
//   - Searches await a pending build/reindex within `KB_FRESHNESS_BUDGET_MS` and the call's signal:
//     cold expiry = `building`, warm expiry = `stale`. Expiry/abort abandon the wait, never the job.
//   - Retrieval (K6.2): `queryWorkerHost().run` with `workerOnly`, `owner`, `signal` and
//     `KB_QUERY_TIMEOUT_MS`; nothing searches on the session thread.
//   - Shutdown (per session): `release(owner)`, drop interest in builds/reindexes (a job is aborted when
//     no session is interested), `closeDb` (no hold) for at most 2,000 ms; never `shutdown()`, never a
//     delete. `purgeLessons(root)` is the only delete path (deletion barrier: `closeDb` + `hold`).
// See change: context-manager-kernel (tasks 8.1–8.5).
import { execFile } from "node:child_process"; // ban:child_process-ok (context-manager is self-contained like kb; one argv-only `git rev-parse --show-toplevel`, no pi-dashboard-shared dep)
import { randomUUID } from "node:crypto";
import { appendFileSync, closeSync, existsSync, fstatSync, futimesSync, linkSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, type Stats, statSync, unlinkSync, writeFileSync, writeSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  BUILDING_LINE,
  beginForcedSource,
  enrichHits,
  type FetchRequest,
  indexOptionsFromConfig,
  indexSource,
  type KbHit,
  KbIndexAborted,
  loadConfig,
  type NeighborsRead,
  type QueryOutcome,
  type QueryRequest,
  queryWorkerHost,
  type RenderedFetch,
  runIndexAtomic,
  type SearchRequest,
  SqliteFtsStore,
  searchOptsFromConfig,
  sourceGateIsStale,
  stampPass,
  stampSource,
} from "@blackbelt-technology/pi-dashboard-kb";
import { type GitCountsResult, getRegistry } from "./registry.js";
import type { KernelCtx } from "./state.js";

export { BUILDING_LINE };

// --- model-facing lines (mirror of kb-extension's `reindex.ts`; the kernel never imports kb-extension) ---
export const STALE_LINE = "(index refresh still running — results may be stale)";
export const CANCELLED_LINE = "(cancelled — no results retrieved)";

// --- registry ---

export type ScopeName = "docs" | "lessons" | "sessions" | "web" | "git";
/** `provider`: kb-extension's code through the registry slot; `store`: a database of the kernel; `none`: registered, nothing behind it. */
export const SCOPES: Readonly<Record<ScopeName, { source: "provider" | "store" | "none" }>> = {
  docs: { source: "provider" },
  lessons: { source: "store" },
  sessions: { source: "none" }, // phase 2 (D9)
  web: { source: "none" }, // phase 4 (D8)
  git: { source: "provider" },
};

/** Scope outcome union (K7). */
export type ScopeOutcome = "ok" | "stale" | "building" | "timeout" | "failed" | "cancelled" | "unavailable" | "empty";
export interface ScopeSearchResult {
  outcome: ScopeOutcome;
  hits: KbHit[];
  /** The exact line printed for the outcome, when it has one. */
  status?: string;
}
export interface ScopeGetResult {
  outcome: ScopeOutcome;
  rendered?: RenderedFetch;
  status?: string;
}
/** `owner` is the session's `SessionManager` (what `release(owner)` cancels). */
export interface ScopeCall {
  cwd: string;
  owner: object;
  signal?: AbortSignal;
}
export interface ScopeSearchArgs {
  query: string;
  limit?: number;
  docType?: string;
}

// --- env (mirror of kb-extension `reindex.ts`) ---

const DEFAULT_FRESHNESS_BUDGET_MS = 1500;
const MAX_FRESHNESS_BUDGET_MS = 60_000;
/** `KB_FRESHNESS_BUDGET_MS`: strict non-negative integer, `0` = never wait, clamped; anything else → default. */
function freshnessBudgetMs(): number {
  const v = (process.env.KB_FRESHNESS_BUDGET_MS ?? "").trim();
  return /^\d+$/.test(v) ? Math.min(Number(v), MAX_FRESHNESS_BUDGET_MS) : DEFAULT_FRESHNESS_BUDGET_MS;
}
/** `KB_QUERY_TIMEOUT_MS`: strict integer clamped to [1000, 600000]; anything else → 60000. */
function queryTimeoutMs(): number {
  const v = (process.env.KB_QUERY_TIMEOUT_MS ?? "").trim();
  return /^\d+$/.test(v) ? Math.min(600_000, Math.max(1000, Number(v))) : 60_000;
}

// --- paths ---

const LESSONS_DB_PARTS = [".pi", "dashboard", "context_manager", "lessons.db"] as const;
const BUILD_CLAIM_SUFFIX = ".build-claim";
const CLAIM_LIVE_MS = 30_000;
const CLAIM_TOUCH_MS = 10_000;
const TAKEOVER_LOCK_STALE_MS = 5000;
const SHUTDOWN_CLOSE_CAP_MS = 2000;
const REINDEX_DEBOUNCE_MS = 500;
const BUSY_BACKOFF_START_MS = 25;
const BUSY_BACKOFF_MAX_MS = 400;
const MARKDOWN_RE = /\.(md|mdx|markdown)$/i;

export const lessonsDb = (root: string): string => join(root, ...LESSONS_DB_PARTS);
export const claimPath = (db: string): string => `${db}${BUILD_CLAIM_SUFFIX}`;

const realOrSelf = (p: string): string => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};

const roots = new Map<string, Promise<string>>();
/** `<root>`: the git toplevel of `cwd` (`git rev-parse --show-toplevel`), else `cwd`; canonical (realpath). Cached per cwd. */
export function resolveRoot(cwd: string): Promise<string> {
  let p = roots.get(cwd);
  if (!p) {
    p = new Promise<string>((done) => {
      const fallback = realOrSelf(cwd);
      if (!existsSync(cwd)) return done(fallback);
      execFile("git", ["rev-parse", "--show-toplevel"], { cwd, timeout: 5000 }, (err, stdout) => {
        const top = err ? "" : String(stdout).trim();
        done(top ? realOrSelf(top) : fallback);
      });
    });
    roots.set(cwd, p);
  }
  return p;
}

interface LessonsRoot {
  id: "lessons:project" | "lessons:global";
  dir: string;
}
/** Both lessons root directories (existing or not). */
const lessonsRootDirs = (root: string): LessonsRoot[] => [
  { id: "lessons:project", dir: join(root, ".pi", "lessons") },
  { id: "lessons:global", dir: join(homedir(), ".pi", "agent", "lessons") },
];

interface LessonsTarget {
  root: string;
  db: string;
  /** The configured roots: those whose path is a directory (canonical paths). */
  dirs: LessonsRoot[];
  /** Root ids whose path is confirmed absent (`ENOENT`/`ENOTDIR`): their indexed rows are dropped. Unreadable ≠ removed. */
  gone: LessonsRoot["id"][];
}
/** A root path's state: a directory, confirmed absent, or unknown (an unreadable path is neither). */
function rootState(dir: string): "dir" | "gone" | "unknown" {
  try {
    return statSync(dir).isDirectory() ? "dir" : "gone"; // a regular file is no lessons root
  } catch (e) {
    const code = (e as NodeJS.ErrnoException)?.code;
    return code === "ENOENT" || code === "ENOTDIR" ? "gone" : "unknown";
  }
}
/** Which roots are configured / confirmed removed: a cheap stat of the root directories, no walk. */
const rootsSig = (t: LessonsTarget): string => `${t.dirs.map((d) => d.id).join(",")}|${t.gone.join(",")}`;
/** The lessons target of a cwd; `dirs` is empty when the scope is not configured. */
async function lessonsTarget(cwd: string): Promise<LessonsTarget> {
  const root = await resolveRoot(cwd);
  const states = lessonsRootDirs(root).map((d) => ({ d, state: rootState(d.dir) }));
  const dirs = states.filter((x) => x.state === "dir").map(({ d }) => ({ ...d, dir: realOrSelf(d.dir) }));
  return { root, db: lessonsDb(root), dirs, gone: states.filter((x) => x.state === "gone").map(({ d }) => d.id) };
}

// --- build claim ---

interface Claim {
  pid: number;
  hostname: string;
  startedAt: number;
  /** Ownership identity (`g<gen>-<uuid>`, fresh per acquisition); `""` for a claim written without one (never anyone's own). */
  token: string;
  /** Takeover generation: 1 for a claim created fresh, the replaced stale claim's generation + 1 for a takeover (written by the taker); 0 = none written. */
  gen: number;
}
function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0); // ban:process-kill-ok signal 0 = liveness probe only
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException)?.code === "EPERM";
  }
}
function parseClaim(text: string): Claim | null {
  try {
    const c = JSON.parse(text) as Partial<Claim>;
    return typeof c.pid === "number" ? { pid: c.pid, hostname: String(c.hostname ?? ""), startedAt: Number(c.startedAt ?? 0), token: typeof c.token === "string" ? c.token : "", gen: Number.isInteger(c.gen) ? Number(c.gen) : 0 } : null;
  } catch {
    return null;
  }
}
function readClaim(path: string): Claim | null {
  try {
    return parseClaim(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}
/** A claim file's liveness from what was read of it: the claim of ANOTHER live process, or null (expired, or ours / a dead local pid's). */
function liveClaimOf(mtimeMs: number, claim: Claim | null, now: number): Claim | null {
  if (now - mtimeMs > CLAIM_LIVE_MS) return null;
  if (!claim) return { pid: 0, hostname: "", startedAt: 0, token: "", gen: 0 }; // just created, content not written yet
  if (claim.hostname === hostname() && (claim.pid === process.pid || !isProcessAlive(claim.pid))) return null;
  return claim;
}
/** The live claim of ANOTHER process, or null. Live = touched within 30 s and (on this host) its PID alive. */
function liveForeignClaim(db: string, now = Date.now()): Claim | null {
  const path = claimPath(db);
  let mtime: number;
  try {
    mtime = statSync(path).mtimeMs;
  } catch {
    return null;
  }
  return liveClaimOf(mtime, readClaim(path), now);
}
const claimToken = (gen: number): string => `g${gen}-${randomUUID()}`;
const genOfToken = (token: string): number => Number(/^g(\d+)-/.exec(token)?.[1] ?? 0);
const claimBody = (gen: number, token: string): string => JSON.stringify({ pid: process.pid, hostname: hostname(), startedAt: Date.now(), token, gen } satisfies Claim);
/** Exclusive create of `path` holding `body`; false when it already exists. */
function createExclusive(path: string, body: string): boolean {
  try {
    const fd = openSync(path, "wx");
    try {
      writeSync(fd, body);
    } finally {
      closeSync(fd);
    }
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code !== "EEXIST") throw e;
    return false;
  }
}
type Acquired = { mine: true; token: string } | { mine: false; pid: number };
const lockToken = (): string => `${process.pid}-${randomUUID()}`;
const LOCK_DEPTH_MAX = 3;
/**
 * Exclusive lock at `lock` (exclusive create of a unique token): the token, or null when another contender holds it.
 * Held for a synchronous section only, so a lock older than 5 s is a crashed holder's. A losing contender never
 * unlinks a lock it merely observed: a stale one is reclaimed only under a meta-lock keyed by that exact lock's
 * identity (inode + mtime), and unlinked only after the identity is re-read under the meta-lock — a replacement lock
 * a faster contender created meanwhile has another identity and is left alone.
 */
export function takeLock(lock: string, depth = 0): string | null {
  const token = lockToken();
  if (createExclusive(lock, token)) return token;
  if (depth >= LOCK_DEPTH_MAX) return null;
  let seen: Stats;
  try {
    seen = statSync(lock);
  } catch {
    return depth + 1 < LOCK_DEPTH_MAX ? takeLock(lock, depth + 1) : null; // released meanwhile: contend again
  }
  if (Date.now() - seen.mtimeMs <= TAKEOVER_LOCK_STALE_MS) return null;
  const meta = `${lock}.reclaim-${seen.ino}-${seen.mtimeMs}`;
  const held = takeLock(meta, depth + 1);
  if (!held) return null;
  try {
    removeIf(lock, (_content, st) => st.ino === seen.ino && st.mtimeMs === seen.mtimeMs); // only the expired lock we judged: another generation goes back
    return createExclusive(lock, token) ? token : null; // another generation (or a faster contender) keeps it
  } finally {
    releaseLock(meta, held);
  }
}
/**
 * Remove `path` only when `discard(content, stats)` says the file really there is the one meant. A check followed by an
 * unlink leaves a gap in which a contender can replace the file and the unlink then removes ITS file; so the file is
 * first renamed to a unique tombstone name (atomic: what leaves `path` is exactly what is then examined), judged, and
 * unlinked only when `discard` holds. A file that proves to be another's goes back by `link` (a newer file at `path`
 * wins: `EEXIST`). POSIX has no unlink-if-content primitive: that transient absence of a foreign file — reached only by a
 * contender frozen exactly between its look and this rename — is the residue; every holder re-checks its claim
 * (`fenceClaim`) before its mutations and `lessons.db` is a derived cache, so the worst case is an aborted build and a rebuild.
 */
function removeIf(path: string, discard: (content: string, st: Stats) => boolean): boolean {
  const aside = `${path}.gone-${randomUUID()}`;
  try {
    renameSync(path, aside);
  } catch {
    return false; // already gone
  }
  let ok = false;
  try {
    ok = discard(readFileSync(aside, "utf8"), statSync(aside));
  } catch {}
  let restored = ok;
  if (!ok) {
    try {
      linkSync(aside, path);
      restored = true;
    } catch {} // a failed put-back keeps the foreign file under `aside` (never deleted)
  }
  if (restored) {
    try {
      unlinkSync(aside);
    } catch {}
  }
  return ok;
}
/** Remove `path` when `owns(its content)`; a file that is not ours is never touched (not even moved aside): the look comes first. */
function unlinkIfOwned(path: string, owns: (content: string) => boolean): void {
  try {
    if (!owns(readFileSync(path, "utf8"))) return;
  } catch {
    return; // gone or unreadable
  }
  removeIf(path, owns); // re-judged on the file that really left `path`
}
/** Remove `lock` when it still holds `token` (a lock reclaimed from a slow holder is not the holder's to remove). */
export function releaseLock(lock: string, token: string): void {
  unlinkIfOwned(lock, (content) => content === token);
}
/**
 * Under `lock`: re-check the claim (it may have been replaced since the first look), then replace it with the next
 * generation (the replaced claim's + 1, so a former holder can tell a takeover from its own claim by generation as
 * well as token). `null` = lost the create.
 */
function replaceStale(db: string, path: string): Acquired | null {
  const now = liveForeignClaim(db);
  if (now) return { mine: false, pid: now.pid };
  let replaced = readClaim(path)?.gen ?? 0;
  // the lock may have been reclaimed from a slow contender: the removal judges the file it really moved, so a live claim a faster one created meanwhile goes back
  if (
    !removeIf(path, (content, st) => {
      const stale = liveClaimOf(st.mtimeMs, parseClaim(content), Date.now()) === null;
      if (stale) replaced = Math.max(replaced, parseClaim(content)?.gen ?? 0);
      return stale;
    })
  ) {
    const live = liveForeignClaim(db);
    if (live) return { mine: false, pid: live.pid };
  }
  const gen = replaced + 1;
  const token = claimToken(gen);
  return createExclusive(path, claimBody(gen, token)) ? { mine: true, token } : null;
}
/** The stale-claim takeover under `<claim>.takeover`: `null` when the create was lost. */
function takeOver(db: string, path: string, lock: string): Acquired | null {
  const held = takeLock(lock);
  if (!held) return { mine: false, pid: readClaim(path)?.pid ?? 0 }; // another contender is replacing it
  try {
    return replaceStale(db, path);
  } finally {
    releaseLock(lock, held);
  }
}
/**
 * Take the claim (exclusive create). A stale claim is replaced only under `<claim>.takeover` (`takeLock`: a lock a
 * losing contender cannot unlink), and the claim is re-checked under the lock, so a contender that lost the race never
 * unlinks the claim a faster one just created.
 */
function acquireClaim(db: string): Acquired {
  const path = claimPath(db);
  mkdirSync(dirname(db), { recursive: true });
  for (let i = 0; i < 3; i++) {
    const token = claimToken(1);
    if (createExclusive(path, claimBody(1, token))) return { mine: true, token };
    const live = liveForeignClaim(db);
    if (live) return { mine: false, pid: live.pid };
    const done = takeOver(db, path, `${path}.takeover`);
    if (done) return done;
  }
  throw new Error("lessons build claim is contended");
}
/** The claim is still the one acquired with `token`: same token and the generation that token was issued for. */
const ownsClaimText = (text: string, token: string): boolean => {
  const claim = token === "" ? null : parseClaim(text);
  return claim?.token === token && claim.gen === genOfToken(token);
};
const ownsClaim = (db: string, token: string): boolean => {
  try {
    return ownsClaimText(readFileSync(claimPath(db), "utf8"), token);
  } catch {
    return false;
  }
};

/** A former holder's claim was taken over (it missed its heartbeat): it may not publish or delete anything any more. */
class ClaimLost extends Error {
  constructor() {
    super("lessons build claim lost");
  }
}
/** Throws `ClaimLost` unless the claim is still ours: called immediately before each mutation of the store. */
function fenceClaim(db: string, token: string): void {
  if (!ownsClaim(db, token)) throw new ClaimLost();
}

/**
 * Touch the claim at `path` only while it still carries `token`: the file is opened once, its token read from that
 * very handle and the time set on the handle (`futimes`), so a successor's replacement claim (another inode) is never
 * touched by pathname. False = the claim is gone or no longer ours; any other fault leaves it to the next beat.
 */
export function touchOwnedClaim(path: string, token: string): boolean {
  let fd: number;
  try {
    fd = openSync(path, "r");
  } catch (e) {
    return (e as NodeJS.ErrnoException)?.code !== "ENOENT";
  }
  try {
    if (parseClaim(readFileSync(fd, "utf8"))?.token !== token) return false;
    const now = new Date();
    futimesSync(fd, now, now);
    return true;
  } catch {
    return true;
  } finally {
    closeSync(fd);
  }
}
/** Keep the claim live (10 s touch) until the returned function is called; `onLost` runs once when the claim is no longer ours. */
function startClaimBeat(db: string, token: string, onLost: () => void = () => {}): () => void {
  const beat = setInterval(() => {
    if (touchOwnedClaim(claimPath(db), token)) return;
    clearInterval(beat);
    onLost();
  }, CLAIM_TOUCH_MS);
  beat.unref?.();
  return () => clearInterval(beat);
}
/** Remove the claim only when it still carries `token` (a claim replaced as stale is not ours to remove). */
function releaseClaim(db: string, token: string): void {
  unlinkIfOwned(claimPath(db), (content) => ownsClaimText(content, token));
}
/**
 * Remove every `<db>.tmp-<pid>` (+ `-wal`/`-shm`) whose PID is not ours: only the claim holder builds, so they are a
 * crashed or recycled-PID builder's litter. Each candidate is examined first through one open handle (its inode),
 * then renamed to a name only this holder uses, and the file that really left the name is checked against that
 * inode and the claim: the same inode under a claim still ours (a claim is never regained) is deleted; a different
 * file (another generation's temp took the name after the look) or a claim lost meanwhile (this holder was frozen and
 * a successor took over — its temp is among these) sends the file back by `link` and `fence` stops the sweep when the
 * claim is gone. Residue: a file moved aside is absent from its name until it is linked back, and a newer file that
 * took the name meanwhile wins it (`EEXIST`: the displaced one is dropped); a builder whose temp was displaced fails
 * its install and rebuilds (a derived cache).
 */
function sweepForeignTemps(db: string, token: string, fence: () => void): void {
  const dir = dirname(db);
  const prefix = `${basename(db)}.tmp-`;
  let entries: string[] = [];
  try {
    entries = readdirSync(dir);
  } catch {}
  const foreign = entries.filter((e) => {
    const pid = Number(e.slice(prefix.length).split(/[.-]/)[0]);
    return e.startsWith(prefix) && Number.isInteger(pid) && pid !== process.pid;
  });
  foreign.forEach((e, n) => {
    fence(); // the cheap early exit
    if (sweepOne(db, token, join(dir, e), join(dir, `.swept-${token}-${n}`)) === "kept") fence(); // throws ClaimLost when the claim is not ours
  });
}

/** Logged once per process: an entry displaced during a restoration is kept, where it is, under a token-named name. */
let warnedKept = false;
function warnKept(path: string): void {
  if (warnedKept) return;
  warnedKept = true;
  console.warn(`[context-manager] a lessons store entry displaced during a takeover was kept at ${path} (a newer generation holds its name)`);
}

/** The same directory entry as examined (inode, device and, for a file, modification time). */
const sameEntry = (a: Stats, b: Stats, withMtime: boolean): boolean => a.ino === b.ino && a.dev === b.dev && (!withMtime || a.mtimeMs === b.mtimeMs);

/**
 * One temp of the sweep: `deleted`, `gone` (already absent) or `kept` (put back: not the examined file, or the claim is
 * not ours). Ownership is established before the move (the caller's fence) and what moved is verified after it (inode,
 * device and mtime against the look). Putting it back never overwrites: when a newer file took the name meanwhile both
 * are kept, the moved one under its token-named `aside` name (logged once).
 */
function sweepOne(db: string, token: string, from: string, aside: string): "deleted" | "gone" | "kept" {
  let fd: number;
  try {
    fd = openSync(from, "r"); // the look: this very file
  } catch {
    return "gone";
  }
  try {
    const seen = fstatSync(fd);
    try {
      renameSync(from, aside);
    } catch {
      return "gone";
    }
    let same = false;
    try {
      same = sameEntry(lstatSync(aside), seen, true);
    } catch {}
    const mine = same && ownsClaim(db, token);
    if (!mine) {
      try {
        linkSync(aside, from);
      } catch {
        warnKept(aside); // the name was recreated (EEXIST) or the put-back failed: the entry is not ours to delete, it stays under its token-named name
        return "kept";
      }
    }
    try {
      unlinkSync(aside);
    } catch {}
    return mine ? "deleted" : "kept";
  } finally {
    closeSync(fd);
  }
}

// --- shared state: jobs per canonical db path (process-global, `Symbol.for`) ---

type JobEnd = { kind: "done" } | { kind: "deferred" } | { kind: "foreign"; pid: number; warm?: boolean } | { kind: "aborted" } | { kind: "failed"; error: Error };
interface Job {
  kind: "build" | "reindex";
  promise: Promise<JobEnd>;
  controller: AbortController;
  /** The write generation sampled when the job started: what its pass covers. */
  gen: number;
  /** Sessions that started or joined the job; it is aborted when the last one leaves. */
  interested: Set<object>;
}
interface Shared {
  db: string;
  root: string;
  job?: Job;
  /** A write happened since the running/last job started, or a pass was deferred/failed/aborted: the next trigger or search reindexes. */
  dirty: boolean;
  /** The configured/removed lessons roots (`rootsSig`) the last pass started from; a read that sees another set reconciles first. */
  rootsSig?: string;
  pending?: { timer: ReturnType<typeof setTimeout>; owners: Set<object> };
  /** Purges queued or running: while above 0 searches resolve `cancelled` and nothing reopens the db. */
  purging: number;
  /** Tail of the local purge queue (purges of one db run one at a time: the worker hold is not counted). */
  purgeTail: Promise<unknown>;
}
interface Session {
  /** Databases this session touched (what its shutdown releases). */
  dbs: Set<string>;
  /** Databases whose first pass of this session is done. */
  synced: Set<string>;
  warnedBusy: boolean;
  /** Aborted by this session's shutdown: its waits and requests stop, whatever other sessions keep a shared job alive. */
  stop: AbortController;
}

const BUILDS_KEY = Symbol.for("pi-dashboard.context-manager.lessons-builds.v1");
const shareds = ((globalThis as Record<symbol, Map<string, Shared> | undefined>)[BUILDS_KEY] ??= new Map<string, Shared>());
const sessions = new WeakMap<object, Session>();

function sharedFor(root: string): Shared {
  const db = lessonsDb(root);
  let sh = shareds.get(db);
  if (!sh) {
    sh = { db, root, dirty: false, purging: 0, purgeTail: Promise.resolve() };
    shareds.set(db, sh);
  }
  return sh;
}
function sessionOf(owner: object): Session {
  let s = sessions.get(owner);
  if (!s) {
    s = { dbs: new Set(), synced: new Set(), warnedBusy: false, stop: new AbortController() };
    sessions.set(owner, s);
  }
  return s;
}

const isBusy = (e: unknown): boolean => {
  const err = e as { errcode?: unknown; message?: unknown };
  return err?.errcode === 5 || err?.errcode === 6 || /SQLITE_BUSY|database is locked/i.test(String(err?.message ?? ""));
};
const asError = (e: unknown): Error => (e instanceof Error ? e : new Error(String(e)));
const sleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((done) => {
    const t = setTimeout(done, ms);
    t.unref?.();
    signal.addEventListener("abort", () => (clearTimeout(t), done()), { once: true });
  });

const warnInstallFailure = (line: string): void => {
  if (line.includes("install-failed")) console.warn(line);
};

// --- lesson-write generation (a write during another process's first build, or racing its publication) ---

const WRITES_FILE = "lessons.writes";
const INDEXED_GEN_FILE = "lessons.indexed-gen";
const writesPath = (db: string): string => join(dirname(db), WRITES_FILE);
const indexedGenPath = (db: string): string => join(dirname(db), INDEXED_GEN_FILE);
/** Persist "a lesson was written now" in the store directory: one atomic append (`O_APPEND`) of `<ms> <pid>`. */
function recordWrite(db: string): void {
  try {
    mkdirSync(dirname(db), { recursive: true });
    appendFileSync(writesPath(db), `${Date.now()} ${process.pid}\n`);
  } catch {} // best effort (a read-only store location): a build elsewhere then misses this write, the next one or a restart reindexes
}
/** The write generation: the size of the append-only `lessons.writes` (every recorded write grows it); 0 when nothing was recorded. */
function writeGeneration(db: string): number {
  try {
    return statSync(writesPath(db)).size;
  } catch {
    return 0;
  }
}
/** The write generation the last successful pass (any process) started from; 0 when none was recorded. */
function indexedGeneration(db: string): number {
  try {
    const n = Number(readFileSync(indexedGenPath(db), "utf8").trim());
    return Number.isFinite(n) ? n : 0;
  } catch {
    return 0;
  }
}
/**
 * Record, after a successful pass, the generation sampled BEFORE it walked (a write recorded during the walk is newer than
 * it, so the next warm read reindexes). Atomic (temp + rename, never creating the store directory); best effort: a missing
 * record only costs one more pass.
 */
function recordIndexedGeneration(db: string, gen: number): void {
  const tmp = `${indexedGenPath(db)}.tmp-${process.pid}`;
  try {
    writeFileSync(tmp, String(gen));
    renameSync(tmp, indexedGenPath(db));
  } catch {
    try {
      unlinkSync(tmp);
    } catch {}
  }
}
/**
 * A warm read compares the durable write generation with the indexed one: a write another process recorded after this
 * session's last pass (e.g. appended just after a builder published and marked its session synced) marks the db dirty.
 * A running pass that sampled the current generation covers it.
 */
function noteWriteGeneration(sh: Shared): void {
  if (sh.dirty || !existsSync(sh.db)) return;
  const written = writeGeneration(sh.db);
  if (written !== indexedGeneration(sh.db) && written !== sh.job?.gen) sh.dirty = true;
}

/** The first build: claim → sweep foreign temps → `runIndexAtomic` → release the claim. */
async function runBuild(sh: Shared, signal: AbortSignal, gen: number): Promise<JobEnd> {
  const claim = acquireClaim(sh.db);
  if (!claim.mine) return { kind: "foreign", pid: claim.pid };
  const { token } = claim;
  const lost = new AbortController();
  const stopBeat = startClaimBeat(sh.db, token, () => lost.abort());
  let fenced = false;
  const fence = (): void => {
    try {
      fenceClaim(sh.db, token);
    } catch (e) {
      fenced = true;
      throw e;
    }
  };
  try {
    if (existsSync(sh.db)) return { kind: "done" }; // another process installed it while we claimed
    const target = await lessonsTarget(sh.root);
    sh.rootsSig = rootsSig(target);
    const { dirs } = target;
    if (!dirs.length) return { kind: "done" };
    sweepForeignTemps(sh.db, token, fence);
    const cfg = loadConfig(sh.root);
    fence(); // the cheap early exit; the cold-only build below is what makes a frozen holder harmless
    // COLD-ONLY: this build indexes into its own temp and never opens `lessons.db`. A holder frozen after its fence while a
    // successor publishes finds the database present and gets `exists` (the successor's index serves; nothing of this build
    // reaches it); the publish is an exclusive create (`link` fails with EEXIST). `stillOwner` (the claim is still ours) is
    // evaluated by kb right BEFORE the publication (false: nothing is published) and right AFTER it (false: the entry is
    // removed iff it is still this build's inode, a successor's file is left alone); with no database left in place the
    // fence after the run reports a lost claim as `foreign`. Residual windows (a derived cache: the worst case is a rebuild): a takeover landing between
    // that post-check and the fence leaves this build's complete index published; between the syscall and the removal the
    // loser's index is visible, so a successor whose own exclusive publish lands inside that interval gets `EEXIST`, discards
    // its build and the loser's index is then removed (no database until the next search rebuilds it); on a filesystem without
    // hard links kb refuses the cold-only publication (`unsupported`, nothing published): the build ends `failed` (`lessons provider error: filesystem without hard links`) and each search retries it.
    const built = await runIndexAtomic({
      dbPath: sh.db,
      sources: dirs.map((d) => ({ id: d.id, dir: d.dir })),
      indexOpts: indexOptionsFromConfig(cfg, { respectGitignore: false, signal: AbortSignal.any([signal, lost.signal]) }),
      gate: cfg,
      coldOnly: true,
      stillOwner: () => ownsClaim(sh.db, token),
      log: (line) => (fenced ? undefined : warnInstallFailure(line)),
    });
    if (!existsSync(sh.db)) fence(); // nothing is in place: a claim lost during the publication is `foreign` (`building`), not a finished build
    if ((built as { status?: string }).status === "unsupported" && !existsSync(sh.db)) return { kind: "failed", error: new Error("filesystem without hard links") }; // nothing published and a retry cannot succeed here: an explicit failure, never an empty `ok` (review r9 B5)
    if ((built as { status?: string }).status !== "exists" && existsSync(sh.db)) recordIndexedGeneration(sh.db, gen); // a write recorded after `gen` (during the walk or later) leaves the next warm read dirty
    return { kind: "done" };
  } catch (e) {
    if (fenced || lost.signal.aborted || !ownsClaim(sh.db, token)) return { kind: "foreign", pid: readClaim(claimPath(sh.db))?.pid ?? 0 }; // a successor builds: nothing of this build is published
    return signal.aborted || e instanceof KbIndexAborted ? { kind: "aborted" } : { kind: "failed", error: asError(e) };
  } finally {
    stopBeat();
    releaseClaim(sh.db, token);
  }
}

/** A confirmed-removed root keeps no searchable rows (`dropRoot` needs a complete (root,path)→chunk map). */
function dropGoneRoots(store: SqliteFtsStore, gone: readonly string[], fence: () => void): void {
  const indexed = store.listRoots();
  const drop = gone.filter((id) => indexed.includes(id));
  if (drop.length) store.reconcileChunkMap();
  for (const id of drop) store.dropRoot(id, fence); // the claim is re-checked inside the drop's own transaction, right before it commits
}

/** Walk every lessons root into `store`; a root failing does not stop the other (reported after the loop and the pass stamp). */
async function reindexDirs(store: SqliteFtsStore, cfg: ReturnType<typeof loadConfig>, dirs: LessonsTarget["dirs"], signal: AbortSignal, heartbeat: () => void): Promise<void> {
  // `heartbeat` (per file) is also the `fence`: indexSource re-checks it inside its write transaction right before each commit (the deletion sweep of an empty walk included)
  let failure: unknown;
  for (const d of dirs) {
    try {
      const force = sourceGateIsStale(store, cfg, d.id);
      const st = await indexSource(store, { root: d.id, dir: d.dir }, indexOptionsFromConfig(cfg, { force, respectGitignore: false, signal, heartbeat, fence: heartbeat, onFirstBatch: force ? beginForcedSource(store, d.id) : undefined }));
      if (!st.missing) stampSource(store, cfg, d.id);
    } catch (e) {
      if (signal.aborted || e instanceof KbIndexAborted || e instanceof ClaimLost || isBusy(e)) throw e;
      failure ??= e;
    }
  }
  stampPass(store, cfg);
  if (failure !== undefined) throw failure;
}

/**
 * One incremental pass over the existing db, write handle with `busy_timeout` 0. It holds the SAME build claim as a cold build
 * from its enumeration through the generation record, so two warm passes (any processes) never interleave: an older pass
 * that listed the lessons before a new one existed cannot delete the row a newer pass indexed (review r8 B3). No claim =
 * `foreign` (the holder's pass runs; this read serves the existing index as `stale` and the next trigger retries). The claim
 * is re-checked per file (`heartbeat`) and before the generation is recorded; a lost claim records nothing.
 */
async function reindexOnce(sh: Shared, signal: AbortSignal, gen: number): Promise<JobEnd> {
  const claim = acquireClaim(sh.db);
  if (!claim.mine) return { kind: "foreign", pid: claim.pid, warm: true };
  const { token } = claim;
  const lost = new AbortController();
  const stopBeat = startClaimBeat(sh.db, token, () => lost.abort());
  let store: SqliteFtsStore | undefined;
  try {
    const target = await lessonsTarget(sh.root);
    sh.rootsSig = rootsSig(target);
    const { dirs, gone } = target;
    if (!dirs.length) return { kind: "done" };
    const cfg = loadConfig(sh.root);
    const passSignal = AbortSignal.any([signal, lost.signal]);
    store = new SqliteFtsStore(sh.db, { busyTimeoutMs: 0 });
    store.init();
    fenceClaim(sh.db, token);
    const fence = (): void => fenceClaim(sh.db, token);
    dropGoneRoots(store, gone, fence);
    await reindexDirs(store, cfg, dirs, passSignal, fence);
    fenceClaim(sh.db, token); // the deletions are committed; the generation is recorded only by the pass that still owns the store
    recordIndexedGeneration(sh.db, gen);
    return { kind: "done" };
  } catch (e) {
    if (e instanceof ClaimLost || lost.signal.aborted || !ownsClaim(sh.db, token)) return { kind: "foreign", pid: readClaim(claimPath(sh.db))?.pid ?? 0, warm: true }; // a successor took the claim: nothing is recorded
    throw e;
  } finally {
    stopBeat();
    try {
      store?.close();
    } catch {}
    releaseClaim(sh.db, token);
  }
}

/** A failed pass as a job end, or `null` when it is `SQLITE_BUSY` (retried). */
function endOfFailure(e: unknown, signal: AbortSignal): JobEnd | null {
  if (signal.aborted || e instanceof KbIndexAborted) return { kind: "aborted" };
  return isBusy(e) ? null : { kind: "failed", error: asError(e) };
}

/** Incremental reindex; `SQLITE_BUSY` is retried by timer backoff until the freshness budget ends, then deferred. */
async function runReindex(sh: Shared, signal: AbortSignal, gen: number): Promise<JobEnd> {
  const deadline = Date.now() + freshnessBudgetMs();
  let delay = BUSY_BACKOFF_START_MS;
  for (;;) {
    try {
      return await reindexOnce(sh, signal, gen);
    } catch (e) {
      const end = endOfFailure(e, signal);
      if (end) return end;
      if (Date.now() + delay > deadline) return { kind: "deferred" };
      await sleep(delay, signal);
      if (signal.aborted) return { kind: "aborted" };
      delay = Math.min(delay * 2, BUSY_BACKOFF_MAX_MS);
    }
  }
}

/** Bookkeeping when a job ends: the next trigger retries anything but a clean pass; a deferral warns once per interested session. */
function onJobEnd(sh: Shared, job: Job, end: JobEnd): void {
  if (sh.job === job) sh.job = undefined;
  if (end.kind !== "done" && (end.kind !== "foreign" || end.warm)) sh.dirty = true; // a warm pass that got no claim covered nothing: retry
  if (end.kind === "failed") console.warn(`[context-manager] lessons ${job.kind} failed: ${end.error.message}`);
  if (end.kind !== "deferred") return;
  for (const o of job.interested) {
    const ses = sessions.get(o);
    if (!ses || ses.warnedBusy) continue;
    ses.warnedBusy = true;
    console.warn("[context-manager] lessons reindex deferred (index busy)");
  }
}

function startJob(sh: Shared, owner: object): Job {
  const controller = new AbortController();
  const kind = existsSync(sh.db) ? "reindex" : "build";
  const gen = writeGeneration(sh.db); // sampled before the pass walks: a write recorded later is not covered by it
  const job: Job = { kind, controller, gen, interested: new Set([owner]), promise: undefined as never };
  sh.dirty = false; // this pass covers every write so far
  job.promise = (kind === "build" ? runBuild(sh, controller.signal, gen) : runReindex(sh, controller.signal, gen))
    .catch((e): JobEnd => ({ kind: "failed", error: asError(e) }))
    .then((end) => (onJobEnd(sh, job, end), end));
  sh.job = job;
  return job;
}

type Wait = JobEnd["kind"] | "timeout" | "cancelled";
/** Race the job against the budget and the call's signal. Expiry/abort abandon the wait, never the job. */
function waitJob(job: Job, budgetMs: number, signal: AbortSignal | undefined): Promise<{ wait: Wait; end?: JobEnd }> {
  if (budgetMs <= 0) return Promise.resolve({ wait: "timeout" });
  return new Promise((done) => {
    let settled = false;
    const finish = (r: { wait: Wait; end?: JobEnd }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      done(r);
    };
    const timer = setTimeout(() => finish({ wait: "timeout" }), budgetMs);
    timer.unref?.();
    const onAbort = () => finish({ wait: "cancelled" });
    signal?.addEventListener("abort", onAbort, { once: true });
    void job.promise.then((end) => finish({ wait: end.kind, end })); // never rejects
  });
}

type Fresh = { status: "fresh" } | { status: "stale" } | { status: "building" } | { status: "cancelled" } | { status: "failed"; error: Error };

/** The job this call waits on: the running one, else a new one when the db is absent, dirty or (search) not yet walked by this session. */
function pickJob(sh: Shared, ses: Session, owner: object, mode: "always" | "if-empty"): Job | "building" | undefined {
  if (sh.job) return sh.job;
  if (!existsSync(sh.db)) return liveForeignClaim(sh.db) ? "building" : startJob(sh, owner);
  return sh.dirty || (mode === "always" && !ses.synced.has(sh.db)) ? startJob(sh, owner) : undefined;
}

/** A finished wait as a freshness verdict (cold expiry = `building`, warm = `stale`). */
function verdict(wait: Wait, end: JobEnd | undefined, db: string): Fresh {
  const cold = !existsSync(db);
  switch (wait) {
    case "cancelled":
    case "aborted":
      return { status: "cancelled" };
    case "foreign":
      return { status: end?.kind === "foreign" && end.warm ? "stale" : "building" }; // a warm pass without the claim: the holder's pass runs, this read serves the existing index
    case "timeout":
      return { status: cold ? "building" : "stale" };
    case "failed":
      return cold && end?.kind === "failed" ? { status: "failed", error: end.error } : { status: "stale" };
    case "deferred":
      return { status: "stale" };
    default:
      return { status: "fresh" };
  }
}

const FOREIGN_POLL_MS = 50;
/**
 * A warm pass found another process's live claim: wait (a cheap claim stat every `FOREIGN_POLL_MS`) until that claim is gone
 * (released or expired), the freshness budget ends or the signal aborts. The claim is only observed, never taken here.
 * See change: context-manager-kernel (review r9 B6).
 */
async function awaitForeignClaim(db: string, budgetMs: number, signal: AbortSignal): Promise<"released" | "timeout" | "cancelled"> {
  const until = Date.now() + budgetMs;
  do {
    if (signal.aborted) return "cancelled";
    const left = until - Date.now();
    if (left <= 0) return "timeout";
    await sleep(Math.min(FOREIGN_POLL_MS, left), signal);
  } while (liveForeignClaim(db));
  return signal.aborted ? "cancelled" : "released";
}

/** A root appeared or vanished since the last pass (a stat of the root directories, no walk): the read reconciles first (drops the gone roots, refreshes the survivors' graph). */
function noteRootChange(sh: Shared, target: LessonsTarget): void {
  if (sh.rootsSig !== undefined && sh.rootsSig !== rootsSig(target)) sh.dirty = true;
}

/** After a finished pass: `fresh` unless a write is still pending (also one another process recorded meanwhile); a pass still dirty at budget expiry is `stale`; `undefined` = run another pass. */
function passVerdict(sh: Shared, t0: number, budget: number): Fresh | undefined {
  noteWriteGeneration(sh);
  if (!sh.dirty || sh.purging > 0) return { status: "fresh" };
  return Date.now() - t0 >= budget ? { status: "stale" } : undefined;
}

/**
 * Bring `lessons.db` up to date for this call, bounded by the freshness budget and the signal.
 * `always` (search): the session's first pass, a dirty db, or a join of the running job.
 * `if-empty` (get): a dirty db or a running job is joined; a warm db is not walked otherwise.
 */
async function ensureFresh(sh: Shared, call: ScopeCall, mode: "always" | "if-empty", ses: Session, target: LessonsTarget): Promise<Fresh> {
  const { owner } = call;
  noteRootChange(sh, target);
  noteWriteGeneration(sh);
  const signal = call.signal ? AbortSignal.any([call.signal, ses.stop.signal]) : ses.stop.signal; // the session's own stop, apart from the shared job's controller
  ses.dbs.add(sh.db);
  if (signal.aborted || sh.purging > 0) return { status: "cancelled" };
  if (sh.pending) {
    clearTimeout(sh.pending.timer); // a debounced reindex is pending: read-after-write runs it now
    sh.pending = undefined;
  }
  const budget = freshnessBudgetMs();
  const t0 = Date.now();
  for (;;) {
    const job = pickJob(sh, ses, owner, mode);
    if (job === "building") return { status: "building" };
    if (!job) return { status: "fresh" };
    job.interested.add(owner);
    const { wait, end } = await waitJob(job, Math.max(0, budget - (Date.now() - t0)), signal);
    if (wait === "foreign" && end?.kind === "foreign" && end.warm) {
      // another process runs a warm pass (the job marked the db dirty): await its release within the budget, then run our own pass (the recheck)
      const waited = await awaitForeignClaim(sh.db, Math.max(0, budget - (Date.now() - t0)), signal);
      if (waited === "released") continue;
      return waited === "cancelled" ? { status: "cancelled" } : { status: "stale" };
    }
    if (wait !== "done") return verdict(wait, end, sh.db);
    ses.synced.add(sh.db);
    const done = passVerdict(sh, t0, budget);
    if (done) return done; // else a write landed during the pass: run it again
  }
}

// --- retrieval (worker only) ---

const outcomeLine = (out: Exclude<QueryOutcome<unknown>, { kind: "ok" }>): { outcome: "cancelled" | "timeout" | "failed"; status: string } =>
  out.kind === "cancelled"
    ? { outcome: "cancelled", status: CANCELLED_LINE }
    : out.kind === "timeout"
      ? { outcome: "timeout", status: `kb: query timed out after ${out.seconds}s — index may be oversized; try a narrower query` }
      : out.reason !== undefined
        ? { outcome: "failed", status: `kb: retrieval unavailable (query worker ${out.reason})` }
        : { outcome: "failed", status: "kb: retrieval failed (query worker crashed)" };

export const providerError = (scope: string, e: unknown): string => `kb: retrieval failed (${scope} provider error: ${asError(e).message})`;

/** The worker request of a call; a call of a session that has shut down (`ses`) posts nothing. */
const retrieve = <T>(req: QueryRequest, call: ScopeCall, label: string, ses?: Session): Promise<QueryOutcome<T>> =>
  ses?.stop.signal.aborted ? Promise.resolve({ kind: "cancelled" }) : queryWorkerHost().run<T>(req, { signal: call.signal, label, workerOnly: true, owner: call.owner, timeoutMs: queryTimeoutMs() });

/** The freshness failure of a call as the scope result (`ok`/`stale` are handled by the caller). */
function notFresh(f: Exclude<Fresh, { status: "fresh" | "stale" }>): { outcome: "cancelled" | "building" | "failed"; status: string } {
  if (f.status === "cancelled") return { outcome: "cancelled", status: CANCELLED_LINE };
  if (f.status === "building") return { outcome: "building", status: BUILDING_LINE };
  return { outcome: "failed", status: providerError("lessons", f.error) };
}

/** `lessons` search: freshness wait, then the BM25 query in the shared worker; never throws. */
export async function lessonsSearch(args: ScopeSearchArgs, call: ScopeCall): Promise<ScopeSearchResult> {
  try {
    const ses = sessionOf(call.owner); // captured before any await: its shutdown stops this call
    const target = await lessonsTarget(call.cwd);
    if (!target.dirs.length) return { outcome: "empty", hits: [] };
    const fresh = await ensureFresh(sharedFor(target.root), call, "always", ses, target);
    if (fresh.status !== "fresh" && fresh.status !== "stale") return { ...notFresh(fresh), hits: [] };
    const cfg = loadConfig(target.root);
    const req: SearchRequest = {
      op: "search",
      dbPath: target.db,
      query: args.query,
      opts: {
        limit: args.limit ?? 10,
        docType: args.docType as SearchRequest["opts"]["docType"],
        ...searchOptsFromConfig(cfg, { sources: [], overrides: { expandGraph: false, rerank: false } }),
      },
    };
    const out = await retrieve<KbHit[]>(req, call, "context_search", ses);
    if (out.kind !== "ok") return { ...outcomeLine(out), hits: [] };
    if (call.signal?.aborted) return { outcome: "cancelled", hits: [], status: CANCELLED_LINE };
    try {
      await enrichHits(out.value, { cwd: target.root, signal: call.signal });
    } catch (e) {
      console.warn(`[context-manager] verdict enrichment failed: ${asError(e).message}`);
    }
    if (call.signal?.aborted) return { outcome: "cancelled", hits: [], status: CANCELLED_LINE };
    return fresh.status === "stale" ? { outcome: "stale", hits: out.value, status: STALE_LINE } : { outcome: "ok", hits: out.value };
  } catch (e) {
    return { outcome: "failed", hits: [], status: providerError("lessons", e) };
  }
}

/** A scope's state for `/context status`: its chunk count, `empty` (not configured / no index yet), `disabled` (git only) or `unavailable`. */
export type ScopeCount = GitCountsResult | { state: "empty" | "unavailable" };

/** `lessons` chunk count from the shared worker (`fetch` op, counts variant); never builds, never throws. */
export async function lessonsCount(call: ScopeCall): Promise<ScopeCount> {
  try {
    const ses = sessionOf(call.owner); // a session-owned lessons read: its shutdown cancels it and closes the db it opened
    const target = await lessonsTarget(call.cwd);
    if (!target.dirs.length) return { state: "empty" };
    if (!existsSync(target.db)) return { state: "chunks", chunks: 0 }; // configured, first search not run yet
    ses.dbs.add(target.db);
    const out = await retrieve<{ chunks: number }>({ op: "fetch", dbPath: target.db, counts: true }, call, "context_status", ses);
    return out.kind === "ok" ? { state: "chunks", chunks: out.value.chunks } : { state: "unavailable" };
  } catch {
    return { state: "unavailable" };
  }
}

/** `docs` chunk count through kb-extension's `docsCounts` provider (no freshness wait); no provider or a failed read → `unavailable`. */
export async function docsCount(call: ScopeCall): Promise<ScopeCount> {
  const fn = getRegistry()?.slots.get(call.owner)?.providers["kb-extension"]?.docsCounts;
  if (typeof fn !== "function") return { state: "unavailable" };
  try {
    const r = (await fn({ cwd: call.cwd, signal: call.signal, owner: call.owner })) as { outcome: string; chunks: number };
    if (r.outcome === "empty") return { state: "empty" };
    return r.outcome === "ok" ? { state: "chunks", chunks: r.chunks } : { state: "unavailable" };
  } catch {
    return { state: "unavailable" };
  }
}

/** `git` scope state through kb-extension's read-only `gitCounts` provider (never a refresh); no provider, a failure or a malformed answer → `unavailable`. */
export async function gitCount(call: ScopeCall): Promise<ScopeCount> {
  const fn = getRegistry()?.slots.get(call.owner)?.providers["kb-extension"]?.gitCounts;
  if (typeof fn !== "function") return { state: "unavailable" };
  try {
    const r = (await fn({ cwd: call.cwd, signal: call.signal, owner: call.owner })) as { state?: unknown; chunks?: unknown } | undefined;
    if (r?.state === "chunks") return typeof r.chunks === "number" && Number.isFinite(r.chunks) ? { state: "chunks", chunks: r.chunks } : { state: "unavailable" };
    return r?.state === "disabled" || r?.state === "empty" ? { state: r.state } : { state: "unavailable" };
  } catch {
    return { state: "unavailable" };
  }
}

/** `lessons` fetch (`kb_get`'s resolver and markers over the lessons roots), through the shared worker; never throws. */
export async function lessonsGet(args: { ref: string; section?: string }, call: ScopeCall): Promise<ScopeGetResult> {
  try {
    const ses = sessionOf(call.owner); // captured before any await: its shutdown stops this call
    const target = await lessonsTarget(call.cwd);
    if (!target.dirs.length) return { outcome: "empty" };
    const fresh = await ensureFresh(sharedFor(target.root), call, "if-empty", ses, target);
    if (fresh.status !== "fresh" && fresh.status !== "stale") return notFresh(fresh);
    const req: FetchRequest = {
      op: "fetch",
      dbPath: target.db,
      arg: args.ref,
      section: args.section,
      hint: "pass `section`",
      fsSources: target.dirs.map((d) => ({ id: d.id, dir: d.dir })),
      cwd: target.root,
    };
    const out = await retrieve<RenderedFetch>(req, call, "context_get", ses);
    if (out.kind !== "ok") return outcomeLine(out);
    if (call.signal?.aborted) return { outcome: "cancelled", status: CANCELLED_LINE };
    return fresh.status === "stale" ? { outcome: "stale", rendered: out.value, status: STALE_LINE } : { outcome: "ok", rendered: out.value };
  } catch (e) {
    return { outcome: "failed", status: providerError("lessons", e) };
  }
}

/** `lessons` graph read (`kb_neighbors`' nodes over the lessons graph), through the shared worker's `fetch` op; never throws. */
export async function lessonsNeighbors(args: { ref: string; section?: string; depth?: number }, call: ScopeCall): Promise<{ outcome: ScopeOutcome; nodes: unknown[]; status?: string; rendered?: RenderedFetch }> {
  try {
    const ses = sessionOf(call.owner); // captured before any await: its shutdown stops this call
    const target = await lessonsTarget(call.cwd);
    if (!target.dirs.length) return { outcome: "empty", nodes: [] };
    const fresh = await ensureFresh(sharedFor(target.root), call, "if-empty", ses, target);
    if (fresh.status !== "fresh" && fresh.status !== "stale") return { ...notFresh(fresh), nodes: [] };
    // the worker resolves `ref` (+ `section`) like a normal fetch before it reads the graph (candidates / markers come back as `unresolved`)
    const neighbors = { ref: args.ref, section: args.section, depth: args.depth ?? 2, fsSources: target.dirs.map((d) => ({ id: d.id, dir: d.dir })), cwd: target.root };
    const out = await retrieve<NeighborsRead>({ op: "fetch", dbPath: target.db, neighbors }, call, "context_get", ses);
    if (out.kind !== "ok") return { ...outcomeLine(out), nodes: [] };
    if (call.signal?.aborted) return { outcome: "cancelled", nodes: [], status: CANCELLED_LINE };
    const { nodes, unresolved: rendered } = out.value;
    return fresh.status === "stale" ? { outcome: "stale", nodes, rendered, status: STALE_LINE } : { outcome: "ok", nodes, rendered };
  } catch (e) {
    return { outcome: "failed", nodes: [], status: providerError("lessons", e) };
  }
}

/** Provider record of kb-extension in the call's slot (K4), if bound. */
function docsProvider(owner: object): ((args: ScopeSearchArgs, c: { cwd: string; signal?: AbortSignal; owner?: object; excludeDirs?: readonly string[] }) => Promise<ScopeSearchResult>) | undefined {
  const fn = getRegistry()?.slots.get(owner)?.providers["kb-extension"]?.docsSearch;
  return typeof fn === "function" ? (fn as never) : undefined;
}

/**
 * One scope's search (every scope but `git`, which group 9 wires through its provider):
 * `docs` through kb-extension's `docsSearch` with the existing lessons roots excluded in the query (a lesson
 * appears only in `lessons`); `lessons` here; `sessions`/`web` are never configured (`empty`).
 */
export async function searchScope(scope: Exclude<ScopeName, "git">, args: ScopeSearchArgs, call: ScopeCall): Promise<ScopeSearchResult> {
  if (scope === "lessons") return lessonsSearch(args, call);
  if (scope !== "docs") return { outcome: "empty", hits: [] };
  const docs = docsProvider(call.owner);
  if (!docs) return { outcome: "unavailable", hits: [], status: "(docs unavailable)" };
  try {
    const { dirs } = await lessonsTarget(call.cwd);
    const r = await docs(args, { cwd: call.cwd, signal: call.signal, owner: call.owner, excludeDirs: dirs.map((d) => d.dir) });
    return { outcome: r.outcome, hits: r.hits, ...(r.status !== undefined ? { status: r.status } : {}) };
  } catch (e) {
    return { outcome: "failed", hits: [], status: providerError("docs", e) };
  }
}

// --- chassis consumers (wired by extension.ts as the kernel's own handlers) ---

const isUnder = (path: string, dir: string): boolean => {
  const rel = relative(dir, path);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
};

/** `tool_result`: a markdown `write`/`edit` under a lessons root schedules a debounced reindex (a search runs it at once). */
export async function lessonsOnToolResult(event: Record<string, unknown>, ctx: KernelCtx): Promise<undefined> {
  try {
    if ((event.toolName !== "write" && event.toolName !== "edit") || event.isError === true) return undefined;
    const path = (event.input as { path?: unknown } | undefined)?.path;
    if (typeof path !== "string" || !MARKDOWN_RE.test(path)) return undefined;
    const target = await lessonsTarget(ctx.cwd);
    const abs = realOrSelf(resolve(ctx.cwd, path));
    if (!target.dirs.some((d) => isUnder(abs, d.dir))) return undefined;
    const sh = sharedFor(target.root);
    // EVERY markdown write under a lessons root is recorded durably, BEFORE the db is looked at again (the write generation:
    // a warm read of any session in any process compares it with the indexed one, so a writer that exits before its debounce
    // still reaches them; a cold build in ANOTHER process sees it the same way). The local debounce below is only an optimisation.
    // The file is never truncated (a compaction could race a foreign writer mid-append and the generation is its byte size):
    // it grows by a few bytes per lesson write and `purgeLessons` removes it with the store directory.
    recordWrite(target.db);
    // No db yet: the first search builds it (a running job in this process is marked dirty below; the debounced start never builds cold).
    if (!existsSync(target.db) && !sh.job) return undefined;
    sessionOf(ctx.sessionManager).dbs.add(sh.db);
    sh.dirty = true;
    const owners = sh.pending?.owners ?? new Set<object>();
    owners.add(ctx.sessionManager);
    if (sh.pending) clearTimeout(sh.pending.timer);
    const timer = setTimeout(() => {
      sh.pending = undefined;
      const [first] = owners;
      if (!sh.job && sh.dirty && first && sh.purging === 0 && existsSync(sh.db)) startJob(sh, first); // never a cold build from a write: the first search builds
    }, REINDEX_DEBOUNCE_MS);
    timer.unref?.();
    sh.pending = { timer, owners };
  } catch (e) {
    console.warn(`[context-manager] lessons write hook failed: ${asError(e).message}`);
  }
  return undefined;
}

/** `session_shutdown`: release this session's work, drop its interest, close the db (≤ 2,000 ms). Never `shutdown()`, never a delete. */
export async function lessonsOnShutdown(_event: Record<string, unknown>, ctx: KernelCtx): Promise<undefined> {
  const owner = ctx.sessionManager;
  const ses = sessions.get(owner);
  if (!ses) return undefined;
  sessions.delete(owner);
  ses.stop.abort(); // this session's waits end now; a shared job runs on for the sessions still interested
  const host = queryWorkerHost();
  host.release(owner);
  const stopped: Promise<unknown>[] = [];
  for (const db of ses.dbs) {
    const sh = shareds.get(db);
    if (!sh) continue;
    if (sh.pending) {
      sh.pending.owners.delete(owner);
      if (sh.pending.owners.size === 0) {
        clearTimeout(sh.pending.timer);
        sh.pending = undefined;
      }
    }
    const job = sh.job;
    if (job?.interested.delete(owner) && job.interested.size === 0) {
      job.controller.abort();
      stopped.push(job.promise);
    }
  }
  const closing = (async () => {
    await Promise.allSettled(stopped); // the write handle is closed once the aborted pass has unwound
    await Promise.all([...ses.dbs].map((db) => host.closeDb(db)));
  })().then(
    () => false,
    () => false,
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = await Promise.race([closing, new Promise<boolean>((r) => (timer = setTimeout(() => r(true), SHUTDOWN_CLOSE_CAP_MS)))]);
  clearTimeout(timer);
  if (expired) console.warn("[context-manager] lessons.db close not acknowledged");
  return undefined;
}

export interface PurgeResult {
  purged: boolean;
  /** The removed directory (when `purged`). */
  path?: string;
  text: string;
}

/**
 * The only delete path. Local purges of one db run one at a time. Each takes the build claim (exclusive create or a
 * locked stale takeover, heartbeat) before it touches anything and holds it through the delete, so a build in
 * another process cannot start meanwhile and a live foreign claim refuses the purge. Then: abort this process's
 * build/reindex, `await closeDb(db, { hold: true })` (no time cap), `removeStore` (rename of `<root>/.pi/dashboard/context_manager/`
 * to a token-named tombstone, then its deletion), `unhold`.
 */
export function purgeLessons(root: string): Promise<PurgeResult> {
  const sh = sharedFor(realOrSelf(root));
  sh.purging++; // from the call on: searches are `cancelled` and nothing reopens the db
  const run = sh.purgeTail.then(() => purgeOnce(sh));
  sh.purgeTail = run.then(
    () => undefined,
    () => undefined,
  );
  return run.finally(() => {
    sh.purging--;
  });
}

/**
 * Put a store that was moved aside back at `dir` without overwriting or losing anything: a rename when `dir` is free;
 * when a builder created a new store there meanwhile, every entry is linked back (hard links keep each inode, so open
 * handles stay valid) and its tombstone name dropped. The newer generation's entry wins a name both have: the displaced
 * one STAYS in the tombstone (`<dir>.purge-<token>`, a token-named, recoverable name; logged once). The tombstone is
 * removed only when nothing is left in it.
 */
function restoreStore(tomb: string, dir: string): void {
  try {
    renameSync(tomb, dir);
    return;
  } catch {}
  let left = false;
  try {
    mkdirSync(dir, { recursive: true });
    for (const e of readdirSync(tomb)) {
      try {
        linkSync(join(tomb, e), join(dir, e));
        unlinkSync(join(tomb, e));
      } catch {
        left = true; // the name is taken (or the entry cannot be linked): it stays in the tombstone
      }
    }
  } catch {
    left = true;
  }
  if (left) warnKept(tomb);
  else rmSync(tomb, { recursive: true, force: true });
}

/**
 * Delete the store without ever deleting a successor's. The ownership is examined first, through one open handle on the
 * claim file (its token and generation, then its inode) and the store directory's identity (inode, device); a claim that
 * is not ours stops here and nothing is moved. Only then is the directory renamed (atomic) to `<dir>.purge-<token>` — a
 * name only this claim holder uses — and what moved is verified against the look: the directory must be the examined
 * one and the claim found in the tombstone that very inode. Anything else is a successor's store (the claim was
 * replaced between the look and the rename, this holder having been frozen): it goes back (`restoreStore`: by rename,
 * else entry by entry by `link`, never overwriting a store a builder created meanwhile; an entry whose name was taken
 * stays in the token-named tombstone, logged once) and nothing is deleted. Only the tombstone is deleted.
 * Residual window (a derived cache: the worst case is a rebuild): POSIX has no rename-if-owner, so between a frozen
 * holder's look and its rename a successor's store is absent from `dir` until it is restored; a writer in that
 * instant finds no store (a lesson write records its marker again on the next write, a build creates the directory
 * afresh and the restored entries then yield to its names — kept, not lost, in the tombstone). Throws `ClaimLost` when
 * the store is not this holder's.
 */
function removeStore(db: string, token: string): void {
  const dir = dirname(db);
  const tomb = `${dir}.purge-${token}`;
  const claimName = basename(claimPath(db));
  let fd: number;
  try {
    fd = openSync(claimPath(db), "r");
  } catch {
    throw new ClaimLost(); // no claim: nothing of ours to delete
  }
  try {
    if (!ownsClaimText(readFileSync(fd, "utf8"), token)) throw new ClaimLost();
    const seen = fstatSync(fd);
    let seenDir: Stats;
    try {
      seenDir = lstatSync(dir);
      renameSync(dir, tomb);
    } catch (e) {
      if ((e as NodeJS.ErrnoException)?.code === "ENOENT") throw new ClaimLost(); // the store is gone: nothing of ours to delete
      throw e;
    }
    let ours = false;
    try {
      ours = sameEntry(lstatSync(tomb), seenDir, false) && sameEntry(statSync(join(tomb, claimName)), seen, false);
    } catch {}
    if (!ours) {
      restoreStore(tomb, dir);
      throw new ClaimLost();
    }
  } finally {
    closeSync(fd);
  }
  rmSync(tomb, { recursive: true, force: true });
}

async function purgeOnce(sh: Shared): Promise<PurgeResult> {
  const { db } = sh;
  const host = queryWorkerHost();
  const dir = dirname(db);
  const foreign = liveForeignClaim(db); // refuse before touching this process's own work
  if (foreign) return { purged: false, text: `(lessons purge refused: build in progress in pid ${foreign.pid})` };
  if (sh.pending) {
    clearTimeout(sh.pending.timer);
    sh.pending = undefined;
  }
  if (sh.job) {
    sh.job.controller.abort();
    await sh.job.promise; // its waiters get `cancelled`; the write handle and its claim are released when it unwinds
  }
  const claim = acquireClaim(db);
  if (!claim.mine) return { purged: false, text: `(lessons purge refused: build in progress in pid ${claim.pid})` };
  const { token } = claim;
  const stopBeat = startClaimBeat(db, token);
  try {
    await host.closeDb(db, { hold: true });
    removeStore(db, token);
    sh.dirty = false;
    return { purged: true, path: dir, text: `removed ${dir}` };
  } catch (e) {
    if (e instanceof ClaimLost) return { purged: false, text: "(lessons purge aborted: the build claim was taken over)" };
    throw e;
  } finally {
    stopBeat();
    releaseClaim(db, token); // a claim still ours (the delete failed); after a delete it left with the tombstone, and another's is never touched
    host.unhold(db);
  }
}
