/**
 * REST routes of the stale-row resolver (change: redesign-kb-folder-page-and-stale-resolver, design D5):
 *
 *   GET  /api/kb/stale-summary?cwd=<abs>  → 200 KbStaleSummary | 403 | 503 | 504 { error } | 500 { error }   (tier `observe`)
 *   POST /api/kb/resolve-stale?cwd=<abs>  → 200 { status:"started", reservation, name }
 *                                           | 409 { error, running:{sessionId?} } | 422 { error } | 412 { error }
 *                                           | 502 { error } (host spawn refused) | 500 { error } | 504 { error }   (tier `operate`)
 *
 * Both validate the cwd through the same admission as every kb route; the POST may raise the access dialog
 * (hold origin `kb:resolve`) and works on the canonical folder admission derived, so `/repo`, `/repo/` and a symlink
 * to it are one folder. No request-supplied text reaches the spawned session's name, prompt or argv.
 */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ServerPluginContext } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { type Admission, admissionAllows } from "@blackbelt-technology/pi-dashboard-shared/cwd-guard.js";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { KbResolveStarted, KbStaleSummary } from "../shared/kb-plugin-types.js";
import { admitKbCwd, denyCwd, type KbRouteDeps } from "./kb-routes.js";
import { RESOLVER_REF_KEY, type ResolverTracker } from "./resolver-tracker.js";
import { type StaleSummaryService, SummaryFailure } from "./stale-summary.js";
import type { TriageCounts } from "./triage-core.js";

/** The producer extension whose `Explore` / `Agent` tools the resolver's judges need. */
const SUBAGENTS_EXTENSION = "@blackbelt-technology/pi-dashboard-subagents";
/** Rows judged per run (the rest stay stale for a next run). */
const RESOLVE_ROW_CAP = 50;

/** The bundled skill directory (`packages/kb-plugin/skills/dox-resolve-stale`), passed per spawn via `scope.skills`. */
const SKILL_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "skills", "dox-resolve-stale");

export interface StaleRouteDeps extends Pick<KbRouteDeps, "knownCwds" | "holdCwdDenial" | "admitOptions"> {
  summary: StaleSummaryService;
  tracker: ResolverTracker;
  spawnSession: ServerPluginContext["spawnSession"];
  /** The roles plugin's `roles.bindings` service, looked up per request (it may register after kb). */
  getRoles(): { resolve(ref: string): { unresolved?: string; provider?: string; id?: string } } | undefined;
  /** Host capability probe; absent on older hosts. */
  isPiExtensionInstalled?: (name: string) => Promise<boolean>;
  /** The subagents extension's raw `maxConcurrent` (default 4; `0` = unlimited). */
  readSubagentLimit(): number;
  logger: { info(m: string): void; warn(m: string): void; error(m: string): void };
  /** Override of {@link SKILL_DIR} (tests). */
  skillDir?: string;
}

/** `@fast` → `provider/id`, or `null` when the service is absent, throws or leaves the role unresolved. */
function fastModelOf(deps: StaleRouteDeps): string | null {
  try {
    const r = deps.getRoles()?.resolve("@fast");
    return r && !r.unresolved && r.provider && r.id ? `${r.provider}/${r.id}` : null;
  } catch {
    return null;
  }
}

/** `true`/`false`, or `null` when the host cannot tell (no probe, or the registry scan failed). */
async function subagentsInstalledOf(deps: StaleRouteDeps): Promise<boolean | null> {
  if (!deps.isPiExtensionInstalled) return null;
  try {
    return await deps.isPiExtensionInstalled(SUBAGENTS_EXTENSION);
  } catch {
    return null;
  }
}

const canonOf = (admission: Admission, cwd: string): string => (admission.kind === "admit" ? admission.token.canonCwd : cwd);

function sendSummaryFailure(reply: FastifyReply, e: unknown): { error: string } {
  const failure = e instanceof SummaryFailure ? e : new SummaryFailure(e instanceof Error ? e.message : String(e), 500);
  reply.code(failure.status);
  return { error: failure.message };
}

type StartOutcome = { ok: true; body: KbResolveStarted } | { ok: false; code: number; body: { error: string } };

const refuse = (code: number, error: string): StartOutcome => ({ ok: false, code, body: { error } });

/** Why a start is refused before any spawn (nothing checkable, no fast role, no subagents), or `null`. Logs the reason. */
async function preconditionRefusal(deps: StaleRouteDeps, canon: string, counts: TriageCounts): Promise<StartOutcome | null> {
  let refusal: StartOutcome | null = null;
  let reason = "";
  if (counts.withDiff === 0) {
    reason = "no stale row has a recorded baseline";
    refusal = refuse(422, "no stale row can be checked (none has a recorded baseline)");
  } else if (!fastModelOf(deps)) {
    reason = "no fast model role";
    refusal = refuse(412, "the fast model role (@fast) is not configured");
  } else if ((await subagentsInstalledOf(deps)) === false) {
    reason = "subagents extension missing";
    refusal = refuse(412, "the pi-dashboard-subagents extension is not installed");
  }
  if (refusal) deps.logger.info(`[kb-plugin] stale resolver refused cwd=${canon}: ${reason}`);
  return refusal;
}

/** The post's work once the folder is reserved: count, check the preconditions, spawn. The caller releases the reservation unless `ok`. */
async function startResolver(deps: StaleRouteDeps, canon: string, reservation: string): Promise<StartOutcome> {
  const { logger } = deps;
  let counts: TriageCounts;
  try {
    counts = await deps.summary.get(canon);
  } catch (e) {
    const failure = e instanceof SummaryFailure ? e : new SummaryFailure(e instanceof Error ? e.message : String(e), 500);
    logger.warn(`[kb-plugin] stale resolver refused cwd=${canon}: summary failed (${failure.message})`);
    return refuse(failure.status, failure.message);
  }
  const refusal = await preconditionRefusal(deps, canon, counts);
  if (refusal) return refusal;
  const rows = Math.min(counts.withDiff, RESOLVE_ROW_CAP);
  const name = `KB: resolve ${rows} stale rows`;
  let result: Awaited<ReturnType<StaleRouteDeps["spawnSession"]>>;
  try {
    // No `initialPrompt`: the tracker sends the constant prompt once the session resolves under this reservation.
    result = await deps.spawnSession({ cwd: canon, name, scope: { skills: [deps.skillDir ?? SKILL_DIR] }, pluginRef: { [RESOLVER_REF_KEY]: { reservation } } });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    logger.error(`[kb-plugin] stale resolver session start threw cwd=${canon}: ${message}`);
    return refuse(500, message);
  }
  if (!result.success) {
    const message = result.message ?? "the session could not be started";
    logger.warn(`[kb-plugin] stale resolver session start failed cwd=${canon}: ${message}`);
    return refuse(502, message);
  }
  logger.info(`[kb-plugin] stale resolver session started cwd=${canon} reservation=${reservation} rows=${rows}`);
  return { ok: true, body: { status: "started", reservation, name } };
}

export function mountStaleRoutes(fastify: FastifyInstance, deps: StaleRouteDeps): void {
  const { logger, summary, tracker } = deps;

  // ── GET stale-summary ──────────────────────────────────────────
  fastify.get<{ Querystring: { cwd?: string } }>("/api/kb/stale-summary", async (req, reply) => {
    const { cwd } = req.query;
    const admission = await admitKbCwd(deps, req, reply, cwd);
    if (!admissionAllows(admission, cwd)) {
      denyCwd(reply, cwd, admission);
      return;
    }
    const canon = canonOf(admission, cwd);
    let counts: TriageCounts;
    try {
      counts = await summary.get(canon);
    } catch (e) {
      return sendSummaryFailure(reply, e);
    }
    const body: KbStaleSummary = {
      ...counts,
      fastModel: fastModelOf(deps),
      subagentsInstalled: await subagentsInstalledOf(deps),
      subagentLimit: deps.readSubagentLimit(),
      running: tracker.runningFor(canon),
    };
    return body;
  });

  // ── POST resolve-stale ─────────────────────────────────────────
  fastify.post<{ Querystring: { cwd?: string } }>("/api/kb/resolve-stale", async (req, reply) => {
    const { cwd } = req.query;
    const admission = await admitKbCwd(deps, req, reply, cwd, "kb:resolve");
    if (!admissionAllows(admission, cwd)) {
      denyCwd(reply, cwd, admission);
      return;
    }
    const canon = canonOf(admission, cwd);
    // Synchronous check-and-set BEFORE any await: the reservation is the folder's lock from here until the session resolves.
    const reserved = tracker.reserve(canon);
    if (!reserved.ok) {
      logger.info(`[kb-plugin] stale resolver refused cwd=${canon}: already running`);
      reply.code(409);
      return { error: "a stale-row resolver is already running for this folder", running: reserved.running };
    }
    const { reservation } = reserved;
    let started = false;
    try {
      const outcome = await startResolver(deps, canon, reservation);
      if (outcome.ok) {
        started = true;
        return outcome.body;
      }
      reply.code(outcome.code);
      return outcome.body;
    } finally {
      if (!started) tracker.release(canon, reservation);
    }
  });
}
