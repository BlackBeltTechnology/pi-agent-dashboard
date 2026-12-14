/**
 * REST routes for the codegraph-plugin, mounted on the shared Fastify instance. TWO scopes (design D8/D9):
 *
 *   GLOBAL (cwd-less — the binary ladder is a HOST fact, the same answer for every folder):
 *     GET  /api/codegraph/binary[?refresh=1]  → CodegraphBinaryState  (`refresh=1` forgets the cached ladder result: Re-probe)
 *     POST /api/codegraph/binary/install      → 200 { binary } | 409 { error: <install failure code>, detail }
 *
 *   FOLDER (PER-WORKTREE — `?cwd=<abs>`, admitted exactly like kb-plugin: host known-folder set, tri-state):
 *     GET  /api/codegraph/status?cwd=         → CodegraphStatus (index facts + job state; no binary facts)
 *     POST /api/codegraph/init?cwd=           → 202 { status:"running", jobId, kind } | 409 { error: "binary-unavailable" | "folder-missing" }
 *     POST /api/codegraph/sync?cwd=           → same ack (incremental)
 *     POST /api/codegraph/index?cwd=          → same ack (force reindex)
 *     GET  /api/codegraph/config?cwd=         → 200 { exists, exclude, include, deprioritize } | 422 { error } (unusable file)
 *     GET  /api/codegraph/config/preset?cwd=  → 200 { id, label, exclude, include, deprioritize } (marker-based; PUT-able unchanged)
 *     POST /api/codegraph/config/scan?cwd=    → 200 { rows, total, truncated, source } | 400 { error: "invalid", issues }   (body: the lists)
 *     PUT  /api/codegraph/config?cwd=         → 200 { saved, created, rebuildMustWait, lockHolder? } | 400 | 403 | 409 exists | 422 | 500
 *                                               (writes the file ONLY — never starts a job; start the index with POST init)
 *
 * All spawning goes through the injected driver (it owns binary resolution, argv-only spawns and per-cwd writer
 * serialization); this module never touches `node:child_process`. Long runs are jobs in the registry — the client
 * polls `/status`. Errors are lowercase machine codes. Registered inside an ENCAPSULATED, rate-limited scope
 * (CodeQL js/missing-rate-limiting).
 *
 * See change: add-codegraph-code-plane (tasks 5.1, 5.2, 6.5); codegraph-project-config-wizard (tasks 2.2, 2.2a).
 */
import { statSync } from "node:fs";
import {
  type ConfigEdit,
  type Driver,
  type IndexStatus,
  inspectLock,
  latestFailure,
  latestSuccessAt,
  type ReadConfigResult,
  type RecordEntry,
  type ResolveOutcome,
  readConfig,
  readRecord,
  resolvePreset,
  scanProject,
  type WriteConfigResult,
  writeConfig,
} from "@blackbelt-technology/pi-dashboard-codegraph-driver";
import { type Admission, type AdmitCwdOptions, admissionAllows, admitCwd, releaseAdmission } from "@blackbelt-technology/pi-dashboard-shared/cwd-guard.js";
import rateLimit from "@fastify/rate-limit";
import type { FastifyInstance, FastifyReply } from "fastify";
import type {
  CodegraphBinaryState,
  CodegraphConfigError,
  CodegraphConfigResponse,
  CodegraphConfigSaveResponse,
  CodegraphIndexSummary,
  CodegraphInstallResponse,
  CodegraphJobAck,
  CodegraphJobKind,
  CodegraphLastFailure,
  CodegraphLockHolder,
  CodegraphPresetResponse,
  CodegraphScanResponse,
  CodegraphStatus,
} from "../shared/codegraph-plugin-types.js";
import type { CodegraphJobRegistry, JobState } from "./job-registry.js";

export interface CodegraphRouteDeps {
  driver: Driver;
  /** Live known-folder set for cwd validation (session cwds ∪ pinned dirs). */
  knownCwds: () => string[];
  registry: CodegraphJobRegistry;
  /** `admitCwd` options (the host's `onIndeterminate` logger; test seams). */
  admitOptions?: AdmitCwdOptions;
  logger?: { error(m: string): void };
}

/** Project the driver's resolve outcome to the wire shape (never leaks spawn internals like `command`/`prefixArgs`). */
function toBinaryState(outcome: ResolveOutcome): CodegraphBinaryState {
  if (outcome.kind === "ok") {
    const { path, rung, version } = outcome.binary;
    return { available: true, path, rung, version, rejected: outcome.rejected };
  }
  return { available: false, reason: outcome.reason, installHint: outcome.installHint, rejected: outcome.rejected };
}

function toIndexSummary(s: IndexStatus): CodegraphIndexSummary {
  return {
    initialized: s.initialized,
    ready: s.ready,
    rebuildInProgress: s.rebuildInProgress,
    fileCount: s.fileCount,
    nodeCount: s.nodeCount,
    lastIndexed: s.lastIndexed,
    pending: s.pending,
    pendingTotal: s.pendingTotal,
    languages: s.languages,
  };
}

/** True when `cwd` is an existing directory (any stat failure counts as missing). */
function folderExists(cwd: string): boolean {
  try {
    return statSync(cwd).isDirectory();
  } catch {
    return false;
  }
}

/** Send the refusal for a cwd that is missing, undecidable, or not an admitted folder (400 / 503 / 403). */
function denyCwd(reply: FastifyReply, cwd: string | undefined, admission?: Admission): void {
  if (!cwd) {
    reply.code(400).send({ error: "missing-cwd" });
    return;
  }
  // A failure to DECIDE is transient, never a refusal: the client retries with backoff.
  if (admission?.kind === "indeterminate") {
    reply.code(503).header("Retry-After", "1").send({
      error: "cwd-admission-unavailable",
      retryAfterMs: 1000,
    });
    return;
  }
  reply.code(403).send({ error: "cwd-not-allowed" });
}

/** Decide admission for a request `cwd`; the admission token must not outlive its request. */
async function admit(deps: CodegraphRouteDeps, reply: FastifyReply, cwd: string | undefined): Promise<Admission> {
  if (typeof cwd !== "string" || cwd.length === 0) return { kind: "refuse" };
  const admission = await admitCwd(cwd, deps.knownCwds, deps.admitOptions);
  if (admission.kind === "admit") {
    const { token } = admission as Extract<Admission, { kind: "admit" }>;
    reply.raw.once("close", () => releaseAdmission(token));
  }
  return admission;
}

const JOB_KINDS: ReadonlyArray<{ kind: CodegraphJobKind; path: string }> = [
  { kind: "init", path: "/api/codegraph/init" },
  { kind: "sync", path: "/api/codegraph/sync" },
  { kind: "index", path: "/api/codegraph/index" },
];

type InstallOutcome = { ok: true; binary: CodegraphBinaryState } | { ok: false; error: string; detail: string };

/** `npm install -g` via the driver, then invalidate + re-probe so the state returned is never a stale pre-install answer. */
async function runInstall(driver: Driver): Promise<InstallOutcome> {
  const result = await driver.install();
  if (!result.ok) return { ok: false, error: result.reason, detail: result.detail };
  driver.invalidate();
  const outcome = await driver.resolve();
  if (outcome.kind !== "ok") return { ok: false, error: "binary-not-found-after-install", detail: outcome.reason };
  return { ok: true, binary: toBinaryState(outcome) };
}

/** The job half of a folder's status (registry only — no I/O). */
function jobFields(registry: CodegraphJobRegistry, cwd: string) {
  const job = registry.get(cwd);
  const running = registry.isRunning(cwd);
  const failed = !running && job?.status === "error" && job.error;
  return {
    indexing: running,
    jobStatus: registry.statusFor(cwd),
    ...(job ? { jobKind: job.kind } : {}),
    ...(failed ? { lastError: job.error, ...(job.detail ? { lastErrorDetail: job.detail } : {}) } : {}),
  };
}

/** The LIVE lock holder in the folder's own CodeGraph directory (a stale or absent lock is not a holder). */
function liveLockHolder(cwd: string): CodegraphLockHolder | undefined {
  const lock = inspectLock(cwd);
  if (lock.state !== "live") return undefined;
  return { kind: lock.holder, ...(lock.pid !== undefined ? { pid: lock.pid } : {}) };
}

/** The config + lock half of a folder's status (cheap, local reads only; never spawns). */
async function configFields(cwd: string): Promise<{ hasConfig: boolean; lockHolder?: CodegraphLockHolder }> {
  const [config, lockHolder] = await Promise.all([readConfig(cwd), Promise.resolve(liveLockHolder(cwd))]);
  return { hasConfig: config.kind !== "missing", ...(lockHolder ? { lockHolder } : {}) };
}

/** The latest CURRENT failure from the shared record (any process) as the wire shape; absent once a success or `lastIndexed` is newer. */
function failureFields(entries: RecordEntry[], lastIndexed: string | null): { lastFailure?: CodegraphLastFailure } {
  const f = latestFailure(entries, lastIndexed);
  if (!f) return {};
  const { at, op, code, exitCode, stderr, reason } = f;
  return { lastFailure: { at, ...(op ? { op } : {}), ...(code ? { code } : {}), ...(exitCode !== undefined ? { exitCode } : {}), ...(stderr ? { stderr } : {}), ...(reason ? { reason } : {}) } };
}

async function buildStatus(deps: CodegraphRouteDeps, cwd: string): Promise<CodegraphStatus> {
  // Side-effect free: a removed folder is reported, never spawned against.
  if (!folderExists(cwd)) return { ...jobFields(deps.registry, cwd), folderMissing: true, index: null };
  const extra = await configFields(cwd);
  const status = await deps.driver.status(cwd);
  // A build that succeeded in another process (newer `success` record entry or `lastIndexed`) clears the registry's stale in-memory error.
  const lastIndexed = status.kind === "ok" ? status.value.lastIndexed : null;
  const entries = readRecord(cwd);
  deps.registry.reconcile(cwd, latestSuccessAt(entries), lastIndexed);
  const base = { ...jobFields(deps.registry, cwd), ...failureFields(entries, lastIndexed) };
  if (status.kind === "ok") return { ...base, ...extra, folderMissing: false, index: toIndexSummary(status.value) };
  return { ...base, ...extra, folderMissing: false, index: null, indexError: status.kind === "unavailable" ? "unavailable" : status.code };
}

/** Preconditions for starting a job; a job already running coalesces (202) before any precondition, like kb. */
async function jobPrecondition(deps: CodegraphRouteDeps, cwd: string): Promise<"folder-missing" | "binary-unavailable" | undefined> {
  if (deps.registry.isRunning(cwd)) return undefined;
  if (!folderExists(cwd)) return "folder-missing";
  return (await deps.driver.resolve()).kind === "ok" ? undefined : "binary-unavailable";
}

/**
 * Log a failed job that the driver did NOT already log: a driver writer failure is logged once by its `onFailure`
 * (server/index.ts), so only the registry's own codes (`binary-unavailable`, `job-failed`) are logged here.
 */
function logJobFailure(deps: CodegraphRouteDeps, cwd: string, kind: CodegraphJobKind, state: JobState): void {
  if (state.status === "error" && (state.error === "binary-unavailable" || state.error === "job-failed")) deps.logger?.error(`[codegraph-plugin] ${kind} failed for ${cwd}: ${state.error}`);
}

function startJob(deps: CodegraphRouteDeps, cwd: string, kind: CodegraphJobKind): CodegraphJobAck {
  const { registry, driver } = deps;
  if (!registry.isRunning(cwd)) {
    // `start`'s promise never rejects; the continuation only records a failed job in the log.
    void registry.start(cwd, kind, () => driver[kind](cwd)).promise.then((state) => logJobFailure(deps, cwd, kind, state));
  }
  return { status: "running", jobId: registry.jobId(cwd) ?? "codegraph", kind: registry.get(cwd)?.kind ?? kind };
}

/** A config save arrived while a job runs: queue exactly ONE follow-up `init` behind it instead of coalescing onto it. */
function queueInitAfterSave(deps: CodegraphRouteDeps, cwd: string): CodegraphJobAck {
  const { registry, driver } = deps;
  registry.queueFollowUp(cwd, "init", () => driver.init(cwd), (state) => logJobFailure(deps, cwd, "init", state));
  return { status: "running", jobId: registry.jobId(cwd) ?? "codegraph", kind: "init", queued: true };
}

// ── project config (codegraph.json) ──────────────────────────────────────────────────────────

const EMPTY_LISTS = { exclude: [], include: [], deprioritize: [] };

/** HTTP status of a refused config write/read. `exists` is 409 (spec); an unusable existing file is 422. */
const CONFIG_ERROR_STATUS: Record<CodegraphConfigError["error"], number> = {
  invalid: 400,
  "bad-root": 400,
  "path-escape": 403,
  exists: 409,
  symlink: 422,
  refused: 422,
  "invalid-json": 422,
  io: 500,
};

function sendConfigError(reply: FastifyReply, body: CodegraphConfigError): CodegraphConfigError {
  reply.code(CONFIG_ERROR_STATUS[body.error]);
  return body;
}

function readFailure(read: Exclude<ReadConfigResult, { kind: "ok" | "missing" }>): CodegraphConfigError {
  if (read.kind === "refused") return { error: read.reason === "symlink" ? "symlink" : "refused", message: `codegraph.json cannot be used (${read.reason})` };
  if (read.kind === "invalid-json") return { error: "invalid-json", message: read.message };
  return { error: "io", message: read.message };
}

function writeFailure(result: Extract<WriteConfigResult, { ok: false }>): CodegraphConfigError {
  return result.code === "invalid"
    ? { error: "invalid", message: result.issues.map((i) => `${i.field}: ${i.message}`).join("; "), issues: result.issues }
    : { error: result.code, message: result.message };
}

/** A JSON-object body (absent = `{}`); anything else is a 400. */
function objectBody(body: unknown): Record<string, unknown> | undefined {
  if (body === undefined || body === null) return {};
  return typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : undefined;
}

/** The pattern lists of a scan body, or the 400 naming the first bad field. */
function scanLists(body: Record<string, unknown> | undefined): ConfigEdit | CodegraphConfigError {
  if (!body) return NOT_AN_OBJECT;
  const lists: ConfigEdit = {};
  for (const field of ["exclude", "include", "deprioritize"] as const) {
    const v = body[field];
    if (v === undefined) continue;
    if (!Array.isArray(v) || !v.every((x) => typeof x === "string")) {
      return { error: "invalid", message: `${field}: must be an array of strings`, issues: [{ field, message: "must be an array of strings" }] };
    }
    lists[field] = v as string[];
  }
  return lists;
}

/** A long-lived owner (an MCP server) fails every rebuild: the file is saved, the rebuild must wait for it to stop. */
function saveResponse(created: boolean, holder: CodegraphLockHolder | undefined): CodegraphConfigSaveResponse {
  const rebuildMustWait = holder?.kind === "long-lived";
  return { saved: true, created, rebuildMustWait, ...(rebuildMustWait && holder ? { lockHolder: holder } : {}) };
}

const NOT_AN_OBJECT: CodegraphConfigError = { error: "invalid", message: "(root): must be an object", issues: [{ field: "(root)", message: "must be an object" }] };

export function mountCodegraphRoutes(fastify: FastifyInstance, deps: CodegraphRouteDeps): void {
  const { driver } = deps;

  // Encapsulated + rate-limited scope (loopback allow-listed, like the mcp-server-plugin pattern).
  fastify.register(async (scope) => {
    await scope.register(rateLimit, { global: true, max: 100_000, timeWindow: "1 minute", allowList: ["127.0.0.1", "::1"] });

    // ── GLOBAL: GET binary ───────────────────────────────────────
    scope.get<{ Querystring: { refresh?: string } }>("/api/codegraph/binary", async (req) => {
      if (req.query.refresh === "1") driver.invalidate();
      return toBinaryState(await driver.resolve());
    });

    // ── GLOBAL: POST binary/install ──────────────────────────────
    // Single-flight: concurrent clicks share one `npm install -g`.
    let installing: Promise<InstallOutcome> | undefined;
    scope.post("/api/codegraph/binary/install", async (_req, reply) => {
      installing ??= runInstall(driver).finally(() => {
        installing = undefined;
      });
      const outcome = await installing;
      if (!outcome.ok) {
        reply.code(409);
        return { error: outcome.error, detail: outcome.detail };
      }
      const body: CodegraphInstallResponse = { binary: outcome.binary };
      return body;
    });

    // ── FOLDER: GET status ───────────────────────────────────────
    scope.get<{ Querystring: { cwd?: string } }>("/api/codegraph/status", async (req, reply) => {
      const { cwd } = req.query;
      const admission = await admit(deps, reply, cwd);
      if (!admissionAllows(admission, cwd)) {
        denyCwd(reply, cwd, admission);
        return;
      }
      return buildStatus(deps, cwd);
    });

    // ── FOLDER: project config (codegraph.json) ─────────────────
    // Admission is inlined per handler (the `admissionAllows` guard is the modelled path-injection barrier).
    scope.get<{ Querystring: { cwd?: string } }>("/api/codegraph/config", async (req, reply) => {
      const { cwd } = req.query;
      const admission = await admit(deps, reply, cwd);
      if (!admissionAllows(admission, cwd)) {
        denyCwd(reply, cwd, admission);
        return;
      }
      if (!folderExists(cwd)) {
        reply.code(409);
        return { error: "folder-missing" };
      }
      const read = await readConfig(cwd);
      if (read.kind === "missing") return { exists: false, ...EMPTY_LISTS } satisfies CodegraphConfigResponse;
      if (read.kind !== "ok") return sendConfigError(reply, readFailure(read));
      return { exists: true, ...read.lists } satisfies CodegraphConfigResponse;
    });

    scope.get<{ Querystring: { cwd?: string } }>("/api/codegraph/config/preset", async (req, reply) => {
      const { cwd } = req.query;
      const admission = await admit(deps, reply, cwd);
      if (!admissionAllows(admission, cwd)) {
        denyCwd(reply, cwd, admission);
        return;
      }
      if (!folderExists(cwd)) {
        reply.code(409);
        return { error: "folder-missing" };
      }
      const preset: CodegraphPresetResponse = await resolvePreset(cwd);
      return preset;
    });

    scope.post<{ Querystring: { cwd?: string }; Body: unknown }>("/api/codegraph/config/scan", async (req, reply) => {
      const { cwd } = req.query;
      const admission = await admit(deps, reply, cwd);
      if (!admissionAllows(admission, cwd)) {
        denyCwd(reply, cwd, admission);
        return;
      }
      if (!folderExists(cwd)) {
        reply.code(409);
        return { error: "folder-missing" };
      }
      const lists = scanLists(objectBody(req.body));
      if ("error" in lists) return sendConfigError(reply, lists);
      const result = await scanProject(cwd, lists);
      if (!result.ok) return sendConfigError(reply, { error: "invalid", message: result.issues.map((i) => `${i.field}: ${i.message}`).join("; "), issues: result.issues });
      const { rows, total, truncated, source } = result;
      return { rows, total, truncated, source } satisfies CodegraphScanResponse;
    });

    // PUT writes the file ONLY. It never starts a job: the caller starts the index with POST init.
    scope.put<{ Querystring: { cwd?: string }; Body: unknown }>("/api/codegraph/config", async (req, reply) => {
      const { cwd } = req.query;
      const admission = await admit(deps, reply, cwd);
      if (!admissionAllows(admission, cwd)) {
        denyCwd(reply, cwd, admission);
        return;
      }
      if (!folderExists(cwd)) {
        reply.code(409);
        return { error: "folder-missing" };
      }
      const body = objectBody(req.body);
      if (!body) return sendConfigError(reply, NOT_AN_OBJECT);
      // A preset returned by GET config/preset is PUT back unchanged: its `id` / `label` are not config keys.
      const { overwrite, id: _id, label: _label, ...edit } = body;
      const result = await writeConfig(cwd, edit as ConfigEdit, { overwrite: overwrite === true, within: cwd });
      if (!result.ok) return sendConfigError(reply, writeFailure(result));
      deps.registry.noteConfigSaved(cwd); // a job running now read the OLD config: the next POST init queues a follow-up
      return saveResponse(result.created, liveLockHolder(cwd));
    });

    // ── FOLDER: POST init | sync | index (background jobs) ───────
    for (const { kind, path } of JOB_KINDS) {
      scope.post<{ Querystring: { cwd?: string } }>(path, async (req, reply) => {
        const { cwd } = req.query;
        const admission = await admit(deps, reply, cwd);
        if (!admissionAllows(admission, cwd)) {
          denyCwd(reply, cwd, admission);
          return;
        }
        const refused = await jobPrecondition(deps, cwd);
        if (refused) {
          reply.code(409);
          return { error: refused };
        }
        // A config saved while a job runs: that job read the old config, so queue ONE follow-up `init` (never coalesce).
        const ack = kind === "init" && deps.registry.takeConfigSaved(cwd) ? queueInitAfterSave(deps, cwd) : startJob(deps, cwd, kind);
        reply.code(202);
        return ack;
      });
    }
  });
}
