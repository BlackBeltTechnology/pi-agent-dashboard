/**
 * Pipeline-trust REST routes (change: dashboard-grant-pipeline-trust, design D2/D5/D7; task 2.3).
 *
 * The HTTP face of `PipelineTrustRegistry`. NO route here settles a request: approval is the
 * WebSocket `pipeline_trust_response` (capability-holding operate socket + typed phrase), and the
 * two native routes only carry Electron main's report, which can never write trust.
 *
 *   POST /api/pipeline-trust/requests          body `{cwd, commandsHash?, trustFile}` (tier operate, local proof)
 *       admit `cwd` → `registry.create({origin:"http"})`. Only those three fields are read; every other
 *       body field is ignored and never echoed. Answer `{success, id, state, created}` or
 *       `{success:false, code, error, lines?, retryAfterMs?}`.
 *   GET  /api/pipeline-trust/requests/:id      (tier observe) answers ONLY `{state}`; 404 when unknown.
 *   GET  /api/pipeline-trust/status?cwd=       (tier operate) admitted, bounded resolve, fail-closed git,
 *       runs no config command → `{hasConfig, valid, trusted, projectRoot, mainRoot}`.
 *   GET  /api/pipeline-trust/native/pending    → `{requests:[{id, projectRoot, mainRoot, commandsHash, lines,
 *       createdAt, expiresAt}]}`; and
 *   POST /api/pipeline-trust/requests/:id/native-result  body `{result:"trusted"|"denied"}`:
 *       both demand IN THE HANDLER a verified local proof from a loopback peer with no forwarding
 *       header (the `pi-trust-query-routes.ts` precedent): bearer, OAuth, trusted-network and
 *       forwarded callers are refused 403 `local_proof_required`.
 *
 * Every `cwd` is admitted with `admitRouteCwd`: an `indeterminate` verdict or a throw is the shared 503
 * `cwd-admission-unavailable`, a refusal is 403 `cwd_not_admitted`, and the token is released in `finally`.
 */

import path from "node:path";
import type { PipelineTrustCode } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { type AdmissionToken, admissionAllows, releaseAdmission } from "@blackbelt-technology/pi-dashboard-shared/cwd-guard.js";
import { isLoopbackHost } from "@blackbelt-technology/pi-dashboard-shared/loopback-host.js";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PipelineTrustRefusal, PipelineTrustRegistry } from "../access/pipeline-trust-registry.js";
import { credentialVerdict } from "../auth/local-credential.js";
import { hasProxyForwardingHeaders } from "../auth/localhost-guard.js";
import { admitRouteCwd, type RouteAdmissionDeps, sendAdmissionUnavailable } from "../lib/route-admission.js";
import type { NetworkGuard } from "./route-deps.js";

/** The registry surface the routes use (a narrow port, so the routes never reach `approve` / `deny`). */
export type PipelineTrustRoutePort = Pick<PipelineTrustRegistry, "create" | "get" | "status" | "nativePending" | "markNativeResult">;

export interface PipelineTrustRouteDeps {
  networkGuard: NetworkGuard;
  registry: PipelineTrustRoutePort;
  /** Known folders + admission options (the same set as the git / openspec routes). */
  admission: RouteAdmissionDeps;
  /** `[pipeline-trust]` log sink (default `console.log`). */
  log?: (line: string) => void;
}

/** Refusals are 4xx; `git_unavailable` and admission faults are the server's own 503 (fail closed). */
const HTTP_STATUS: Record<PipelineTrustCode, number> = {
  invalid_request: 400,
  phrase: 400,
  other_trust_file: 403,
  cwd_not_admitted: 403,
  disabled: 403,
  report_mode: 403,
  prompting_disabled: 403,
  no_config: 404,
  not_found: 404,
  no_operator: 409,
  hash_mismatch: 409,
  already_trusted: 409,
  not_pending: 409,
  native_only: 409,
  not_trusted: 409,
  expired: 410,
  config_invalid: 422,
  slots_full: 429,
  rate_limited: 429,
  write_failed: 500,
  git_unavailable: 503,
  cwd_admission_unavailable: 503,
};

const MAX_CWD_CHARS = 4096;
const MAX_HASH_CHARS = 128;
const MAX_BODY_BYTES = 8 * 1024;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** An absolute, NUL-free path of bounded length, else `null`. */
function parseCwd(raw: unknown): string | null {
  if (typeof raw !== "string" || raw === "" || raw.length > MAX_CWD_CHARS || raw.includes("\0")) return null;
  return path.isAbsolute(raw) ? raw : null;
}

/** The three fields a create reads; anything else in the body is ignored. `null` = malformed. */
function parseCreateBody(raw: unknown): { cwd: string; hash?: string; trustFile?: string } | null {
  const body = isRecord(raw) ? raw : {};
  const cwd = parseCwd(body.cwd);
  const hash = body.commandsHash;
  if (cwd === null || (hash !== undefined && (typeof hash !== "string" || hash.length > MAX_HASH_CHARS))) return null;
  return {
    cwd,
    ...(typeof hash === "string" ? { hash } : {}),
    ...(typeof body.trustFile === "string" ? { trustFile: body.trustFile } : {}),
  };
}

type Admitted =
  | { kind: "ok"; token: AdmissionToken }
  | { kind: "refused" }
  | { kind: "unavailable" };

export function registerPipelineTrustRoutes(fastify: FastifyInstance, deps: PipelineTrustRouteDeps): void {
  const { networkGuard, registry } = deps;
  const log = deps.log ?? ((line: string) => console.log(line));

  /** Never carries requester text: a route name and a reason code. */
  const refusedLog = (route: string, reason: string): void => log(`[pipeline-trust] route-refused route=${route} reason=${reason}`);

  function refuse(reply: FastifyReply, route: string, f: Pick<PipelineTrustRefusal, "code"> & Partial<PipelineTrustRefusal>) {
    refusedLog(route, f.code);
    reply.code(HTTP_STATUS[f.code]);
    if (f.code === "rate_limited" && f.retryAfterMs !== undefined) reply.header("Retry-After", String(Math.max(1, Math.ceil(f.retryAfterMs / 1000))));
    return {
      success: false,
      code: f.code,
      error: f.code,
      ...(f.lines ? { lines: f.lines } : {}),
      ...(f.retryAfterMs !== undefined ? { retryAfterMs: f.retryAfterMs } : {}),
    };
  }

  /** Admit `cwd` (the caller releases the token). A throw is as undecided as an `indeterminate` verdict. */
  async function admit(cwd: string): Promise<Admitted> {
    let admission: Awaited<ReturnType<typeof admitRouteCwd>>;
    try {
      admission = await admitRouteCwd(cwd, deps.admission);
    } catch {
      return { kind: "unavailable" };
    }
    if (admission.kind === "indeterminate") return { kind: "unavailable" };
    if (admission.kind !== "admit" || !admissionAllows(admission, cwd)) return { kind: "refused" };
    return { kind: "ok", token: admission.token };
  }

  /** Admission outcome → the reply for a non-admitted verdict, or `null` when admitted. */
  function admissionReply(a: Admitted, reply: FastifyReply, route: string): object | null {
    if (a.kind === "ok") return null;
    if (a.kind === "unavailable") {
      refusedLog(route, "cwd_admission_unavailable");
      return sendAdmissionUnavailable(reply);
    }
    return refuse(reply, route, { code: "cwd_not_admitted" });
  }

  /** Verified local proof from a loopback peer with no forwarding header (`pi-trust-query-routes.ts` precedent). */
  function nativeCaller(request: FastifyRequest, reply: FastifyReply, route: string): boolean {
    const headers = request.headers as Record<string, unknown>;
    if (credentialVerdict(headers).kind === "proof" && isLoopbackHost(request.ip ?? "") && !hasProxyForwardingHeaders(headers)) return true;
    refusedLog(route, "local_proof_required");
    reply.code(403).send({ success: false, error: "local_proof_required" });
    return false;
  }

  fastify.post<{ Body: unknown }>(
    "/api/pipeline-trust/requests",
    { preHandler: networkGuard, bodyLimit: MAX_BODY_BYTES },
    async (request, reply) => {
      const route = "create";
      const input = parseCreateBody(request.body);
      if (!input) return refuse(reply, route, { code: "invalid_request" });
      const { cwd } = input;
      const admitted = await admit(cwd);
      const notAdmitted = admissionReply(admitted, reply, route);
      if (notAdmitted || admitted.kind !== "ok") return notAdmitted;
      try {
        const out = await registry.create({
          origin: "http",
          canonCwd: admitted.token.canonCwd,
          ...(input.hash !== undefined ? { suppliedHash: input.hash } : {}),
          ...(input.trustFile !== undefined ? { trustFile: input.trustFile } : {}),
        });
        if (!out.ok) return refuse(reply, route, out);
        return { success: true, id: out.request.id, state: out.request.state, created: out.created };
      } finally {
        releaseAdmission(admitted.token);
      }
    },
  );

  // The only thing a poller learns: the state. Nothing else about the request leaves this route.
  fastify.get<{ Params: { id: string } }>("/api/pipeline-trust/requests/:id", { preHandler: networkGuard }, async (request, reply) => {
    const found = registry.get(request.params.id);
    if (!found) return refuse(reply, "poll", { code: "not_found" });
    return { state: found.state };
  });

  fastify.get<{ Querystring: { cwd?: unknown } }>("/api/pipeline-trust/status", { preHandler: networkGuard }, async (request, reply) => {
    const route = "status";
    const cwd = parseCwd(request.query.cwd);
    if (cwd === null) return refuse(reply, route, { code: "invalid_request" });
    const admitted = await admit(cwd);
    const notAdmitted = admissionReply(admitted, reply, route);
    if (notAdmitted || admitted.kind !== "ok") return notAdmitted;
    try {
      const s = await registry.status(admitted.token.canonCwd);
      if (!s.ok) return refuse(reply, route, s);
      return { hasConfig: s.hasConfig, valid: s.valid, trusted: s.trusted, projectRoot: s.projectRoot, mainRoot: s.mainRoot };
    } finally {
      releaseAdmission(admitted.token);
    }
  });

  fastify.get("/api/pipeline-trust/native/pending", { preHandler: networkGuard }, async (request, reply) => {
    if (!nativeCaller(request, reply, "native-pending")) return reply;
    return { requests: registry.nativePending() };
  });

  fastify.post<{ Params: { id: string }; Body: unknown }>(
    "/api/pipeline-trust/requests/:id/native-result",
    { preHandler: networkGuard, bodyLimit: MAX_BODY_BYTES },
    async (request, reply) => {
      const route = "native-result";
      if (!nativeCaller(request, reply, route)) return reply;
      const result = isRecord(request.body) ? request.body.result : undefined;
      if (result !== "trusted" && result !== "denied") return refuse(reply, route, { code: "invalid_request" });
      const out = registry.markNativeResult(request.params.id, result);
      if (!out.ok) return refuse(reply, route, out);
      return { success: true, state: out.request.state };
    },
  );
}
