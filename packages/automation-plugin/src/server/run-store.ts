/**
 * Run/triage store: persists run results under
 * `<scope>/.pi/automation/runs/<runId>/result.md`, auto-archives empty
 * runs, and prunes to keep the last N runs per automation (oldest-first).
 *
 * A run record is a directory `runs/<date>-<name>/` containing:
 *   - result.md   — findings (the run's output capture)
 *   - run.json    — { runId, name, status, startedAt, endedAt, archived, sessionId, error }
 *
 * Every fs operation is asynchronous (`node:fs/promises`): the store never
 * blocks the server's event loop (a cloud-backed scope can stall one read for
 * minutes). Mutations persist write-behind under a per-run async lock acquired
 * synchronously at call time (issue order = apply order). Every fs call passes
 * a per-scope (1) + global (3) semaphore, so a hung scope pins at most one
 * libuv threadpool thread and one of the default four always stays free.
 *
 * See change: add-automation-plugin, fix-automation-run-store-eventloop-block.
 */
import fsp from "node:fs/promises";
import path from "node:path";
import type { RunRecord, RunStatus } from "../shared/automation-types.js";

export const DEFAULT_RETENTION = 100;

/** An fs op still pending / queued after this long logs one warning. */
export const SLOW_RUN_STORE_OP_MS = 1000;

/** Per-scope fs concurrency (one hung scope pins one threadpool thread). */
const SCOPE_FS_PERMITS = 1;
/** Global fs concurrency (≥ 1 of libuv's 4 threads always stays free). */
const GLOBAL_FS_PERMITS = 3;

/**
 * Findings count heuristic: number of top-level markdown bullet lines in
 * `result.md` (lines starting with `- ` or `* ` at column 0). `0` when the
 * text is empty. See change: automation-ui-mockup-parity.
 */
export function countFindings(result: string): number {
  let n = 0;
  for (const line of result.split("\n")) {
    if (/^[-*] +\S/.test(line)) n++;
  }
  return n;
}

/**
 * Findings a finished run records: trimmed `result`, `0` when empty
 * (auto-archived). Shared by the store's writer and the engine so the engine
 * can decide synchronously what the write-behind will persist.
 */
export function findingsFor(result: string | undefined, _status?: RunStatus): number {
  const text = (result ?? "").trim();
  return text.length === 0 ? 0 : countFindings(text);
}

export function runsRootFor(scopeBase: string): string {
  return path.join(scopeBase, ".pi", "automation", "runs");
}

// ── Diagnostics sink ─────────────────────────────────────────────────────────

let warnSink: (msg: string) => void = (m) => console.warn(m);

/** Route the store's own warnings (slow op, queue wait, write failures) to the plugin logger. */
export function setRunStoreWarn(fn: ((msg: string) => void) | undefined): void {
  warnSink = fn ?? ((m) => console.warn(m));
}

function emitWarn(msg: string): void {
  try {
    warnSink(msg);
  } catch {
    /* a logger must never break the store */
  }
}

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// ── Semaphores (FIFO) ────────────────────────────────────────────────────────

class Semaphore {
  private free: number;
  private readonly waiters: Array<() => void> = [];
  constructor(permits: number) {
    this.free = permits;
  }
  acquire(): Promise<void> {
    if (this.free > 0) {
      this.free -= 1;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => this.waiters.push(resolve));
  }
  release(): void {
    const next = this.waiters.shift();
    if (next) next();
    else this.free += 1;
  }
  get idle(): boolean {
    return this.waiters.length === 0;
  }
  get available(): number {
    return this.free;
  }
}

const globalSem = new Semaphore(GLOBAL_FS_PERMITS);
const scopeSems = new Map<string, Semaphore>();

/**
 * Run one fs operation under the per-scope + global semaphores. The slow-op
 * timer starts when the op gets its permits (queue wait is not blamed on
 * storage); each of "queued" and "running" logs at most one warning, while the
 * op is still pending.
 */
async function fsOp<T>(scopeBase: string, op: string, fn: () => Promise<T>): Promise<T> {
  const base = path.resolve(scopeBase);
  let scopeSem = scopeSems.get(base);
  if (!scopeSem) {
    scopeSem = new Semaphore(SCOPE_FS_PERMITS);
    scopeSems.set(base, scopeSem);
  }
  const waitTimer = setTimeout(
    () => emitWarn(`run-store queue wait: >=${SLOW_RUN_STORE_OP_MS}ms scope=${base}`),
    SLOW_RUN_STORE_OP_MS,
  );
  waitTimer.unref?.();
  await scopeSem.acquire();
  await globalSem.acquire();
  clearTimeout(waitTimer);
  const slowTimer = setTimeout(
    () => emitWarn(`run-store op slow: >=${SLOW_RUN_STORE_OP_MS}ms scope=${base} op=${op}`),
    SLOW_RUN_STORE_OP_MS,
  );
  slowTimer.unref?.();
  try {
    return await fn();
  } finally {
    clearTimeout(slowTimer);
    globalSem.release();
    scopeSem.release();
    if (scopeSem.idle && scopeSem.available === SCOPE_FS_PERMITS && scopeSems.get(base) === scopeSem) {
      scopeSems.delete(base);
    }
  }
}

// ── Per-run async locks ──────────────────────────────────────────────────────

/** runId → tail of that run's operation chain (never rejects). */
const chains = new Map<string, Promise<void>>();

const swallow = (): void => {};

/**
 * Run `fn` once every earlier operation on each of `runIds` has settled.
 * The chain links are appended SYNCHRONOUSLY (before any await), so issue order
 * is apply order, and acquiring several keys at once cannot deadlock: each
 * waits only on links enqueued earlier. The entry is deleted once its chain
 * settles.
 */
function withRunLocks<T>(runIds: string[], fn: () => Promise<T>): Promise<T> {
  const keys = [...new Set(runIds)];
  const prevs = keys.map((k) => chains.get(k)).filter((p): p is Promise<void> => p !== undefined);
  const run: Promise<T> = (prevs.length === 0 ? Promise.resolve() : Promise.all(prevs)).then(fn);
  const tail: Promise<void> = run.then(swallow, swallow);
  for (const k of keys) chains.set(k, tail);
  void tail.then(() => {
    for (const k of keys) if (chains.get(k) === tail) chains.delete(k);
  });
  return run;
}

/** Serialize `fn` behind every earlier operation on `runId` (see {@link withRunLocks}). */
export function withRunLock<T>(runId: string, fn: () => Promise<T>): Promise<T> {
  return withRunLocks([runId], fn);
}

/** Resolves once every operation currently (and subsequently) queued on `runId` has settled. */
export async function whenSettled(runId: string): Promise<void> {
  for (let tail = chains.get(runId); tail; tail = chains.get(runId)) await tail;
}

/** Pending prunes, keyed `scope\0name`. */
interface PruneEntry {
  retention: number;
  rerun: boolean;
  promise: Promise<void>;
}
const prunes = new Map<string, PruneEntry>();

/** Test seam: resolves once every lock chain and every scheduled prune has settled. */
export async function drainRunStore(): Promise<void> {
  for (;;) {
    const pending: Array<Promise<unknown>> = [...chains.values(), ...[...prunes.values()].map((e) => e.promise)];
    if (pending.length === 0) return;
    await Promise.allSettled(pending);
  }
}

// ── Paths + records ──────────────────────────────────────────────────────────

// Process-lifetime monotonic counter guaranteeing run-id uniqueness even for
// runs fired in the same millisecond (concurrency: parallel).
let _runSeq = 0;
// Unique temp-file suffix per write (concurrent writers never share a temp file).
let _tmpSeq = 0;

/**
 * Unique store key for one run occurrence at `at`:
 * `YYYY-MM-DD-HHMMSS-<name>-<seq>`. The date prefix keeps the run dir sortable
 * + human-readable; the time + seq suffix guarantees uniqueness across
 * multiple runs of the same automation on the same day (e.g. a 1-minute cron)
 * and across concurrent parallel runs. See change: add-automation-plugin.
 */
export function makeRunId(name: string, at: Date = new Date()): string {
  const iso = at.toISOString(); // YYYY-MM-DDTHH:MM:SS.sssZ
  const date = iso.slice(0, 10);
  const time = iso.slice(11, 19).replace(/:/g, ""); // HHMMSS
  const seq = (_runSeq = (_runSeq + 1) % 100000).toString().padStart(5, "0");
  return `${date}-${time}-${name}-${seq}`;
}

function runDir(scopeBase: string, runId: string): string {
  return path.join(runsRootFor(scopeBase), runId);
}

async function readRecord(scopeBase: string, dir: string): Promise<RunRecord | null> {
  try {
    const raw = await fsOp(scopeBase, "readFile", () => fsp.readFile(path.join(dir, "run.json"), "utf-8"));
    return JSON.parse(raw) as RunRecord;
  } catch {
    return null;
  }
}

async function fileExists(scopeBase: string, file: string): Promise<boolean> {
  try {
    await fsOp(scopeBase, "access", () => fsp.access(file));
    return true;
  } catch {
    return false;
  }
}

/**
 * A run id is a store key of the form `YYYY-MM-DD-HHMMSS-<name>-<seq>` (child
 * ids share the shape). It becomes a path segment, so it MUST NOT contain a
 * path separator or a `..` traversal. Reject anything else before it reaches
 * `path.join` (a user-supplied `runId` arrives on the `/result` + `/stop`
 * routes). See change: add-automation-concurrent-spawn.
 */
export function isSafeRunId(runId: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(runId) && !runId.includes("..");
}

/**
 * Resolve the on-disk directory holding `runId`'s `run.json`, whether it is a
 * top-level record (parent or legacy flat) or a nested child under its parent.
 * Returns `null` when no such record exists (or an id is unsafe).
 *
 * With `parentRunId` known the child path is computed directly (no scan). The
 * fan-out layout is exactly two deep, so without it a child is found one level
 * down (`runs/<parentRunId>/<runId>/run.json`) by an async scan of the runs
 * root. See change: add-automation-concurrent-spawn,
 * fix-automation-run-store-eventloop-block (D4).
 */
export async function resolveRunDir(
  scopeBase: string,
  runId: string,
  parentRunId?: string,
): Promise<string | null> {
  if (!isSafeRunId(runId)) return null;
  if (parentRunId !== undefined) {
    return isSafeRunId(parentRunId) ? path.join(runDir(scopeBase, parentRunId), runId) : null;
  }
  const top = runDir(scopeBase, runId);
  if (await fileExists(scopeBase, path.join(top, "run.json"))) return top;
  const root = runsRootFor(scopeBase);
  let parents: string[];
  try {
    parents = await fsOp(scopeBase, "readdir", () => fsp.readdir(root));
  } catch {
    return null;
  }
  for (const p of parents) {
    const childDir = path.join(root, p, runId);
    if (await fileExists(scopeBase, path.join(childDir, "run.json"))) return childDir;
  }
  return null;
}

/** Write a record into an explicit directory (unique temp file, atomic rename). */
async function writeRecordAt(scopeBase: string, dir: string, rec: RunRecord): Promise<void> {
  await fsOp(scopeBase, "mkdir", () => fsp.mkdir(dir, { recursive: true }));
  const tmp = path.join(dir, `run.json.${process.pid}.${++_tmpSeq}.tmp`);
  try {
    await fsOp(scopeBase, "writeFile", () => fsp.writeFile(tmp, `${JSON.stringify(rec, null, 2)}\n`));
    await fsOp(scopeBase, "rename", () => fsp.rename(tmp, path.join(dir, "run.json")));
  } catch (e) {
    await fsOp(scopeBase, "rm", () => fsp.rm(tmp, { force: true })).catch(swallow);
    throw e;
  }
}

/** Log a failed write-behind (the in-memory decision stands). */
function logWriteFailure(runId: string): (e: unknown) => void {
  return (e) => emitWarn(`run-store write failed run=${runId}: ${errMsg(e)}`);
}

/** Create a `running` (legacy flat) run record. Returns the record immediately;
 *  the write is enqueued behind the run's lock. Retained for the reaper's
 *  pre-existing-orphan simulation + back-compat tests; new fires use
 *  `startParentRun`/`startChildRun`. */
export function startRun(
  scopeBase: string,
  name: string,
  opts: { runId?: string; sessionId?: string; at?: Date } = {},
): RunRecord {
  const runId = opts.runId ?? makeRunId(name, opts.at);
  const rec: RunRecord = {
    runId,
    name,
    status: "running",
    dir: runDir(scopeBase, runId),
    startedAt: (opts.at ?? new Date()).getTime(),
    ...(opts.sessionId ? { sessionId: opts.sessionId } : {}),
  };
  withRunLock(runId, () => writeRecordAt(scopeBase, rec.dir, rec)).catch(logWriteFailure(runId));
  return rec;
}

/**
 * Create a `running` PARENT occurrence record at `runs/<parentRunId>/run.json`
 * with an empty `children` array. The parent owns no session + no `result.md`;
 * its `findings` are summed across children at finalization. Returns the record
 * immediately; the write is enqueued.
 * See change: add-automation-concurrent-spawn.
 */
export function startParentRun(
  scopeBase: string,
  name: string,
  opts: { runId?: string; at?: Date; warning?: string } = {},
): RunRecord {
  const runId = opts.runId ?? makeRunId(name, opts.at);
  const rec: RunRecord = {
    runId,
    name,
    status: "running",
    dir: runDir(scopeBase, runId),
    startedAt: (opts.at ?? new Date()).getTime(),
    children: [],
    ...(opts.warning ? { warning: opts.warning } : {}),
  };
  withRunLock(runId, () => writeRecordAt(scopeBase, rec.dir, rec)).catch(logWriteFailure(runId));
  return rec;
}

/**
 * Create a `running` CHILD record at `runs/<parentRunId>/<childRunId>/run.json`
 * and append the child id to the parent's `children` array. Returns the child
 * record immediately. Holds the parent AND child locks (acquired together,
 * synchronously), so sibling starts serialize on the parent and a later
 * `setSessionId(child)` queues behind the child write.
 * See change: add-automation-concurrent-spawn.
 */
export function startChildRun(
  scopeBase: string,
  parentRunId: string,
  name: string,
  opts: { runId?: string; sessionId?: string; actionLabel?: string; at?: Date } = {},
): RunRecord {
  const childRunId = opts.runId ?? makeRunId(name, opts.at);
  const parentDir = runDir(scopeBase, parentRunId);
  const childDir = path.join(parentDir, childRunId);
  const rec: RunRecord = {
    runId: childRunId,
    name,
    status: "running",
    dir: childDir,
    startedAt: (opts.at ?? new Date()).getTime(),
    parentRunId,
    ...(opts.sessionId ? { sessionId: opts.sessionId } : {}),
    ...(opts.actionLabel ? { actionLabel: opts.actionLabel } : {}),
  };
  withRunLocks([parentRunId, childRunId], async () => {
    await writeRecordAt(scopeBase, childDir, rec);
    // Append to the parent's children list.
    const parent = await readRecord(scopeBase, parentDir);
    if (parent) {
      const children = parent.children ?? [];
      if (!children.includes(childRunId)) children.push(childRunId);
      await writeRecordAt(scopeBase, parentDir, { ...parent, children });
    } else {
      emitWarn(`run-store parent link skipped: child=${childRunId} parent=${parentRunId} has no readable record`);
    }
  }).catch(logWriteFailure(childRunId));
  return rec;
}

/** Persist a child's (or flat run's) `sessionId` on its on-disk record. */
export function setSessionId(
  scopeBase: string,
  runId: string,
  sessionId: string,
  parentRunId?: string,
): Promise<RunRecord | null> {
  return withRunLock(runId, async () => {
    const dir = await resolveRunDir(scopeBase, runId, parentRunId);
    if (!dir) return null;
    const rec = await readRecord(scopeBase, dir);
    if (!rec) return null;
    const next = { ...rec, sessionId };
    await writeRecordAt(scopeBase, dir, next);
    return next;
  });
}

type FinishOpts = {
  status: RunStatus;
  result?: string;
  error?: string;
  retention?: number;
  at?: Date;
  /** Parent of a child run (skips the scope scan in {@link resolveRunDir}). */
  parentRunId?: string;
};

/**
 * Finish a run: write `result.md`, set terminal status, auto-archive when
 * the findings are empty, then schedule a decoupled prune to retention.
 */
export function finishRun(
  scopeBase: string,
  runId: string,
  opts: FinishOpts,
  write: { prune?: boolean } = {},
): Promise<RunRecord | null> {
  return withRunLock(runId, async () => {
    const dir = await resolveRunDir(scopeBase, runId, opts.parentRunId);
    if (!dir) return null;
    const existing = await readRecord(scopeBase, dir);
    if (!existing) return null;
    return finishRecordAt(scopeBase, dir, existing, opts, write);
  });
}

async function finishRecordAt(
  scopeBase: string,
  dir: string,
  existing: RunRecord,
  opts: FinishOpts,
  write: { prune?: boolean },
): Promise<RunRecord> {
  const result = (opts.result ?? "").trim();
  await fsOp(scopeBase, "writeFile", () => fsp.writeFile(path.join(dir, "result.md"), result + (result ? "\n" : "")));

  const archived = result.length === 0;
  const rec: RunRecord = {
    ...existing,
    status: opts.status,
    endedAt: (opts.at ?? new Date()).getTime(),
    findings: findingsFor(opts.result, opts.status),
    ...(archived ? { archived: true } : {}),
    ...(opts.error ? { error: opts.error } : {}),
  };
  await writeRecordAt(scopeBase, dir, rec);

  if (write.prune !== false) schedulePrune(scopeBase, existing.name, opts.retention ?? DEFAULT_RETENTION);
  return rec;
}

/** Read one run record (top-level or child) by id; `null` when unsafe/absent. */
export async function readRun(scopeBase: string, runId: string, parentRunId?: string): Promise<RunRecord | null> {
  const dir = await resolveRunDir(scopeBase, runId, parentRunId);
  return dir ? readRecord(scopeBase, dir) : null;
}

/**
 * Compare-and-set {@link finishRun}: finalize ONLY when the on-disk record is
 * still `running`. Read → check → write happens inside ONE hold of the run's
 * lock, so two racing callers can never both win; a loser (another Stop, the
 * reaper) gets `false` and writes nothing. `{ prune: false }` keeps a freshly
 * finalized old orphan from being deleted by retention as it finalizes.
 * See change: polish-automation-board (design D6).
 */
export function finishRunIfRunning(
  scopeBase: string,
  runId: string,
  opts: FinishOpts,
  write: { prune?: boolean } = {},
): Promise<boolean> {
  return withRunLock(runId, async () => {
    const dir = await resolveRunDir(scopeBase, runId, opts.parentRunId);
    if (!dir) return false;
    const existing = await readRecord(scopeBase, dir);
    if (!existing || existing.status !== "running") return false;
    await finishRecordAt(scopeBase, dir, existing, opts, write);
    return true;
  });
}

/**
 * Finalize a PARENT occurrence record directly (no `result.md`, no
 * auto-archive): set terminal status, `endedAt`, summed `findings`, and an
 * optional `warning`, then schedule a prune to retention. The parent's findings
 * are a sum over children, not derived from a result file. See change:
 * add-automation-concurrent-spawn.
 */
export function finishParentRun(
  scopeBase: string,
  parentRunId: string,
  opts: ParentFinish,
  write: { prune?: boolean } = {},
): Promise<RunRecord | null> {
  return withRunLock(parentRunId, async () => {
    const dir = runDir(scopeBase, parentRunId);
    const existing = await readRecord(scopeBase, dir);
    if (!existing) return null;
    return finishParentAt(scopeBase, dir, existing, opts, write);
  });
}

type ParentFinish = { status: RunStatus; findings: number; warning?: string; error?: string; retention?: number; at?: Date };

/** Compare-and-set {@link finishParentRun} (same contract as {@link finishRunIfRunning}). */
export function finishParentRunIfRunning(
  scopeBase: string,
  parentRunId: string,
  opts: ParentFinish,
  write: { prune?: boolean } = {},
): Promise<boolean> {
  if (!isSafeRunId(parentRunId)) return Promise.resolve(false);
  return withRunLock(parentRunId, async () => {
    const dir = runDir(scopeBase, parentRunId);
    const existing = await readRecord(scopeBase, dir);
    if (!existing || existing.status !== "running") return false;
    await finishParentAt(scopeBase, dir, existing, opts, write);
    return true;
  });
}

async function finishParentAt(
  scopeBase: string,
  dir: string,
  existing: RunRecord,
  opts: ParentFinish,
  write: { prune?: boolean },
): Promise<RunRecord> {
  const rec: RunRecord = {
    ...existing,
    status: opts.status,
    endedAt: (opts.at ?? new Date()).getTime(),
    findings: opts.findings,
    ...(opts.warning ? { warning: opts.warning } : {}),
    ...(opts.error ? { error: opts.error } : {}),
  };
  await writeRecordAt(scopeBase, dir, rec);
  if (write.prune !== false) schedulePrune(scopeBase, existing.name, opts.retention ?? DEFAULT_RETENTION);
  return rec;
}

/** Read the child records of a parent (in `children` order; missing skipped). Sequential. */
export async function readChildRuns(scopeBase: string, parent: RunRecord): Promise<RunRecord[]> {
  const out: RunRecord[] = [];
  for (const childId of parent.children ?? []) {
    if (!isSafeRunId(childId)) continue;
    const rec = await readRecord(scopeBase, path.join(runDir(scopeBase, parent.runId), childId));
    if (rec) out.push(rec);
  }
  return out;
}

/**
 * Find the run record (child or legacy flat) that spawned `sessionId`, or
 * `null`. Lets the run monitor resolve a run whose session was archived (no
 * longer resident). See change: archive-service-sessions-on-end.
 */
export async function findRunBySessionId(scopeBase: string, sessionId: string): Promise<RunRecord | null> {
  if (!sessionId) return null;
  for (const rec of await listRuns(scopeBase)) {
    if (rec.sessionId === sessionId) return rec;
    if (rec.children) {
      const child = (await readChildRuns(scopeBase, rec)).find((c) => c.sessionId === sessionId);
      if (child) return child;
    }
  }
  return null;
}

/** Entry names under a scope's runs root (one per top-level occurrence); `[]` when unreadable. */
export async function listRunIds(scopeBase: string): Promise<string[]> {
  try {
    return await fsOp(scopeBase, "readdir", () => fsp.readdir(runsRootFor(scopeBase)));
  } catch {
    return [];
  }
}

/** Read one top-level occurrence record; `null` when missing or unparsable. */
export function readRunDir(scopeBase: string, id: string): Promise<RunRecord | null> {
  return readRecord(scopeBase, runDir(scopeBase, id));
}

/**
 * List run records for one automation, oldest-first by startedAt. Reads
 * sequentially; an unreadable / unparsable record is skipped, never fatal.
 */
export async function listRuns(scopeBase: string, name?: string): Promise<RunRecord[]> {
  const recs: RunRecord[] = [];
  for (const d of await listRunIds(scopeBase)) {
    const rec = await readRunDir(scopeBase, d);
    if (!rec) continue; // not a run dir (e.g. a stray file)
    if (name && rec.name !== name) continue;
    recs.push(rec);
  }
  recs.sort((a, b) => a.startedAt - b.startedAt);
  return recs;
}

/**
 * List `running` run records across a scope whose age (`now - startedAt`)
 * exceeds `maxAgeMs`. Backstop input for the stale-run reaper. See change:
 * finalize-automation-run-on-session-death.
 */
export async function listStaleRunningRuns(
  scopeBase: string,
  maxAgeMs: number,
  now: number = Date.now(),
): Promise<RunRecord[]> {
  const stale: RunRecord[] = [];
  for (const rec of await listRuns(scopeBase)) {
    if (rec.children) {
      // Parent occurrence: never reaped directly — it finalizes via the child
      // counter. Enumerate its children so a stale child is swept.
      for (const child of await readChildRuns(scopeBase, rec)) {
        if (child.status === "running" && now - child.startedAt > maxAgeMs) stale.push(child);
      }
      continue;
    }
    // Legacy flat record.
    if (rec.status === "running" && now - rec.startedAt > maxAgeMs) stale.push(rec);
  }
  return stale;
}

/**
 * Prune the run store for one automation to keep at most `retention` runs,
 * deleting the oldest-first overflow. Returns the count pruned. Each removed
 * occurrence is deleted while holding its own + its children's run locks.
 */
export async function pruneRuns(scopeBase: string, name: string, retention = DEFAULT_RETENTION): Promise<number> {
  // Prunable = terminal top-level records only. A still-`running` occurrence is
  // live (its children may be mid-flight); deleting it would resurrect a
  // half-written dir on the next child write. See change:
  // add-automation-concurrent-spawn.
  const prunable = (await listRuns(scopeBase, name)).filter((r) => r.status !== "running"); // oldest-first
  const overflow = prunable.length - retention;
  if (overflow <= 0) return 0;
  let pruned = 0;
  for (let i = 0; i < overflow; i++) {
    const rec = prunable[i]!;
    try {
      await withRunLocks([rec.runId, ...(rec.children ?? [])], () =>
        fsOp(scopeBase, "rm", () => fsp.rm(rec.dir, { recursive: true, force: true })),
      );
      pruned++;
    } catch {
      /* best-effort */
    }
  }
  return pruned;
}

/**
 * Schedule a retention prune AFTER the caller's terminal write settled. Requests
 * coalesce per `(scope, name)` (largest retention wins); one arriving while a
 * prune is in flight sets a rerun bit so a record written after the in-flight
 * listing is still trimmed. The entry is deleted on settle, failure logged.
 */
function schedulePrune(scopeBase: string, name: string, retention: number): void {
  const key = `${path.resolve(scopeBase)}\0${name}`;
  const hit = prunes.get(key);
  if (hit) {
    hit.retention = Math.max(hit.retention, retention);
    hit.rerun = true;
    return;
  }
  const entry: PruneEntry = { retention, rerun: false, promise: Promise.resolve() };
  prunes.set(key, entry);
  entry.promise = (async () => {
    try {
      do {
        entry.rerun = false;
        await pruneRuns(scopeBase, name, entry.retention);
      } while (entry.rerun);
    } catch (e) {
      emitWarn(`run-store prune failed scope=${path.resolve(scopeBase)} name=${name}: ${errMsg(e)}`);
    } finally {
      prunes.delete(key);
    }
  })();
}
