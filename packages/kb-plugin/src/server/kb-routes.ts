/**
 * REST routes for the kb-plugin, mounted on the shared Fastify instance.
 * Reindex + config writes run in the dashboard-server process (NOT a pi
 * session), so a cold worktree with no live session is both indexable and
 * configurable (design §2).
 *
 *   GET  /api/kb/stats?cwd=<abs>    → { files, chunks, indexed, staleCount, indexing, jobStatus, lastError?, folderMissing, sourceCount, progress?, resolver? }  (side-effect free; `progress {root,done,total}` only while a job runs; `resolver {running,sessionId?}` only while a stale resolver runs; `staleCount` = the cached triage count, see stale-summary.ts)
 *   POST /api/kb/reindex?cwd=<abs>  → 202 { status:"running", jobId }  (non-blocking; poll /stats for completion + jobStatus:error). See change: fix-kb-index-feedback.
 *                                     | 409 { error: "folder missing" | "no sources configured" }. See change: kb-denied-folder-pin-state.

 *   POST /api/kb/reindex/cancel?cwd=<abs> → 200 { cancelled: boolean }  (operator tier; idempotent). See change: throttle-kb-reindex.
 *   GET  /api/kb/config?cwd=<abs>   → { config, origin, projectPath }
 *   PUT  /api/kb/config?cwd=<abs>   → 200 { config, origin, projectPath, reindexSkipped? } | 400 { error } | 409 { error: "folder missing" }
 *
 * Every route validates `cwd` against the host-provided known-folder set
 * (session cwds ∪ pinned dirs) BEFORE opening a store or touching disk, so an
 * untrusted `cwd` can never drive arbitrary-path indexing (design §3, §8).
 * Both sides of the match are realpath-canonicalized (pins are stored
 * symlink-resolved, a session cwd / raw query may not be), and a git worktree
 * whose MAIN repo is a known folder is admitted too — so a session-less
 * worktree that no live session or pin covers is still indexable
 * (kb-folder-slot spec). See change: fix-kb-worktree-cwd-guard.
 *
 * See change: add-kb-folder-slot.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type { CwdHoldOrigin, ServerPluginContext } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import {
  classifyRef,
  indexOptionsHash,
  isFirstIndexLive,
  type KbConfig,
  KbUntrustedSourceError,
  listTrustedSources,
  loadConfig,
  type ResolvedSource,
  recordTrust,
  resolverFor,
  revokeTrustByHash,
  type SourceConfig,
  SqliteFtsStore,
  searchOptsFromConfig,
  sourceHash,
  sourceSubject,
  validateConfig,
} from "@blackbelt-technology/pi-dashboard-kb";
import {
  type Admission,
  type AdmitCwdOptions,
  admissionAllows,
  admitCwd,
  isAllowedCwd,
  issueHeldAdmission,
  releaseAdmission,
} from "@blackbelt-technology/pi-dashboard-shared/cwd-guard.js";
import { isOutside } from "@blackbelt-technology/pi-dashboard-shared/platform/paths.js";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type {
  KbConfigPatch,
  KbReindexResult,
  KbSearchDocType,
  KbSearchResponse,
  KbSourceOutcome,
  KbSourceStatus,
  KbStats,
} from "../shared/kb-plugin-types.js";
import type { KbJobRegistry } from "./job-registry.js";
import { errMsg, type ReindexProgress } from "./reindex-core.js";
import { abortError, defaultReindexRunner, formatJobLine, outcomeOf, type ReindexRunner } from "./reindex-runner.js";
import type { ResolverTracker } from "./resolver-tracker.js";
import { driftedTargets, type StaleSummaryService } from "./stale-summary.js";

export interface KbRouteDeps {
  /** Live known-folder set for cwd validation (session cwds ∪ pinned dirs). */
  knownCwds: () => string[];
  registry: KbJobRegistry;
  /**
   * Host seam that raises the `cwd` access dialog on a user-initiated WRITE
   * (reindex / config PUT / source-trust POST). Optional: absent → plain 403.
   */
  holdCwdDenial?: ServerPluginContext["holdCwdDenial"];
  /** `admitCwd` options (the host's `onIndeterminate` logger; test seams). */
  admitOptions?: AdmitCwdOptions;
  /** Where job logs go (the per-job line, worker lifecycle, failures). Default: `fastify.log` — but the server runs
   *  Fastify with `logger:false`, so the plugin entry injects the host's logger (`ctx.logger`). */
  logger?: JobLog & { error(m: string): void };
  /** Reindex worker host. Default: the process-wide runner (`reindex-runner.ts`); tests inject a fake-worker one. */
  reindexRunner?: ReindexRunner;
  /** In-memory triage summary behind `/stats` `staleCount`. Absent → the drifted-record count, no recompute. */
  staleSummary?: StaleSummaryService;
  /** Stale-resolver tracking behind `/stats` `resolver`. Absent → no `resolver` field. */
  resolverTracker?: ResolverTracker;
}

/** Absolute project config path for a folder (mirrors kb `projectConfigPath`). */
export function projectConfigPath(cwd: string): string {
  return join(cwd, ".pi", "dashboard", "knowledge_base.json");
}

/** cwd admission is owned by the shared module so kb-plugin and mcp-client
 *  share ONE implementation. Re-exported here for the existing kb tests and the
 *  plugin_action handler that import it from this module.
 *  See change: extract-mcp-client-plugin. */
export { isAllowedCwd };

/** Send the refusal for a cwd that is missing, undecidable, or not an admitted folder
 *  (400 / 503 / 403). Callers test admission with the shared `admissionAllows`
 *  DIRECTLY, not through a wrapper, so static analysis can see the guard (see
 *  `.github/codeql/extensions/cwd-guard.model.yml`). */
export function denyCwd(reply: FastifyReply, cwd: string | undefined, admission?: Admission): void {
  if (!cwd) {
    reply.code(400).send({ error: "Missing cwd" });
    return;
  }
  // A failure to DECIDE is transient, never a refusal: the client retries with
  // backoff instead of caching "denied". See change: harden-plugin-cwd-admission.
  if (admission?.kind === "indeterminate") {
    reply.code(503).header("Retry-After", "1").send({
      error: "cwd-admission-unavailable",
      message: "cwd admission could not be decided right now",
      retryAfterMs: 1000,
    });
    return;
  }
  // Bare `{ error }` shape preserved; `reason`/`hint` are additive (design
  // D7/D18). Pin the refused directory to admit it on retry. See change:
  // add-access-grants-and-review.
  reply.code(403).send({
    error: "cwd not allowed",
    reason: "cwd is not a known session or pinned directory.",
    hint: "Pin this directory to allow it, or open a session rooted in it.",
  });
}

/** True when `cwd` is an existing directory. ANY stat failure (ENOENT, EACCES,
 *  EPERM, …) counts as missing — a folder we cannot stat is not indexable.
 *  See change: kb-denied-folder-pin-state (design D9). */
function folderExists(cwd: string): boolean {
  try {
    return statSync(cwd).isDirectory();
  } catch {
    return false;
  }
}

/** Precondition refusal of a KB write (reindex / config write). */
export type KbWritePrecondition = "folder missing" | "no sources configured";

/**
 * Shared write preflight for every entry point (REST + `plugin_action`), run
 * AFTER the cwd guard (and, for reindex, after the in-flight coalescing
 * short-circuit). Returns the refusal, or null when the write may proceed.
 * Creates nothing. See change: kb-denied-folder-pin-state (design D9).
 */
export function preflightWrite(cwd: string, opts: { needsSources: boolean }): KbWritePrecondition | null {
  if (!folderExists(cwd)) return "folder missing";
  if (opts.needsSources && loadConfig(cwd).allSourceSpecs.length === 0) return "no sources configured";
  return null;
}

/** Side-effect-free chunk/file counts: opens an EXISTING index only — no mkdir,
 *  no WAL switch, no DDL/migration. Absent, unreadable, or stale-schema index →
 *  zero counts (only a reindex creates or migrates the store). See change:
 *  kb-denied-folder-pin-state (design D8). */
function readCounts(dbAbsPath: string): { files: number; chunks: number } {
  let store: SqliteFtsStore | null = null;
  try {
    store = SqliteFtsStore.openExisting(dbAbsPath);
    if (!store) return { files: 0, chunks: 0 };
    const sc = store.hasCurrentSchema();
    if (!sc.table || !sc.current) return { files: 0, chunks: 0 };
    return store.counts();
  } catch {
    return { files: 0, chunks: 0 };
  } finally {
    store?.close();
  }
}

type SourceKind = "filesystem" | "npm" | "git" | "https";

/** Classify a saved spec (resolver choice, remote vs filesystem) without rewriting it before hashing. */
function kindOf(spec: SourceConfig): SourceKind {
  return (spec.kind ?? classifyRef(spec.ref)) as SourceKind;
}

type ResolvedSpec = { spec: SourceConfig; src: ResolvedSource & { revision?: string }; started: number };
type JobLog = { info(m: string): void; warn(m: string): void };

/** Resolve every saved spec on its own (one failure/untrusted never aborts the others); failures
 *  become outcomes, the rest are returned for indexing. */
async function resolveSpecs(cwd: string, cfg: ReturnType<typeof loadConfig>, outcomes: KbSourceOutcome[], log?: JobLog): Promise<ResolvedSpec[]> {
  const resolved: ResolvedSpec[] = [];
  for (const spec of cfg.allSourceSpecs) {
    const started = Date.now();
    try {
      const src = await resolverFor(kindOf(spec)).resolve(spec, { cwd, cacheDir: cfg.cacheDirAbs, promptTrust: async () => false });
      resolved.push({ spec, src: src as ResolvedSpec["src"], started });
    } catch (e) {
      const untrusted = e instanceof KbUntrustedSourceError;
      outcomes.push({ ref: spec.ref, status: untrusted ? "untrusted" : "error", error: errMsg(e), at: Date.now() });
      if (untrusted) log?.info(`[kb-plugin] source skipped (not trusted) ref=${spec.ref} ms=${Date.now() - started}`);
      else log?.warn(`[kb-plugin] source failed ref=${spec.ref} ms=${Date.now() - started}: ${errMsg(e)}`);
    }
  }
  return resolved;
}

/** Interval of the "folder still exists" check while a reindex runs (a vanished folder cancels the job). */
const FOLDER_WATCH_MS = 2000;

/** Resolve after `ms`, or as soon as `signal` aborts (the abortable `pollMs` wait of `reindexAll`). */
function abortableSleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise<void>((resolve) => {
    const t = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
    function done(): void {
      clearTimeout(t);
      signal?.removeEventListener("abort", done);
      resolve();
    }
  });
}

export interface ReindexAllOptions {
  /** Sleep between checks while another process builds the first index (default 1000 ms). */
  pollMs?: number;
  /** Cancels the job: checked around `resolveSpecs`, ends the first-index wait at once, stops the worker. */
  signal?: AbortSignal;
  /** Receives a batch-commit progress report (coalesced by the worker). */
  onProgress?: (p: ReindexProgress) => void;
  /** Worker host (default: the process-wide runner). */
  runner?: ReindexRunner;
  /** Called when the folder vanishes mid-run; the registry caller cancels the job (settles idle, no `lastError`). */
  onFolderGone?: () => void;
}

/**
 * Index every saved source spec (`cfg.allSourceSpecs`), each resolved on its own
 * so one failing source never aborts the others (`resolveAll` aborts on the
 * first throw). Untrusted remote sources are skipped, not fatal; a failed or
 * skipped source keeps its previously indexed chunks (`indexSource` only sweeps
 * a root it actually walked) and its schema/options gate record, so it stays due.
 * `promptTrust` is trust-store only: the server can never grant trust during a walk.
 *
 * Creation discipline (change: fix-kb-index-integrity, D2): this job never opens an absent
 * database in place. While another process builds the first index it waits (the job stays
 * `running`); otherwise it builds through the atomic first-index path (temp file → no-clobber
 * install). An existing database is indexed in place, force-reindexing exactly the sources
 * whose gate record is absent or stale.
 *
 * The resolve and the first-index wait stay on the main thread; the indexing itself
 * (`reindex-core.ts`) runs in the reindex worker via the runner. See change: throttle-kb-reindex.
 */
export async function reindexAll(cwd: string, log?: JobLog, opts: ReindexAllOptions = {}): Promise<KbReindexResult> {
  const t0 = Date.now();
  const handedToRunner = { value: false };
  try {
    return await reindexAllSteps(cwd, log, opts, handedToRunner);
  } catch (e) {
    // The runner logs the job's line once it has the job; a job that ends before that (cancelled while
    // resolving or waiting on another process's first index, folder gone) still gets exactly one.
    if (!handedToRunner.value) {
      log?.info(formatJobLine({ mode: "inprocess", sources: 0, files: 0, chunks: 0, wallMs: Date.now() - t0, lagMs: 0, outcome: outcomeOf(e), cwd }));
    }
    throw e;
  }
}

async function reindexAllSteps(cwd: string, log: JobLog | undefined, opts: ReindexAllOptions, handedToRunner: { value: boolean }): Promise<KbReindexResult> {
  const { signal } = opts;
  const throwIfAborted = (): void => {
    if (signal?.aborted) throw abortError();
  };
  // A vanished folder: when a registry caller wired `onFolderGone`, cancel the job (it restores the pre-start
  // state) instead of recording a failed one; callers without it (direct use) get the "folder missing" error.
  const folderGone = (): never => {
    if (!opts.onFolderGone) throw new Error("folder missing");
    opts.onFolderGone();
    throw abortError();
  };
  // TOCTOU re-check: the folder may vanish between preflight and the walk; the
  // creating open below would resurrect it (design D9).
  if (!folderExists(cwd)) folderGone();
  throwIfAborted();
  // Watch from here on, so a removal during the (unabortable) resolve or the first-index wait is seen too.
  const watch = opts.onFolderGone
    ? setInterval(() => {
        if (!folderExists(cwd)) opts.onFolderGone?.();
      }, FOLDER_WATCH_MS)
    : undefined;
  watch?.unref();
  try {
    const cfg = loadConfig(cwd);
    const outcomes: KbSourceOutcome[] = [];
    const resolved = await resolveSpecs(cwd, cfg, outcomes, log);
    throwIfAborted();
    // Another process is building the first index: wait for it rather than create the database.
    while (!existsSync(cfg.dbAbsPath) && isFirstIndexLive(cfg.dbAbsPath)) {
      await abortableSleep(opts.pollMs ?? 1000, signal);
      throwIfAborted();
    }
    // The wait can be long: re-check so a folder removed meanwhile is not resurrected by the build (design D9).
    if (!folderExists(cwd)) folderGone();
    throwIfAborted();
    handedToRunner.value = true;
    const result = await (opts.runner ?? defaultReindexRunner()).run(
      {
        cwd,
        dbPath: cfg.dbAbsPath,
        mode: existsSync(cfg.dbAbsPath) ? "in-place" : "first",
        gate: indexOptionsHash(cfg),
        sources: resolved.map((x) => ({ ref: x.spec.ref, kind: kindOf(x.spec), id: x.src.id, dir: x.src.dir, ...(x.src.revision ? { revision: x.src.revision } : {}), started: x.started })),
      },
      { log, signal, onProgress: opts.onProgress },
    );
    return { ...result, outcomes: [...outcomes, ...(result.outcomes ?? [])] };
  } finally {
    if (watch) clearInterval(watch);
  }
}

/** Start (or coalesce onto) the registry job that reindexes `cwd`: wires the registry's cancel signal and progress sink,
 *  and a vanished folder cancels the job. The single start path for the REST route, the config-save chain and `plugin_action`. */
export function startReindexJob(registry: KbJobRegistry, cwd: string, log: JobLog, runner?: ReindexRunner) {
  return registry.start(cwd, (ctx) => reindexAll(cwd, log, { signal: ctx.signal, onProgress: ctx.progress, runner, onFolderGone: () => registry.cancel(cwd) }));
}

/** Atomic project-config write (tmp + rename), creating parent dirs. */
export function writeProjectConfig(cwd: string, obj: Partial<KbConfig>): string {
  const path = projectConfigPath(cwd);
  // The authoritative TOCTOU guard: IMMEDIATELY before the recursive mkdir, which
  // would otherwise recreate a removed folder (design D9).
  if (!folderExists(cwd)) throw new Error("folder missing");
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(obj, null, 2)}\n`, "utf8");
  renameSync(tmp, path);
  return path;
}

type PutResult = { ok: true; projectPath: string } | { ok: false; code: number; error: string };

/** `writeProjectConfig` mapped to a `PutResult`: a vanished folder is the 409, anything else rethrows. */
function persistProjectConfig(cwd: string, merged: Partial<KbConfig>): PutResult {
  try {
    return { ok: true, projectPath: writeProjectConfig(cwd, merged) };
  } catch (e) {
    if (e instanceof Error && e.message === "folder missing") return { ok: false, code: 409, error: "folder missing" };
    throw e;
  }
}

/**
 * Merge the edited path fields over the current on-disk project file (so
 * untouched fields round-trip unchanged; empty file for a worktree bootstrap),
 * validate the shape, then atomically persist the SPARSE merged object (never
 * the DEFAULTS-filled validation output). Returns a discriminated result; the
 * route maps it to a status code. Writes nothing on a validation failure.
 */
function applyConfigPatch(cwd: string, body: KbConfigPatch): PutResult {
  const path = projectConfigPath(cwd);
  let current: Partial<KbConfig> = {};
  if (existsSync(path)) {
    try {
      current = JSON.parse(readFileSync(path, "utf8")) as Partial<KbConfig>;
    } catch (e) {
      return { ok: false, code: 400, error: `existing config is not valid JSON: ${e instanceof Error ? e.message : String(e)}` };
    }
  }
  const merged: Partial<KbConfig> = { ...current };
  if (body.sources !== undefined) merged.sources = body.sources;
  if (body.include !== undefined) merged.include = body.include;
  if (body.exclude !== undefined) merged.exclude = body.exclude;
  if (body.dbPath !== undefined) merged.dbPath = body.dbPath;

  try {
    validateConfig(merged, "project");
  } catch (e) {
    return { ok: false, code: 400, error: e instanceof Error ? e.message : String(e) };
  }
  return persistProjectConfig(cwd, merged);
}

type GrantResult =
  | { ok: true; hash: string; subject: string }
  | { ok: false; code: 400 | 404 | 409 | 500; error: string };

/**
 * Grant TOFU trust to ONE saved remote source, identified by exact `ref` in the
 * folder's EFFECTIVE saved config (project merged over global — the list reindex
 * walks). The recorded spec is the saved object, never request data, so grant and
 * reindex hash identically. Trust is global; the cwd guard only limits which
 * folder's config may be granted from.
 */
function grantSourceTrust(cwd: string, ref: string): GrantResult {
  const matches = loadConfig(cwd).allSourceSpecs.filter((s) => s.ref === ref);
  if (matches.length === 0) return { ok: false, code: 404, error: `no saved source with ref ${ref}` };
  if (matches.length > 1) return { ok: false, code: 409, error: `more than one saved source has ref ${ref}; resolve the duplicate first` };
  const spec = matches[0];
  if (kindOf(spec) === "filesystem") return { ok: false, code: 400, error: "filesystem sources do not need trust" };
  if (!recordTrust(spec)) return { ok: false, code: 500, error: "could not persist the trust record" };
  return { ok: true, hash: sourceHash(spec), subject: sourceSubject(spec) };
}

type PatchTrustResult =
  | { ok: true; projectPath: string; untrustedRefs: string[] }
  | { ok: false; code: number; error: string };

/**
 * Shared core of `PUT /api/kb/config` and the `config.set` plugin action: apply
 * the patch, and only after a VALID write grant `trustRefs`. Refs that cannot be
 * granted (unmatched, ambiguous, filesystem, persist failure) are returned as
 * `untrustedRefs` so no surface ever claims a grant that did not happen.
 */
export function applyConfigPatchAndTrust(cwd: string, body: KbConfigPatch): PatchTrustResult {
  const result = applyConfigPatch(cwd, body);
  if (!result.ok) return result;
  const refs = Array.isArray(body.trustRefs) ? body.trustRefs.filter((r): r is string => typeof r === "string") : [];
  const untrustedRefs = refs.filter((ref) => !grantSourceTrust(cwd, ref).ok);
  return { ok: true, projectPath: result.projectPath, untrustedRefs };
}

const SEARCH_DOC_TYPES: readonly KbSearchDocType[] = ["doc", "agents", "source-md"];
const MAX_QUERY_CHARS = 512;

type SearchQuery = { q: string; docType?: KbSearchDocType; limit: number } | { error: string };

/** Validate `GET /api/kb/search` inputs: q 1-512 chars, docType in the lane set, limit clamped to [1,50] (default 10). */
function parseSearchQuery(query: { q?: string; limit?: string; docType?: string }): SearchQuery {
  const q = (query.q ?? "").trim();
  if (q.length < 1 || q.length > MAX_QUERY_CHARS) return { error: `q must be 1-${MAX_QUERY_CHARS} characters` };
  const docType = query.docType === "" ? undefined : query.docType; // an empty lane means "all lanes"
  if (docType !== undefined && !SEARCH_DOC_TYPES.includes(docType as KbSearchDocType)) {
    return { error: `docType must be one of ${SEARCH_DOC_TYPES.join(", ")}` };
  }
  // Whole-string integer only: "1junk" / "abc" fall back to the default rather than being half-parsed.
  const limit = /^\d+$/.test(query.limit ?? "") ? Math.min(50, Math.max(1, Number(query.limit))) : 10;
  return { q, limit, ...(docType ? { docType: docType as KbSearchDocType } : {}) };
}

/** Lexical `outside` label for a filesystem ref (same shared helper the client uses). */
function refIsOutside(cwd: string, ref: string): boolean {
  return isOutside(cwd, isAbsolute(ref) ? ref : resolve(cwd, ref));
}

/**
 * Decide admission for a request `cwd` (async, tri-state). On a user-initiated
 * WRITE (`holdOrigin` set) a refusal may raise the host's `cwd` access dialog; a
 * read never does. Returns the final `Admission`; the route branches on
 * `admissionAllows` and answers via `denyCwd`.
 */
export async function admitKbCwd(
  deps: Pick<KbRouteDeps, "knownCwds" | "holdCwdDenial" | "admitOptions">,
  req: FastifyRequest,
  reply: FastifyReply,
  cwd: string | undefined,
  holdOrigin?: CwdHoldOrigin,
): Promise<Admission> {
  if (typeof cwd !== "string" || cwd.length === 0) return { kind: "refuse" };
  const admission = await admitCwd(cwd, deps.knownCwds, deps.admitOptions);
  if (admission.kind !== "refuse" || !holdOrigin || !deps.holdCwdDenial) return endWithRequest(reply, admission);
  const decision = await deps.holdCwdDenial(req, reply, { cwd, origin: holdOrigin });
  if (decision.kind === "indeterminate") return { kind: "indeterminate", failedProbes: [], elapsedMs: 0 };
  // The host returns a decision, never a token: mint our own, bound to this cwd.
  return endWithRequest(reply, issueHeldAdmission(decision, cwd));
}

/** kb routes hand no token downstream, but a token must still not outlive its request. */
function endWithRequest<A extends Admission | { kind: "refuse" }>(reply: FastifyReply, admission: A): A {
  if (admission.kind === "admit") {
    const { token } = admission as Extract<Admission, { kind: "admit" }>;
    reply.raw.once("close", () => releaseAdmission(token));
  }
  return admission;
}

export function mountKbRoutes(fastify: FastifyInstance, deps: KbRouteDeps): void {
  const { registry } = deps;
  const log = deps.logger ?? fastify.log;
  // Server shutdown: terminate a running reindex worker at once — no grace wait (kb-plugin-index-jobs spec).
  fastify.addHook("onClose", async () => {
    await (deps.reindexRunner ?? defaultReindexRunner()).shutdown();
  });

  // ── GET stats ──────────────────────────────────────────────────
  fastify.get<{ Querystring: { cwd?: string } }>("/api/kb/stats", async (req, reply) => {
    const { cwd } = req.query;
    const admission = await admitKbCwd(deps, req, reply, cwd);
    if (!admissionAllows(admission, cwd)) {
      denyCwd(reply, cwd, admission);
      return;
    }
    // Side-effect free (design D8/D10): a removed folder reports `folderMissing`
    // and is never opened; an existing one is read through `openExisting` only.
    const folderMissing = !folderExists(cwd);
    const cfg = loadConfig(cwd);
    const counts = folderMissing ? { files: 0, chunks: 0 } : readCounts(cfg.dbAbsPath);
    const job = registry.get(cwd);
    const running = registry.isRunning(cwd);
    const progress = running ? registry.progressFor(cwd) : undefined;
    // Keyed by the canonical folder admission derived, so every alias of a folder shares one cache.
    const canon = admission.kind === "admit" ? admission.token.canonCwd : cwd;
    const resolver = deps.resolverTracker?.runningFor(canon);
    const stats: KbStats = {
      files: counts.files,
      chunks: counts.chunks,
      indexed: counts.chunks > 0,
      staleCount: folderMissing ? 0 : deps.staleSummary ? deps.staleSummary.staleCount(canon) : driftedTargets(cwd).length,
      folderMissing,
      sourceCount: folderMissing ? 0 : cfg.allSourceSpecs.length,
      indexing: running,
      jobStatus: registry.statusFor(cwd),
      ...(!running && job?.status === "error" && job.error ? { lastError: job.error } : {}),
      ...(progress ? { progress } : {}),
      ...(resolver ? { resolver: { running: true, ...(resolver.sessionId ? { sessionId: resolver.sessionId } : {}) } } : {}),
    };
    return stats;
  });

  // ── POST reindex ───────────────────────────────────────────────
  // NON-BLOCKING: register the job and respond `202 { status:"running" }`
  // immediately. The walk runs to completion in-process; the row polls `/stats`
  // for `indexing` + completion. A blocking `await` here hid the entire walk
  // behind one request, so the client never observed `indexing:true` → no
  // spinner. A failed walk is retained by the registry and surfaces via `/stats`
  // (`jobStatus:"error"`, `lastError`), never a `500` body. See change:
  // fix-kb-index-feedback.
  fastify.post<{ Querystring: { cwd?: string } }>("/api/kb/reindex", async (req, reply) => {
    const { cwd } = req.query;
    const admission = await admitKbCwd(deps, req, reply, cwd, "kb:reindex");
    if (!admissionAllows(admission, cwd)) {
      denyCwd(reply, cwd, admission);
      return;
    }
    // A job that is cancelling does not coalesce: the request queues behind it (registry.start), never dropped.
    if (!registry.willCoalesce(cwd)) {
      // Preflight AFTER coalescing: an in-flight job still answers 202 (design D9).
      const refused = preflightWrite(cwd, { needsSources: true });
      if (refused) {
        reply.code(409);
        return { error: refused };
      }
      const { promise } = startReindexJob(registry, cwd, log, deps.reindexRunner);
      // Attach the catch SYNCHRONOUSLY so the detached tail promise is never an
      // unhandled rejection. Use the app-level `log` (not `req.log`): the request is
      // already finalized by the time the walk settles.
      promise.catch((err) => {
        if (outcomeOf(err) === "cancelled") return; // the registry restored the pre-start state: not a failure
        log.error(`[kb-plugin] reindex failed for ${cwd}: ${err instanceof Error ? err.message : String(err)}`);
      });
    }
    reply.code(202);
    return { status: "running" as const, jobId: registry.jobId(cwd) ?? "kb" };
  });

  // ── POST reindex/cancel ────────────────────────────────────────
  // Same cwd admission as `/reindex` (no access dialog: a job can only be running for an admitted folder).
  // Asks the running job to stop and answers at once; the job settles later (still `running` in /stats
  // until then). Idempotent: a repeat during the grace period is `cancelled:true` with no second stop.
  fastify.post<{ Querystring: { cwd?: string } }>("/api/kb/reindex/cancel", async (req, reply) => {
    const { cwd } = req.query;
    const admission = await admitKbCwd(deps, req, reply, cwd);
    if (!admissionAllows(admission, cwd)) {
      denyCwd(reply, cwd, admission);
      return;
    }
    return { cancelled: registry.cancel(cwd) };
  });

  // ── GET config ─────────────────────────────────────────────────
  fastify.get<{ Querystring: { cwd?: string } }>("/api/kb/config", async (req, reply) => {
    const { cwd } = req.query;
    const admission = await admitKbCwd(deps, req, reply, cwd);
    if (!admissionAllows(admission, cwd)) {
      denyCwd(reply, cwd, admission);
      return;
    }
    const cfg = loadConfig(cwd);
    return { config: cfg as KbConfig, origin: cfg.origin, projectPath: projectConfigPath(cwd) };
  });

  // ── DELETE /api/kb/source-trust ────────────────────────────────
  // Revoke a remote KB source's TOFU trust. Lives in the kb-plugin, not the
  // dashboard server, because this package owns the kb trust module and its
  // store format — the Access surface revokes a store through its OWNER's write
  // path rather than rewriting the file behind it (design D6).
  // See change: add-access-grants-and-review (tasks 6.2, 7.5).
  fastify.delete<{ Body: { hash?: string } }>("/api/kb/source-trust", async (req, reply) => {
    const { hash } = (req.body ?? {}) as { hash?: string };
    if (!hash || typeof hash !== "string") {
      reply.code(400);
      return { error: "hash is required" };
    }
    const removed = revokeTrustByHash(hash);
    if (!removed) {
      reply.code(404);
      return { success: false, error: "no such source trust entry" };
    }
    return { success: true };
  });

  // ── GET search ─────────────────────────────────────────────────
  // Read-only test search over the SAVED index. Existing-only store open (no
  // init/migrate/mkdir), never reindexes, no verdict enrichment (sync fs/git on
  // the event loop). `store.search` is sync but user-initiated, bounded by q/limit.
  fastify.get<{ Querystring: { cwd?: string; q?: string; limit?: string; docType?: string } }>("/api/kb/search", async (req, reply) => {
    const { cwd } = req.query;
    const admission = await admitKbCwd(deps, req, reply, cwd);
    if (!admissionAllows(admission, cwd)) {
      denyCwd(reply, cwd, admission);
      return;
    }
    const parsed = parseSearchQuery(req.query);
    if ("error" in parsed) {
      reply.code(400);
      return { error: parsed.error };
    }
    const { q, docType, limit } = parsed;

    const started = Date.now();
    const cfg = loadConfig(cwd);
    let store: SqliteFtsStore | null = null;
    try {
      store = SqliteFtsStore.openExisting(cfg.dbAbsPath);
      if (!store) return { hits: [], tookMs: Date.now() - started } satisfies KbSearchResponse;
      const schema = store.hasCurrentSchema();
      if (!schema.table) return { hits: [], tookMs: Date.now() - started } satisfies KbSearchResponse;
      if (!schema.current) return { hits: [], tookMs: Date.now() - started, needsReindex: true as const } satisfies KbSearchResponse;
      // Every saved spec feeds rootPriority (narrow config ResolvedSource: id+priority only).
      const sources = cfg.allSourceSpecs.map((s) => ({ id: s.ref, dir: "", priority: s.priority ?? 0 }));
      const opts = { ...searchOptsFromConfig(cfg, { sources }), limit, ...(docType ? { docType } : {}) };
      const hits = store.search(q, opts).map((h) => ({
        root: h.root,
        path: h.path,
        headingPath: h.headingPath,
        chunkId: h.chunkId,
        snippet: h.snippet,
        score: h.score,
        docType: h.docType,
        ...(h.suppressedSections ? { suppressedSections: h.suppressedSections } : {}),
      }));
      return { hits, tookMs: Date.now() - started } satisfies KbSearchResponse;
    } catch (e) {
      log.error(`[kb-plugin] search failed for ${cwd}: ${errMsg(e)}`);
      reply.code(500);
      return { error: errMsg(e) };
    } finally {
      store?.close();
    }
  });

  // ── GET sources ────────────────────────────────────────────────
  // Per-source status. NOT folded into /stats (polled every second, shared with
  // the sidebar row). Never creates the db; `files` is a cheap GROUP BY on the
  // (root,path) PK — no per-root FTS scan.
  fastify.get<{ Querystring: { cwd?: string } }>("/api/kb/sources", async (req, reply) => {
    const { cwd } = req.query;
    const admission = await admitKbCwd(deps, req, reply, cwd);
    if (!admissionAllows(admission, cwd)) {
      denyCwd(reply, cwd, admission);
      return;
    }
    const cfg = loadConfig(cwd);
    let files: Record<string, number> = {};
    let store: SqliteFtsStore | null = null;
    try {
      store = SqliteFtsStore.openExisting(cfg.dbAbsPath);
      if (store) files = store.filesByRoot();
    } catch (e) {
      log.warn(`[kb-plugin] sources count failed for ${cwd}: ${errMsg(e)}`);
    } finally {
      store?.close();
    }
    const trustedHashes = new Set(listTrustedSources().map((t) => t.hash));
    const outcomes = new Map(registry.outcomesFor(cwd).map((o) => [o.ref, o]));
    const sources: KbSourceStatus[] = cfg.allSourceSpecs.map((spec) => {
      const kind = kindOf(spec);
      const o = outcomes.get(spec.ref);
      return {
        ref: spec.ref,
        kind,
        files: files[spec.ref] ?? 0,
        trusted: kind === "filesystem" ? null : trustedHashes.has(sourceHash(spec)),
        outside: kind === "filesystem" && refIsOutside(cwd, spec.ref),
        ...(o ? { lastStatus: o.status, lastAt: o.at } : {}),
        ...(o?.error ? { lastError: o.error } : {}),
        ...(o?.revision ? { revision: o.revision } : {}),
      };
    });
    return { sources };
  });

  // ── POST /api/kb/source-trust ──────────────────────────────────
  // Grant (consent made in the dashboard dialog). Keyed by `ref` against the
  // SAVED effective config only; see grantSourceTrust.
  fastify.post<{ Querystring: { cwd?: string }; Body: { ref?: string } }>("/api/kb/source-trust", async (req, reply) => {
    const { cwd } = req.query;
    const admission = await admitKbCwd(deps, req, reply, cwd, "kb:trust");
    if (!admissionAllows(admission, cwd)) {
      denyCwd(reply, cwd, admission);
      return;
    }
    const ref = req.body?.ref;
    if (typeof ref !== "string" || ref.length === 0) {
      reply.code(400);
      return { error: "ref is required" };
    }
    const g = grantSourceTrust(cwd, ref);
    if (!g.ok) {
      reply.code(g.code);
      return { error: g.error };
    }
    return { hash: g.hash, subject: g.subject };
  });

  // ── PUT config ─────────────────────────────────────────────────
  fastify.put<{ Querystring: { cwd?: string }; Body: KbConfigPatch }>("/api/kb/config", async (req, reply) => {
    const { cwd } = req.query;
    const admission = await admitKbCwd(deps, req, reply, cwd, "kb:config");
    if (!admissionAllows(admission, cwd)) {
      denyCwd(reply, cwd, admission);
      return;
    }
    const body = (req.body ?? {}) as KbConfigPatch;

    const result = applyConfigPatchAndTrust(cwd, body);
    if (!result.ok) {
      reply.code(result.code);
      return { error: result.error };
    }
    // Chained reindex honours the same preconditions, re-checked AFTER the patch
    // is written; a refusal keeps the save and reports `reindexSkipped` (design D9).
    let reindexSkipped: KbWritePrecondition | null = null;
    if (body.reindex) {
      // Evaluated even while a job runs so the response contract holds.
      reindexSkipped = preflightWrite(cwd, { needsSources: true });
      // Fire-and-forget: the row polls `/stats` for completion.
      if (!reindexSkipped && !registry.willCoalesce(cwd)) {
        startReindexJob(registry, cwd, log, deps.reindexRunner).promise.catch(() => {});
      }
    }
    const cfg = loadConfig(cwd);
    return {
      config: cfg as KbConfig,
      origin: cfg.origin,
      projectPath: result.projectPath,
      ...(reindexSkipped ? { reindexSkipped } : {}),
      ...(result.untrustedRefs.length > 0 ? { untrustedRefs: result.untrustedRefs } : {}),
    };
  });
}
