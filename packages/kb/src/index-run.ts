// Atomic `kb index` orchestration. Failure-atomicity guarantee: a file at
// `dbPath` means a successful index ran. See changes: harden-kb-index-failure-atomicity,
// fix-kb-index-integrity.
//
// D1 (design.md): branch on whether `dbPath` already exists.
//   - First index (no dbPath): build into `<dbPath>.tmp-<pid>` and INSTALL it only on
//     success. A crash/OOM/SIGKILL leaves only the temp orphan — the real path never
//     appears, so the worktree-init gate correctly re-fires.
//     The install never clobbers: an atomic hard link claims `dbPath` when it is
//     absent; if another process created it meanwhile (a pull tool opened it, a
//     concurrent indexer won), the built contents are copied INTO it with SQLite's
//     online backup API, so every handle already open on `dbPath` sees them. A rename
//     would orphan such a holder's path-keyed -wal/-shm and silently empty the index.
//   - Incremental (valid dbPath exists): index in place, preserving the in-DB
//     file-state incremental skip needs. A mid-run failure leaves the prior DB
//     valid & queryable; a re-run completes it.
import { randomUUID } from "node:crypto";
import { closeSync, existsSync, fstatSync, linkSync, lstatSync, openSync, readdirSync, renameSync, statSync, unlinkSync, utimesSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import * as sqlite from "node:sqlite";
import type { IndexGateConfig } from "./config.js";
import { beginForcedSource, sourceGateIsStale, stampPass, stampSource } from "./index-gate.js";
import { type IndexOptions, type IndexStats, indexSource } from "./indexer.js";
import { acceptSeed, copyStaleness, dropUnwalked, prepareSeed, type SeedOptions, type SeedPrep } from "./seed.js";
import { SCHEMA_VERSION, SqliteFtsStore } from "./sqlite-store.js";

type StoreCounts = ReturnType<SqliteFtsStore["counts"]>;

/** The single line a pull tool / CLI prints while another process builds the first index. */
export const BUILDING_LINE = "(index is still being built — no results available yet; retry shortly)";

/** A temp build whose newest mtime is within this window of now is "live". */
const LIVE_BUILD_WINDOW_MS = 120_000;
/** Tolerated mtime-ahead-of-clock (timestamp rounding / small skew); beyond it the mtime is not trusted. */
const FUTURE_SKEW_MS = 2_000;
/** A temp this old is litter whatever its PID (a recycled PID must not pin it forever). */
const ORPHAN_AGE_MS = 60 * 60_000;
/** Builder refreshes its temp's mtime this often (a timer cannot fire inside a synchronous batch). */
const HEARTBEAT_INTERVAL_MS = 30_000;
const DEFAULT_INSTALL_MAX_WAIT_MS = 30_000;

export interface AtomicIndexSource {
  id: string;
  dir: string;
}
export interface RunIndexAtomicOpts {
  dbPath: string;
  sources: AtomicIndexSource[];
  indexOpts?: IndexOptions;
  /** Sources came from an explicit `--source` arg; a missing one is a user typo. */
  explicit?: boolean;
  /** When set, participates in the schema-version reindex gate (design D6): a
   *  changed facet-config hash forces a one-time full reindex. Legacy global gate. */
  facetConfigHash?: string;
  /** Per-source schema-version / options-hash gate (design D6): force exactly the
   *  sources whose `gate:<root>` record is absent or stale; stamp each source after
   *  a completed walk. Also supplies the back-compat `facetConfigHash` stamp. */
  gate?: IndexGateConfig;
  /** Install log sink (default: stderr). */
  log?: (line: string) => void;
  /** First-index seeding from the main checkout of a linked worktree (absent = no seeding, no
   *  seed log line). Built by `seedOptionsFromConfig`. See change: add-kb-worktree-seed. */
  seed?: SeedOptions;
  /** Sink of the one `[kb] seed=…` / `[kb] seed-skipped=…` line per first index (default: stderr). */
  seedLog?: (line: string) => void;
  /** Test seams. */
  install?: Partial<InstallDeps>;
  heartbeat?: HeartbeatDeps;
}

/** Options of a cold-only call (a distinct type, so a plain `runIndexAtomic(opts)` keeps its result type). */
export interface ColdOnlyIndexOpts extends RunIndexAtomicOpts {
  /** COLD-ONLY build: never touch an existing database. When `dbPath` exists at the start, or appears before the build
   *  is published, the call discards its temp and returns `{ status: "exists" }` without opening or writing `dbPath`
   *  (no in-place index, no backup-into-existing); the publication is an exclusive create (hard link; a filesystem
   *  without hard links publishes nothing: `{ status: "unsupported" }` (NOT `"exists"` — no database exists), a
   *  `[kb] install-failed=no-exclusive-publish` line, no rename; a retry cannot succeed there). Absent
   *  option → behaviour unchanged. See change: context-manager-kernel (review r5 B1). */
  coldOnly: true;
  /**
   *  `stillOwner`: the caller's "does my build claim still hold" check (a former holder that resumed after a takeover
   *  must not publish). Called synchronously (1) immediately BEFORE the publication — false → nothing is published, the
   *  temp is discarded — and (2) immediately AFTER it — false → the published directory entry is removed iff it is still
   *  THIS build's inode (pinned by a descriptor held from before the link; moved aside by one atomic rename to a unique name
   *  first, then compared; a successor's file has another inode and is
   *  linked back, never deleted). Either way the result
   *  is `{ status: "exists" }`. A throwing callback counts as "not owner". Residual window: a takeover that lands
   *  between the post-link check and the caller's next claim check leaves our (valid, complete) index published; the
   *  index is a derived cache, so the worst consequence is a rebuild. See change: context-manager-kernel (review r6 B1). */
  stillOwner?: () => boolean;
}

/** True if `pid` names a live process (existence probe via signal 0). EPERM =
 *  alive but not ours; ESRCH = dead. kb is self-contained (no pi-dashboard-shared
 *  dep, same as `sources.ts`), so it probes with a raw signal-0 send rather than
 *  the shared platform helper — signal 0 is a read-only liveness check, never a
 *  termination (see the ban-opt-out marker below). */
function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0); // ban:process-kill-ok kb self-contained; signal 0 = liveness probe only
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException)?.code === "EPERM";
  }
}

interface TempBuild {
  pid: number;
  /** every `<base>.tmp-<pid>[-wal|-shm]` entry of this build */
  files: string[];
  /** newest mtime of the temp file or its `-wal` (the heartbeat/commit signals) */
  mtimeMs: number;
}

/** Group the `<dbPath>.tmp-<pid>` entries (+ WAL sidecars) next to `dbPath` by PID. */
function listTempBuilds(dbPath: string): TempBuild[] {
  const dir = dirname(dbPath);
  const prefix = `${basename(dbPath)}.tmp-`;
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  const byPid = new Map<number, TempBuild>();
  for (const e of entries) {
    if (!e.startsWith(prefix)) continue;
    // filename is `<base>.tmp-<pid>` or a `-wal`/`-shm` sidecar of it.
    const rest = e.slice(prefix.length);
    const pid = Number(rest.split(/[.-]/)[0]);
    if (!Number.isInteger(pid) || pid <= 0) continue;
    const abs = join(dir, e);
    const b = byPid.get(pid) ?? { pid, files: [], mtimeMs: 0 };
    b.files.push(abs);
    if (!e.endsWith("-shm")) {
      try {
        b.mtimeMs = Math.max(b.mtimeMs, statSync(abs).mtimeMs);
      } catch {}
    }
    byPid.set(pid, b);
  }
  return [...byPid.values()];
}

/** Live-build marker: another process is building the first index ⇔ a
 *  `<dbPath>.tmp-<pid>` exists whose PID is alive (and not ours) and whose newest
 *  mtime (temp file or `-wal`) is within 120 s of now (a few seconds of
 *  clock skew ahead are tolerated; a mtime further in the future is not trusted, so not live). Callers consult it ONLY while `dbPath` is absent.
 *  See change: fix-kb-index-integrity (D2). */
export function isFirstIndexLive(dbPath: string, opts: { now?: () => number } = {}): boolean {
  const now = (opts.now ?? Date.now)();
  for (const b of listTempBuilds(dbPath)) {
    if (b.pid === process.pid) continue;
    const age = now - b.mtimeMs;
    if (age < -FUTURE_SKEW_MS || age > LIVE_BUILD_WINDOW_MS) continue;
    if (isProcessAlive(b.pid)) return true;
  }
  return false;
}

/** Remove stale `<dbPath>.tmp-*` orphans (+ WAL sidecars) left by a prior
 *  SIGKILL'd first-index run, so temp husks do not accumulate. A temp whose PID
 *  names a LIVE process belongs to a concurrent peer run and is left alone —
 *  unlinking it would break that peer's install — unless its newest mtime is over
 *  an hour old (a recycled PID on abandoned litter; a live build refreshes every
 *  30 s so is never that old). */
export function sweepOrphanTemps(dbPath: string, opts: { now?: () => number } = {}): void {
  const now = (opts.now ?? Date.now)();
  for (const b of listTempBuilds(dbPath)) {
    const alive = b.pid === process.pid || isProcessAlive(b.pid);
    const abandoned = b.pid !== process.pid && now - b.mtimeMs > ORPHAN_AGE_MS;
    if (alive && !abandoned) continue;
    for (const f of b.files) {
      try {
        unlinkSync(f);
      } catch {}
    }
  }
}

export interface HeartbeatDeps {
  now?: () => number;
  utimes?: (path: string, atime: Date, mtime: Date) => void;
  intervalMs?: number;
}
/** Per-file heartbeat for the first-index builder: refreshes the temp file's mtime
 *  at most every `intervalMs` (checked from the walk loop, not a timer). */
export function makeHeartbeat(tmpPath: string, deps: HeartbeatDeps = {}): () => void {
  const now = deps.now ?? Date.now;
  const utimes = deps.utimes ?? utimesSync;
  const interval = deps.intervalMs ?? HEARTBEAT_INTERVAL_MS;
  let last = now();
  return () => {
    const n = now();
    if (n - last < interval) return;
    last = n;
    try {
      utimes(tmpPath, new Date(n), new Date(n));
    } catch {}
  };
}

export interface InstallDeps {
  linkSync: (existing: string, target: string) => void;
  renameSync: (from: string, to: string) => void;
  existsSync: (p: string) => boolean;
  backup: (src: sqlite.DatabaseSync, path: string, opts?: { rate?: number }) => Promise<number>;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  maxWaitMs: number;
  log: (line: string) => void;
}
export interface InstallResult {
  branch: "link" | "rename" | "backup" | "exists" | "unsupported";
  retries: number;
  ms: number;
}

const BACKUP_RETRY_CODES = new Set([0, 5, 6]); // SQLITE_OK-ish "not an error" (observed), BUSY, LOCKED

function removeTemp(tmp: string): void {
  for (const ext of ["", "-wal", "-shm"]) {
    try {
      unlinkSync(tmp + ext);
    } catch {}
  }
}

/** Link-then-rename leg of the install: `"link"`/`"rename"` when it installed, `null` when
 *  `dbPath` exists (EEXIST, or another link failure with `dbPath` present) and the caller must
 *  copy into it instead, `"unsupported"` (exclusive builds only) when the filesystem refuses hard links and nothing is
 *  at `dbPath` — no exclusive publication exists there, so nothing was published. `exclusive` re-checks `dbPath` right
 *  before the rename fallback. */
function installByLinkOrRename(tmp: string, dbPath: string, d: InstallDeps, exclusive: boolean, stillOwner?: () => boolean): "link" | "rename" | "unsupported" | null {
  const owner = (): boolean => {
    if (!stillOwner) return true;
    try {
      return stillOwner();
    } catch {
      return false;
    }
  };
  if (!owner()) return null; // the claim is lost before anything is published: the caller discards the temp
  // The inode this build publishes (a hard link and a rename keep it), PINNED by a descriptor opened before the publication and
  // held until the lost-owner cleanup is decided: an open descriptor keeps the inode allocated, so a successor purging every name
  // of it cannot free the number for a new file to reuse, and `(dev, ino)` of an entry can only equal ours if it IS ours.
  let pin: number | null = null;
  let ours: { dev: number; ino: number } | null = null;
  try {
    pin = openSync(tmp, "r");
    const st = fstatSync(pin);
    ours = { dev: st.dev, ino: st.ino };
  } catch {}
  try {
    return publish(tmp, dbPath, d, exclusive, owner, ours);
  } finally {
    if (pin !== null) {
      try {
        closeSync(pin);
      } catch {}
    }
  }
}

function publish(tmp: string, dbPath: string, d: InstallDeps, exclusive: boolean, owner: () => boolean, ours: { dev: number; ino: number } | null): "link" | "rename" | "unsupported" | null {
  /** After publishing: a claim lost meanwhile un-publishes our entry — only while it still is our inode. The entry is first
   *  moved aside by one atomic rename to a unique name (so a replacement landing later keeps its own name), then the moved
   *  name is inspected: ours (the pinned inode) → unlinked; not ours (a successor's db was moved) → linked back with no
   *  overwrite, never deleted. */
  const settle = (branch: "link" | "rename"): "link" | "rename" | null => {
    if (owner()) {
      removeTemp(tmp);
      return branch;
    }
    const aside = `${dbPath}.lost-${process.pid}-${randomUUID()}`;
    try {
      d.renameSync(dbPath, aside);
    } catch {
      return null; // the path is gone or cannot be moved: nothing of ours to remove, nothing else touched
    }
    try {
      const moved = lstatSync(aside);
      if (ours && moved.dev === ours.dev && moved.ino === ours.ino) unlinkSync(aside);
      else {
        try {
          d.linkSync(aside, dbPath); // restore the successor's entry (EEXIST: the path was recreated meanwhile — never overwritten)
          unlinkSync(aside);
        } catch {
          d.log(`[kb] install-failed=lost-restore kept=${aside}`); // the moved file stays under its token name
        }
      }
    } catch {}
    return null;
  };
  try {
    d.linkSync(tmp, dbPath);
    return settle("link");
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === "EEXIST" || d.existsSync(dbPath)) return null;
    if (exclusive) {
      // no hard links: the only other publication is a check-then-rename, which can replace a target created in between
      // — an exclusive build never takes it; the temp is discarded and the next search rebuilds. A target that appeared
      // after the failed link is a competing publication (`exists`); with none, nothing was published and no exclusive
      // publication is possible here (`unsupported`, never reported as a build that produced a database).
      d.log("[kb] install-failed=no-exclusive-publish");
      return d.existsSync(dbPath) ? null : "unsupported";
    }
    if (!owner()) return null; // the same pre-publication guard before the fallback publication
    // filesystem without hard links, dbPath still absent (non-exclusive builds only): a rename (a
    // sub-millisecond check-then-rename race remains on those filesystems only)
    d.renameSync(tmp, dbPath);
    return settle("rename");
  }
}

/** Copy the built temp database INTO the existing `dbPath` with SQLite's online backup so every
 *  handle already open on it sees the contents. One backup step (destination changes in a single
 *  write transaction); busy/locked retried with backoff up to `maxWaitMs`. Returns the retry
 *  count; throws after logging on a non-retriable error or the bound elapsing. */
async function installByBackup(tmp: string, dbPath: string, d: InstallDeps, t0: number): Promise<number> {
  const src = new sqlite.DatabaseSync(tmp);
  let retries = 0;
  let delay = 100;
  const fail = (reason: string): never => {
    try {
      src.close();
    } catch {}
    removeTemp(tmp);
    d.log(`[kb] install-failed=${reason} retries=${retries} ms=${Math.max(0, Math.round(d.now() - t0))}`);
    throw new Error(`kb index: could not install the built index at ${dbPath} (${reason}); the existing database was left in place`);
  };
  const pages = Math.max(1, Number((src.prepare("PRAGMA page_count").get() as { page_count: number }).page_count));
  for (;;) {
    try {
      await d.backup(src, dbPath, { rate: pages });
      src.close();
      removeTemp(tmp);
      return retries;
    } catch (err) {
      const errcode = (err as { errcode?: unknown })?.errcode;
      if (typeof errcode !== "number" || !BACKUP_RETRY_CODES.has(errcode)) return fail(`backup-error:${typeof errcode === "number" ? errcode : "unknown"}`);
      if (d.now() - t0 + delay > d.maxWaitMs) return fail("busy-timeout");
      await d.sleep(delay);
      retries++;
      delay = Math.min(delay * 2, 2000);
    }
  }
}

/** Install the finished temp build at `dbPath` without ever clobbering it. `mode.exclusive` (cold-only builds): an
 *  existing target is never written — branch `"exists"`, the temp removed; so is a build whose `stillOwner` claim check
 *  fails before or after the publication (see `ColdOnlyIndexOpts.stillOwner`).
 *  link → rename (no-hard-link filesystems, `dbPath` absent) → backup into the
 *  existing file with a bounded busy-retry. Never removes a file it did not create.
 *  See change: fix-kb-index-integrity (D1). */
export async function installIndex(tmp: string, dbPath: string, overrides: Partial<InstallDeps> = {}, mode: { exclusive?: boolean; stillOwner?: () => boolean } = {}): Promise<InstallResult> {
  const d: InstallDeps = {
    linkSync,
    renameSync,
    existsSync,
    backup: (src, path, o) => sqlite.backup(src, path, o),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    now: Date.now,
    maxWaitMs: Number(process.env.KB_INSTALL_MAX_WAIT_MS) > 0 ? Number(process.env.KB_INSTALL_MAX_WAIT_MS) : DEFAULT_INSTALL_MAX_WAIT_MS,
    log: (l) => process.stderr.write(`${l}\n`),
    ...(Object.fromEntries(Object.entries(overrides).filter(([, v]) => v !== undefined)) as Partial<InstallDeps>),
  };
  const t0 = d.now();
  const done = (branch: InstallResult["branch"], retries: number): InstallResult => {
    const ms = Math.max(0, Math.round(d.now() - t0));
    d.log(`[kb] install=${branch} retries=${retries} ms=${ms}`);
    return { branch, retries, ms };
  };
  const quick = installByLinkOrRename(tmp, dbPath, d, !!mode.exclusive, mode.exclusive ? mode.stillOwner : undefined);
  if (quick === "unsupported") {
    removeTemp(tmp); // nothing was published; the temp is discarded
    return done("unsupported", 0);
  }
  if (quick) return done(quick, 0);
  if (mode.exclusive) {
    // exclusive: the target exists, so this build is superseded — discard it, never back it up into the existing file
    removeTemp(tmp);
    return done("exists", 0);
  }
  return done("backup", await installByBackup(tmp, dbPath, d, t0));
}

/** Hard errors before any store opens (no husk possible): an explicit `--source` dir that does not
 *  exist is a typo (D3); every configured dir absent means nothing is indexable. */
function assertIndexable(sources: AtomicIndexSource[], explicit?: boolean): void {
  if (explicit) {
    for (const s of sources) {
      if (!existsSync(s.dir)) throw new Error(`kb index: --source directory does not exist: ${s.dir}`);
    }
  }
  if (!sources.some((s) => existsSync(s.dir))) {
    throw new Error("kb index: no configured source directory exists");
  }
}

/** Legacy global gate (callers without `gate`): a stale schema version or a changed
 *  facet-config hash forces a one-time full reindex so new structures populate. */
function legacyGateStale(store: SqliteFtsStore, facetConfigHash: string | undefined): boolean {
  const ver = store.getUserVersion?.() ?? 0;
  const storedHash = store.getMeta?.("facetConfigHash") ?? null;
  return ver < SCHEMA_VERSION || (facetConfigHash != null && storedHash !== facetConfigHash);
}

/** A failure between the snapshot and the install of a SEEDED build: the seed is abandoned and the
 *  first index reruns once without it. */
class SeededBuildError extends Error {
  readonly original: unknown;
  constructor(original: unknown) {
    super(original instanceof Error ? original.message : String(original));
    this.original = original;
  }
}

type AtomicResult = IndexStats & { counts: StoreCounts };
/** `coldOnly` result when `dbPath` already exists (at the start, or published by another builder before this build's
 *  install): nothing was written to it. */
export interface ColdOnlyExists {
  status: "exists";
}

/** `coldOnly` result when the filesystem refuses hard links, so no exclusive publication exists and nothing was published:
 *  `dbPath` does NOT exist (unlike `"exists"`). Callers surface an explicit unavailable outcome; a retry cannot succeed on that
 *  filesystem. See change: context-manager-kernel (review r9 B5). */
export interface ColdOnlyUnsupported {
  status: "unsupported";
}

export async function runIndexAtomic(opts: ColdOnlyIndexOpts): Promise<AtomicResult | ColdOnlyExists | ColdOnlyUnsupported>;
export async function runIndexAtomic(opts: RunIndexAtomicOpts): Promise<AtomicResult>;
export async function runIndexAtomic(opts: RunIndexAtomicOpts & { coldOnly?: boolean }): Promise<AtomicResult | ColdOnlyExists | ColdOnlyUnsupported> {
  const { dbPath, sources } = opts;
  assertIndexable(sources, opts.explicit);

  sweepOrphanTemps(dbPath);
  const preexisting = existsSync(dbPath);
  if (preexisting && opts.coldOnly) return { status: "exists" }; // never index in place into an existing database
  if (preexisting || !opts.seed) return build(opts, preexisting, null);

  const tmp = `${dbPath}.tmp-${process.pid}`;
  const seedLog = opts.seedLog ?? ((line: string) => process.stderr.write(`${line}\n`));
  // A seed needs the per-source gate (acceptance reads its records); `force` rebuilds every file anyway.
  const prep: SeedPrep =
    opts.gate && !opts.indexOpts?.force ? prepareSeed(opts.seed, tmp, isFirstIndexLive) : { ok: false, reason: "disabled" };
  if (!prep.ok) {
    const r = await build(opts, false, null);
    seedLog(`[kb] seed-skipped=${prep.reason}`);
    return r;
  }
  try {
    return await build(opts, false, prep);
  } catch (e) {
    if (!(e instanceof SeededBuildError)) throw e;
    // build() already discarded the seeded temp; a failure of this rerun is a plain first-index failure.
    const r = await build(opts, false, null);
    seedLog("[kb] seed-skipped=snapshot-error");
    return r;
  }
}

/** Index one source, forcing it per the gate; a completed non-missing walk stamps the source. */
async function walkOne(store: SqliteFtsStore, opts: RunIndexAtomicOpts, s: AtomicIndexSource, preexisting: boolean, legacyStale: boolean, heartbeat: (() => void) | undefined): Promise<IndexStats> {
  const { indexOpts, gate } = opts;
  const force = !!indexOpts?.force || legacyStale || (!!gate && preexisting && sourceGateIsStale(store, gate, s.id));
  // A forced pass clears the source's engine record inside its first batch; `stampSource` rewrites it.
  const onFirstBatch = force && gate ? beginForcedSource(store, s.id) : undefined;
  const st = await indexSource(store, { root: s.id, dir: s.dir }, { ...indexOpts, force, heartbeat, onFirstBatch });
  // A skipped (missing) source is not stamped, so it stays due.
  if (gate && !st.missing) stampSource(store, gate, s.id);
  return st;
}

/** Walk every source into `store`; for a seeded build first accept the snapshot's matching sources
 *  and afterwards drop the ones whose walk reported them missing. Returns the totals and the roots
 *  whose seeded rows are kept. */
async function walkSources(
  store: SqliteFtsStore,
  opts: RunIndexAtomicOpts,
  preexisting: boolean,
  legacyStale: boolean,
  heartbeat: (() => void) | undefined,
  seeded: boolean,
): Promise<{ total: IndexStats; keptRoots: string[] }> {
  const { sources } = opts;
  const total: IndexStats = { scanned: 0, changed: 0, deleted: 0, chunks: 0, parseFailures: 0 };
  let keptRoots = seeded && opts.gate ? acceptSeed(store, opts.gate, sources.map((s) => s.id)) : [];
  const missing: string[] = [];
  for (const s of sources) {
    const st = await walkOne(store, opts, s, preexisting, legacyStale, heartbeat);
    if (st.missing) missing.push(s.id);
    total.scanned += st.scanned;
    total.changed += st.changed;
    total.deleted += st.deleted;
    total.chunks += st.chunks;
    total.parseFailures = (total.parseFailures ?? 0) + (st.parseFailures ?? 0);
  }
  if (seeded) {
    dropUnwalked(store, missing);
    keptRoots = keptRoots.filter((r) => !missing.includes(r));
  }
  return { total, keptRoots };
}

/** One build: in place over an existing `dbPath`, or a first index into `<dbPath>.tmp-<pid>`
 *  (seeded when `prep` is set) installed on success. */
async function build(opts: RunIndexAtomicOpts & { coldOnly?: boolean }, preexisting: boolean, prep: Extract<SeedPrep, { ok: true }> | null): Promise<AtomicResult | ColdOnlyExists | ColdOnlyUnsupported> {
  const { dbPath, sources } = opts;
  const target = preexisting ? dbPath : `${dbPath}.tmp-${process.pid}`;

  const store = new SqliteFtsStore(target);
  store.init();
  const legacyStale = preexisting && !opts.gate && legacyGateStale(store, opts.facetConfigHash);
  const heartbeat = preexisting ? undefined : makeHeartbeat(target, opts.heartbeat);
  let ok = false;
  try {
    let walked: Awaited<ReturnType<typeof walkSources>>;
    try {
      walked = await walkSources(store, opts, preexisting, legacyStale, heartbeat, prep !== null);
    } catch (e) {
      throw prep ? new SeededBuildError(e) : e;
    }
    // Read counts from the still-open store so callers never need a second
    // openStore() connection just to report them (keeps `index` off openStore).
    const counts = store.counts();
    // Stamp the schema version + facet-config hash so the gate is satisfied next open.
    stampAfterPass(store, opts);
    if (preexisting) store.close();
    else {
      store.checkpointAndClose();
      const inst = await installIndex(target, dbPath, { log: opts.log, ...opts.install }, { exclusive: !!opts.coldOnly, stillOwner: (opts as Partial<ColdOnlyIndexOpts>).stillOwner });
      if (inst.branch === "exists") {
        ok = true; // the exclusive install already removed the temp; `dbPath` is the other builder's and stays untouched
        return { status: "exists" };
      }
      if (inst.branch === "unsupported") {
        ok = true; // the exclusive install already removed the temp and published nothing
        return { status: "unsupported" };
      }
    }
    ok = true;
    if (prep && opts.seed) {
      const seedLog = opts.seedLog ?? ((line: string) => process.stderr.write(`${line}\n`));
      seedLog(`[kb] seed=${prep.main} sources=${walked.keptRoots.length}/${sources.length}`);
      copyStaleness(prep.main, prep.cwdRel, opts.seed.cwd, seedLog);
    }
    return { ...walked.total, counts };
  } finally {
    if (!ok) discardFailedRun(store, preexisting);
  }
}

function stampAfterPass(store: SqliteFtsStore, opts: RunIndexAtomicOpts): void {
  if (opts.gate) stampPass(store, opts.gate);
  else {
    store.setUserVersion?.(SCHEMA_VERSION);
    if (opts.facetConfigHash != null) store.setMeta?.("facetConfigHash", opts.facetConfigHash);
  }
}

/** Only a run that CREATED the file cleans it up (the temp — never `dbPath`, which may now be
 *  another writer's database); an existing valid DB is left in place (valid & queryable). */
function discardFailedRun(store: SqliteFtsStore, preexisting: boolean): void {
  if (preexisting) {
    try {
      store.close();
    } catch {}
  } else {
    store.closeAndUnlink();
  }
}
