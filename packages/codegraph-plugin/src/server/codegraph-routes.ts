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
 *
 * All spawning goes through the injected driver (it owns binary resolution, argv-only spawns and per-cwd writer
 * serialization); this module never touches `node:child_process`. Long runs are jobs in the registry — the client
 * polls `/status`. Errors are lowercase machine codes. Registered inside an ENCAPSULATED, rate-limited scope
 * (CodeQL js/missing-rate-limiting).
 *
 * See change: add-codegraph-code-plane (tasks 5.1, 5.2, 6.5).
 */
import { statSync } from "node:fs";
import type { Driver, IndexStatus, ResolveOutcome } from "@blackbelt-technology/pi-dashboard-codegraph-driver";
import { type Admission, type AdmitCwdOptions, admissionAllows, admitCwd, releaseAdmission } from "@blackbelt-technology/pi-dashboard-shared/cwd-guard.js";
import rateLimit from "@fastify/rate-limit";
import type { FastifyInstance, FastifyReply } from "fastify";
import type {
  CodegraphBinaryState,
  CodegraphIndexSummary,
  CodegraphInstallResponse,
  CodegraphJobAck,
  CodegraphJobKind,
  CodegraphStatus,
} from "../shared/codegraph-plugin-types.js";
import type { CodegraphJobRegistry } from "./job-registry.js";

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

async function buildStatus(deps: CodegraphRouteDeps, cwd: string): Promise<CodegraphStatus> {
  const base = jobFields(deps.registry, cwd);
  // Side-effect free: a removed folder is reported, never spawned against.
  if (!folderExists(cwd)) return { ...base, folderMissing: true, index: null };
  const status = await deps.driver.status(cwd);
  if (status.kind === "ok") return { ...base, folderMissing: false, index: toIndexSummary(status.value) };
  return { ...base, folderMissing: false, index: null, indexError: status.kind === "unavailable" ? "unavailable" : status.code };
}

/** Preconditions for starting a job; a job already running coalesces (202) before any precondition, like kb. */
async function jobPrecondition(deps: CodegraphRouteDeps, cwd: string): Promise<"folder-missing" | "binary-unavailable" | undefined> {
  if (deps.registry.isRunning(cwd)) return undefined;
  if (!folderExists(cwd)) return "folder-missing";
  return (await deps.driver.resolve()).kind === "ok" ? undefined : "binary-unavailable";
}

function startJob(deps: CodegraphRouteDeps, cwd: string, kind: CodegraphJobKind): CodegraphJobAck {
  const { registry, driver } = deps;
  if (!registry.isRunning(cwd)) {
    // `start`'s promise never rejects; the continuation only records a failed job in the log.
    void registry.start(cwd, kind, () => driver[kind](cwd)).promise.then((state) => {
      if (state.status === "error") deps.logger?.error(`[codegraph-plugin] ${kind} failed for ${cwd}: ${state.error}`);
    });
  }
  return { status: "running", jobId: registry.jobId(cwd) ?? "codegraph", kind: registry.get(cwd)?.kind ?? kind };
}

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
        const ack = startJob(deps, cwd, kind);
        reply.code(202);
        return ack;
      });
    }
  });
}
