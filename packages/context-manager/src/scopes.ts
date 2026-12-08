// Scopes (K6): the scope registry and the `lessons` store.
//   - `lessons` = `<root>/.pi/dashboard/context_manager/lessons.db`, `<root>` the git toplevel of the
//     session cwd (cwd fallback). Roots: `lessons:project` = `<root>/.pi/lessons/`, `lessons:global`
//     = `~/.pi/agent/lessons/`. A scope is *configured* when a root directory exists.
//   - Passes (K6.1): a pass is one first build or one incremental walk of `lessons.db`. Passes are coalesced in-process
//     by canonical path on a `Symbol.for` map (one `pass` job per db, its retry deadline fixed at creation) and serialised
//     across processes by the pass lock of `lessons-lock.ts`, an OS-held lock (no owner record, PID test, heartbeat or takeover).
//     Each attempt takes the lock, samples `seq` under it, reads the roots and chooses cold (`runIndexAtomic`, after removing
//     every `<lessons.db>.tmp-*`) or warm (`dropGoneRoots` + `indexSource` on a write handle with `busy_timeout` 0); the lock is
//     released before any backoff. A busy lock or a busy `lessons.db` is retried by timer backoff (25 → 400 ms) until the
//     job's deadline, then the job ends `deferred` (one warning per session). Nothing ever deletes or replaces a store file.
//   - Freshness is in memory, per process and db: `seq` rises on every observed lesson write, once per session at its
//     first search and on a root-set change; a pass stores the `seq` it sampled under the lock as `covered` after its walk
//     (not when aborted, deferred or failed). A call is fresh when the db exists and `covered` reaches the `seq` it read at entry.
//   - Searches await a pending pass within `KB_FRESHNESS_BUDGET_MS` and the call's signal: cold expiry = `building`,
//     warm expiry = `stale`. Expiry/abort abandon the wait, never the job.
//   - Retrieval (K6.2): `queryWorkerHost().run` with `workerOnly`, `owner`, `signal` and
//     `KB_QUERY_TIMEOUT_MS`; nothing searches on the session thread.
//   - Shutdown (per session): `release(owner)`, drop interest in the running pass (aborted when no session is interested,
//     not awaited), `closeDb` at once for at most 2,000 ms (a rejected close or the expiry logs once); never `shutdown()`, never a delete.
//   - Identity: the db path is canonical (`canonicalPath`: symlinks resolved, also before the db exists); jobs, freshness and the worker
//     all key by it. A call that finds no root still records the root set it saw (`noteNoRoots`), so a recreation is a root-set change.
// See change: context-manager-kernel (tasks 8.1–8.5, 13.8).
import { execFile } from "node:child_process"; // ban:child_process-ok (context-manager is self-contained like kb; one argv-only `git rev-parse --show-toplevel`, no pi-dashboard-shared dep)
import { existsSync, readdirSync, realpathSync, statSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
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
import { isBusyError, type PassLock, passHooks, sleep, tryPassLock } from "./lessons-lock.js";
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
const SHUTDOWN_CLOSE_CAP_MS = 2000;
const REINDEX_DEBOUNCE_MS = 500;
const BUSY_BACKOFF_START_MS = 25;
const BUSY_BACKOFF_MAX_MS = 400;
const MARKDOWN_RE = /\.(md|mdx|markdown)$/i;

export const lessonsDb = (root: string): string => join(root, ...LESSONS_DB_PARTS);

const realOrSelf = (p: string): string => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};

/**
 * Canonical form of a path that may not exist yet: the realpath of its nearest existing ancestor plus the remaining segments.
 * A store directory behind a symlink (below the checkout root) so has one identity before and after the database exists.
 */
function canonicalPath(p: string): string {
  const rest: string[] = [];
  for (let cur = p; ; ) {
    try {
      return join(realpathSync(cur), ...[...rest].reverse());
    } catch (e) {
      const parent = dirname(cur);
      if (errno(e) !== "ENOENT" || parent === cur) return p;
      rest.push(basename(cur));
      cur = parent;
    }
  }
}

/** In-flight probes only (concurrent callers of one cwd share one `git` run); an entry is dropped the moment its probe settles. */
const probes = new Map<string, Promise<string>>();
/** `<root>`: the git toplevel of `cwd` (`git rev-parse --show-toplevel`), else `cwd`; canonical (realpath). NEVER cached past the probe:
 *  a fallback or a root can change (`git init`, a removed repository), so each call re-resolves. See change: context-manager-kernel (review r5 B2). */
function resolveRoot(cwd: string): Promise<string> {
  let p = probes.get(cwd);
  if (!p) {
    p = new Promise<string>((done) => {
      const fallback = realOrSelf(cwd);
      if (!existsSync(cwd)) return done(fallback);
      execFile("git", ["rev-parse", "--show-toplevel"], { cwd, timeout: 5000 }, (err, stdout) => {
        const top = err ? "" : String(stdout).replace(/\n$/, ""); // only git's LF (binary pipe on every OS): a toplevel may end in whitespace or CR (review r6 B1, r7 B1)
        done(top ? realOrSelf(top) : fallback);
      });
    });
    probes.set(cwd, p);
    const settle = (): void => {
      if (probes.get(cwd) === p) probes.delete(cwd);
    };
    p.then(settle, settle);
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
  /** The lesson source set this checkout reads: its canonical `.pi` dir + `lessons` (the global root is one path for every checkout). Fixed per checkout. */
  source: string;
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
/** Which roots are configured (id and canonical directory) / confirmed removed: a cheap stat of the root directories, no walk. */
const rootsSig = (t: LessonsTarget): string => `${t.dirs.map((d) => `${d.id}=${d.dir}`).join(",")}|${t.gone.join(",")}`;
/** The lessons target of a cwd; `dirs` is empty when the scope is not configured. */
async function lessonsTarget(cwd: string): Promise<LessonsTarget> {
  return lessonsTargetOf(await resolveRoot(cwd));
}
/** The lessons target of an already resolved `<root>`: filesystem only (no `git` probe), so it is safe under the pass lock. */
function lessonsTargetOf(root: string): LessonsTarget {
  const states = lessonsRootDirs(root).map((d) => ({ d, state: rootState(d.dir) }));
  const dirs = states.filter((x) => x.state === "dir").map(({ d }) => ({ ...d, dir: realOrSelf(d.dir) }));
  return { root, db: canonicalPath(lessonsDb(root)), source: join(canonicalPath(join(root, ".pi")), "lessons"), dirs, gone: states.filter((x) => x.state === "gone").map(({ d }) => d.id) };
}

// --- shared state: the pass job per canonical db path (process-global, `Symbol.for`) ---

type JobEnd = { kind: "done"; covered: boolean } | { kind: "deferred" } | { kind: "aborted" } | { kind: "failed"; error: Error };
interface Job {
  promise: Promise<JobEnd>;
  controller: AbortController;
  /** Fixed at creation (one freshness budget): the busy retry ends the job `deferred` when its next backoff would pass it. */
  deadline: number;
  /** Sessions that started or joined the job; it is aborted when the last one leaves. */
  interested: Set<object>;
}
interface Shared {
  db: string;
  root: string;
  /** The source set (`LessonsTarget.source`) of `root`: the one set this database's passes and coverage belong to. */
  source: string;
  job?: Job;
  /** Write counter of this process for this db (K6.1): rises on a lesson write, a session's first search and a root-set change. */
  seq: number;
  /** The `seq` sampled by the last completed pass of this process, under the pass lock. */
  covered: number;
  /** The configured/removed lessons roots (`rootsSig`) the last pass read; a call that sees another set raises `seq`. */
  rootsSig?: string;
  pending?: { timer: ReturnType<typeof setTimeout>; owners: Set<object> };
}
interface Session {
  /** Databases this session touched (what its shutdown releases). */
  dbs: Set<string>;
  /** Databases whose first search of this session was counted into `seq`. */
  synced: Set<string>;
  warnedBusy: boolean;
  warnedFailed: boolean;
  /** Aborted by this session's shutdown: its waits and requests stop, whatever other sessions keep a shared job alive. */
  stop: AbortController;
}

const BUILDS_KEY = Symbol.for("pi-dashboard.context-manager.lessons-builds.v1");
const shareds = ((globalThis as Record<symbol, Map<string, Shared> | undefined>)[BUILDS_KEY] ??= new Map<string, Shared>());
const sessions = new WeakMap<object, Session>();

/**
 * The shared state of the target's canonical database path: every alias of one store (a symlink below the root) resolves to one entry,
 * which belongs to the source set that created it. Another source set sharing the file is a `conflict` (the entry's root): its pass would
 * walk the wrong roots and its coverage would describe another set's rows.
 */
function sharedFor(target: LessonsTarget): Shared | { conflict: string } {
  const existing = existingShared(target);
  if (existing) return existing;
  const { db, root, source } = target;
  const sh: Shared = { db, root, source, seq: 0, covered: 0 };
  shareds.set(db, sh);
  return sh;
}
/** The entry of the target's store when one exists (never creates one: read-only paths such as `/context status` must not reserve a store). */
function existingShared(target: LessonsTarget): Shared | { conflict: string } | undefined {
  const sh = shareds.get(target.db);
  if (!sh) return undefined;
  return sh.source === target.source ? sh : { conflict: sh.root };
}
/** The conflict as the spec's closed `lessons provider error: <message>` line (a distinct status would be outside the closed set). */
const sharedConflictLine = (otherRoot: string): string => providerError("lessons", `lessons store shared by another root: ${otherRoot}`);
/**
 * A pass found its store no longer belongs to the source set it was admitted for: the attempt fails like any failed pass (`failed` without a
 * `lessons.db`, else `stale`). The job end carries a plain `code` tag, not a class: a re-imported module may join an older module's job.
 */
const storeMismatch = (root: string): Error => Object.assign(new Error(`lessons store no longer matches its source set (${root})`), { code: "STORE_MISMATCH" });
/**
 * A call that finds no lessons root returns `empty` without a pass, but still records the root set it saw: a root recreated before the
 * next call is then a root-set change (`ensureFresh` raises `seq`), never the signature the last pass read.
 */
function noteNoRoots(target: LessonsTarget, create = true): void {
  const sh = create ? sharedFor(target) : existingShared(target);
  if (!sh) return;
  if (!("conflict" in sh)) sh.rootsSig = rootsSig(target);
}
function sessionOf(owner: object): Session {
  let s = sessions.get(owner);
  if (!s) {
    s = { dbs: new Set(), synced: new Set(), warnedBusy: false, warnedFailed: false, stop: new AbortController() };
    sessions.set(owner, s);
  }
  return s;
}

const asError = (e: unknown): Error => (e instanceof Error ? e : new Error(String(e)));

const warnInstallFailure = (line: string): void => {
  if (line.includes("install-failed")) console.warn(line);
};

const errno = (e: unknown): string | undefined => (e as NodeJS.ErrnoException)?.code;

/**
 * Remove every `<lessons.db>.tmp-*` (with its `-wal`/`-shm`) of the store directory. Called only under the pass lock with no
 * `lessons.db`: no other pass runs, so each is an orphan whatever PID its name carries. An error other than `ENOENT` fails the attempt.
 */
function removeOrphanTemps(db: string): void {
  const dir = dirname(db);
  const prefix = `${basename(db)}.tmp-`;
  let entries: string[] = [];
  try {
    entries = readdirSync(dir);
  } catch (e) {
    if (errno(e) !== "ENOENT") throw e;
  }
  for (const e of entries) {
    if (!e.startsWith(prefix)) continue;
    try {
      unlinkSync(join(dir, e));
    } catch (err) {
      if (errno(err) !== "ENOENT") throw err;
    }
  }
}

/** A confirmed-removed root keeps no searchable rows (`dropRoot` needs a complete (root,path)→chunk map). */
function dropGoneRoots(store: SqliteFtsStore, gone: readonly string[]): void {
  const indexed = store.listRoots();
  const drop = gone.filter((id) => indexed.includes(id));
  if (drop.length) store.reconcileChunkMap();
  for (const id of drop) store.dropRoot(id);
}

/** Walk every lessons root into `store`; a root failing does not stop the other (reported after the loop and the pass stamp). */
async function reindexDirs(store: SqliteFtsStore, cfg: ReturnType<typeof loadConfig>, dirs: LessonsTarget["dirs"], signal: AbortSignal): Promise<void> {
  let failure: unknown;
  for (const d of dirs) {
    try {
      const force = sourceGateIsStale(store, cfg, d.id);
      const st = await indexSource(store, { root: d.id, dir: d.dir }, indexOptionsFromConfig(cfg, { force, respectGitignore: false, signal, onFirstBatch: force ? beginForcedSource(store, d.id) : undefined }));
      if (!st.missing) stampSource(store, cfg, d.id);
    } catch (e) {
      if (signal.aborted || e instanceof KbIndexAborted || isBusyError(e)) throw e;
      failure ??= e;
    }
  }
  stampPass(store, cfg);
  if (failure !== undefined) throw failure;
}

/** Cold pass (no `lessons.db`): remove every temp, then publish one temp database atomically. */
async function walkCold(db: string, cfg: ReturnType<typeof loadConfig>, dirs: LessonsTarget["dirs"], signal: AbortSignal): Promise<void> {
  removeOrphanTemps(db);
  await runIndexAtomic({
    dbPath: db,
    sources: dirs.map((d) => ({ id: d.id, dir: d.dir })),
    indexOpts: indexOptionsFromConfig(cfg, { respectGitignore: false, signal }),
    gate: cfg,
    log: warnInstallFailure,
  });
}

/** Warm pass: drop the gone roots and reindex the others on a write handle this pass opens and closes. */
async function walkWarm(db: string, cfg: ReturnType<typeof loadConfig>, dirs: LessonsTarget["dirs"], gone: readonly string[], signal: AbortSignal): Promise<void> {
  const store = new SqliteFtsStore(db, { busyTimeoutMs: 0 });
  let failed = false;
  try {
    store.init();
    dropGoneRoots(store, gone);
    await reindexDirs(store, cfg, dirs, signal);
  } catch (e) {
    failed = true;
    throw e;
  } finally {
    try {
      store.close();
    } catch (e) {
      if (!failed) throw e; // an unconfirmed close fails the attempt: no coverage commit (the walk's own error wins when there is one)
    }
  }
}

/**
 * One attempt, run while this job holds the pass lock. Under the lock: sample `seq`, read the roots, choose the branch.
 * Cold (no `lessons.db`): remove every temp, then `runIndexAtomic` (unseeded: a temp database published once, the destination is
 * absent). Warm: `dropGoneRoots` and `reindexDirs` on a write handle this pass opens and closes. Then the coverage commit
 * (`covered = sample`), still under the lock, after the handle closed and only when the job was not aborted. No root = no coverage.
 */
async function runAttempt(sh: Shared, signal: AbortSignal): Promise<JobEnd> {
  const sample = sh.seq;
  const onLocked = passHooks()?.onLocked;
  if (onLocked) await onLocked();
  if (signal.aborted) return { kind: "aborted" };
  const target = lessonsTargetOf(sh.root); // the owner's resolved root: no `git` probe under the lock
  // Under the lock, before any row or coverage changes: the owner's roots must still resolve to the store and source set admitted
  // for (a symlink retargeted since admission would walk another set's lessons into this store and cover them).
  if (target.db !== sh.db || target.source !== sh.source) throw storeMismatch(sh.root);
  sh.rootsSig = rootsSig(target);
  const { dirs, gone } = target;
  if (!dirs.length) return { kind: "done", covered: false };
  const cfg = loadConfig(sh.root);
  if (existsSync(sh.db)) await walkWarm(sh.db, cfg, dirs, gone, signal);
  else await walkCold(sh.db, cfg, dirs, signal);
  const onWalked = passHooks()?.onWalked;
  if (onWalked) await onWalked();
  if (signal.aborted) return { kind: "aborted" };
  sh.covered = Math.max(sh.covered, sample);
  return { kind: "done", covered: true };
}

/** The end of a failed attempt as a job end, or `null` when it is `SQLITE_BUSY` on `lessons.db` (retried). */
function endOfFailure(e: unknown, signal: AbortSignal): JobEnd | null {
  if (signal.aborted || e instanceof KbIndexAborted) return { kind: "aborted" };
  return isBusyError(e) ? null : { kind: "failed", error: asError(e) };
}

/** The pass lock of the store, `"busy"`, or the job end of an error opening it (not busy: the job fails). */
function takeLock(db: string): PassLock | "busy" | JobEnd {
  try {
    return tryPassLock(dirname(db));
  } catch (e) {
    return { kind: "failed", error: asError(e) };
  }
}

/** One attempt under `lock`, which is released in `finally`; `null` = `SQLITE_BUSY` on `lessons.db` (retried after the backoff). */
async function lockedAttempt(sh: Shared, signal: AbortSignal, lock: PassLock): Promise<JobEnd | null> {
  try {
    return await runAttempt(sh, signal);
  } catch (e) {
    return endOfFailure(e, signal);
  } finally {
    try {
      lock.release();
    } catch (e) {
      console.warn(`[context-manager] lessons pass lock release failed: ${asError(e).message}`);
    }
  }
}

/**
 * The attempt loop of a job: take the lock (busy → retry), run the attempt under it, release it before any backoff sleep. A
 * busy lock and a busy `lessons.db` back off alike (25 ms doubling to 400 ms, abortable) until the job's deadline, then
 * `deferred`. An error opening the lock ends the job `failed`.
 */
async function runPass(sh: Shared, job: Job): Promise<JobEnd> {
  const { signal } = job.controller;
  let delay = BUSY_BACKOFF_START_MS;
  for (;;) {
    if (signal.aborted) return { kind: "aborted" };
    const lock = takeLock(sh.db);
    if (typeof lock === "object" && "kind" in lock) return lock;
    if (lock !== "busy") {
      const end = await lockedAttempt(sh, signal, lock);
      if (end) return end;
    }
    passHooks()?.onBusy?.();
    if (Date.now() + delay > job.deadline) return { kind: "deferred" };
    await sleep(delay, signal);
    delay = Math.min(delay * 2, BUSY_BACKOFF_MAX_MS);
  }
}

/** Bookkeeping when a job ends: it leaves the map; a deferral or a failure warns once per interested session. */
function onJobEnd(sh: Shared, job: Job, end: JobEnd): void {
  if (sh.job === job) sh.job = undefined;
  if (end.kind !== "deferred" && end.kind !== "failed") return;
  for (const o of job.interested) {
    const ses = sessions.get(o);
    if (!ses) continue;
    if (end.kind === "deferred" && !ses.warnedBusy) {
      ses.warnedBusy = true;
      console.warn("[context-manager] lessons reindex deferred (index busy)");
    } else if (end.kind === "failed" && !ses.warnedFailed) {
      ses.warnedFailed = true;
      console.warn(`[context-manager] lessons pass failed: ${end.error.message}`);
    }
  }
}

/** Start the pass job of `sh`: registered in the process map before its first `await`, with its retry deadline fixed now. */
function startJob(sh: Shared, owner: object): Job {
  let settle!: (end: JobEnd) => void;
  const promise = new Promise<JobEnd>((r) => (settle = r));
  const job: Job = { promise, controller: new AbortController(), deadline: Date.now() + freshnessBudgetMs(), interested: new Set([owner]) };
  sh.job = job;
  void runPass(sh, job)
    .catch((e): JobEnd => ({ kind: "failed", error: asError(e) }))
    .then((end) => {
      onJobEnd(sh, job, end);
      settle(end);
    });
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

/** A caller's own expiry: `building` when no `lessons.db` exists at this moment, else `stale`. */
const expiry = (db: string): Fresh => (existsSync(db) ? { status: "stale" } : { status: "building" });

/**
 * Bring `lessons.db` up to date for this call, bounded by the freshness budget and the signal. The call's target is the `seq` it
 * read at entry (after the call's own increments: a root-set change, and for a search the session's first use). It is fresh when the
 * db exists and `covered` reaches the target, and then takes no lock; otherwise it joins the running job or starts one, and
 * checks again within its budget. A job that ends `deferred` or `aborted` is followed by a new one while the caller has budget and
 * is not aborted; a caller with no budget left starts the job it needs without waiting for it.
 */
async function ensureFresh(sh: Shared, call: ScopeCall, mode: "search" | "fetch", ses: Session, target: LessonsTarget): Promise<Fresh> {
  const { owner } = call;
  const signal = call.signal ? AbortSignal.any([call.signal, ses.stop.signal]) : ses.stop.signal; // the session's own stop, apart from the shared job's controller
  ses.dbs.add(sh.db);
  if (signal.aborted) return { status: "cancelled" };
  if (sh.rootsSig !== undefined && sh.rootsSig !== rootsSig(target)) sh.seq++;
  if (mode === "search" && !ses.synced.has(sh.db)) {
    ses.synced.add(sh.db);
    sh.seq++;
  }
  const want = sh.seq;
  const budget = freshnessBudgetMs();
  const t0 = Date.now();
  for (;;) {
    if (existsSync(sh.db) && sh.covered >= want) return { status: "fresh" };
    if (signal.aborted) return { status: "cancelled" };
    const job = sh.job ?? startJob(sh, owner);
    job.interested.add(owner);
    const { wait, end } = await waitJob(job, budget - (Date.now() - t0), signal);
    const verdict = afterWait(sh.db, wait, end);
    if (verdict) return verdict;
  }
}

/** A finished wait as a verdict, or `undefined` = check again (the next job, while there is budget: a caller with none leaves at its next wait). */
function afterWait(db: string, wait: Wait, end: JobEnd | undefined): Fresh | undefined {
  switch (wait) {
    case "cancelled":
      return { status: "cancelled" };
    case "timeout":
      return expiry(db);
    case "failed":
      return end?.kind === "failed" && !existsSync(db) ? { status: "failed", error: end.error } : { status: "stale" };
    case "done":
      return end?.kind === "done" && !end.covered ? expiry(db) : undefined; // no root at the time of the pass: nothing was covered
    default: // deferred / aborted
      return undefined;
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
    if (!target.dirs.length) {
      noteNoRoots(target);
      return { outcome: "empty", hits: [] };
    }
    const sh = sharedFor(target);
    if ("conflict" in sh) return { outcome: "failed", hits: [], status: sharedConflictLine(sh.conflict) };
    const fresh = await ensureFresh(sh, call, "search", ses, target);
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
    if (!target.dirs.length) {
      noteNoRoots(target, false);
      return { state: "empty" };
    }
    if ("conflict" in (existingShared(target) ?? {})) return { state: "unavailable" }; // the store holds another source set's rows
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
    if (!target.dirs.length) {
      noteNoRoots(target);
      return { outcome: "empty" };
    }
    const sh = sharedFor(target);
    if ("conflict" in sh) return { outcome: "failed", status: sharedConflictLine(sh.conflict) };
    const fresh = await ensureFresh(sh, call, "fetch", ses, target);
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
    if (!target.dirs.length) {
      noteNoRoots(target);
      return { outcome: "empty", nodes: [] };
    }
    const sh = sharedFor(target);
    if ("conflict" in sh) return { outcome: "failed", nodes: [], status: sharedConflictLine(sh.conflict) };
    const fresh = await ensureFresh(sh, call, "fetch", ses, target);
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

/** `tool_result`: a markdown `write`/`edit` under a lessons root raises `seq` and schedules a debounced reindex (a search runs it at once). */
export async function lessonsOnToolResult(event: Record<string, unknown>, ctx: KernelCtx): Promise<undefined> {
  try {
    if ((event.toolName !== "write" && event.toolName !== "edit") || event.isError === true) return undefined;
    const path = (event.input as { path?: unknown } | undefined)?.path;
    if (typeof path !== "string" || !MARKDOWN_RE.test(path)) return undefined;
    const target = await lessonsTarget(ctx.cwd);
    const abs = realOrSelf(resolve(ctx.cwd, path));
    if (!target.dirs.some((d) => isUnder(abs, d.dir))) return undefined;
    const sh = sharedFor(target);
    if ("conflict" in sh) return undefined; // another source set's store: this write is no part of its coverage
    sh.seq++; // every observed lesson write, before any early return: only a completed later pass of this process covers it
    // No db and no job: the first search builds it (the debounced kick below needs a store or a running job to refine).
    if (!existsSync(target.db) && !sh.job) return undefined;
    sessionOf(ctx.sessionManager).dbs.add(sh.db);
    const owners = sh.pending?.owners ?? new Set<object>();
    owners.add(ctx.sessionManager);
    if (sh.pending) clearTimeout(sh.pending.timer);
    const timer = setTimeout(() => {
      sh.pending = undefined;
      const [first] = owners;
      if (!sh.job && sh.covered < sh.seq && first) startJob(sh, first); // a best-effort kick: it starts a job only when none runs and a write is uncovered
    }, REINDEX_DEBOUNCE_MS);
    timer.unref?.();
    sh.pending = { timer, owners };
  } catch (e) {
    console.warn(`[context-manager] lessons write hook failed: ${asError(e).message}`);
  }
  return undefined;
}

/**
 * `session_shutdown`: release this session's work, drop its interest in the running pass (aborted when no session is interested; not
 * awaited: the pass owns its write handle and the pass lock and frees them when it unwinds), enqueue `closeDb` at once and wait for it at
 * most 2,000 ms. Never `shutdown()`, never a delete.
 */
export async function lessonsOnShutdown(_event: Record<string, unknown>, ctx: KernelCtx): Promise<undefined> {
  const owner = ctx.sessionManager;
  const ses = sessions.get(owner);
  if (!ses) return undefined;
  sessions.delete(owner);
  ses.stop.abort(); // this session's waits end now; a shared job runs on for the sessions still interested
  const host = queryWorkerHost();
  host.release(owner);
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
    if (sh.job?.interested.delete(owner) && sh.job.interested.size === 0) sh.job.controller.abort();
  }
  // a close that rejects (the worker could not close its handle) is a failed close, never an acknowledged one: logged once, then return
  const closing = Promise.all([...ses.dbs].map((db) => host.closeDb(db))).then(
    () => undefined,
    (e: unknown) => asError(e),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const result = await Promise.race([closing, new Promise<"expired">((r) => (timer = setTimeout(() => r("expired"), SHUTDOWN_CLOSE_CAP_MS)))]);
  clearTimeout(timer);
  if (result === "expired") console.warn("[context-manager] lessons.db close not acknowledged");
  else if (result) console.warn(`[context-manager] lessons.db close not acknowledged: ${result.message}`);
  return undefined;
}
