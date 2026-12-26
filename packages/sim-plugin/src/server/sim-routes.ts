/**
 * `/api/sim/*` routes (design D9). Every route with a `cwd` admits it with
 * the shared tri-state `admitCwd` + `admissionAllows` (400 / 503 / 403).
 * Ids must match `^[pade]-[0-9a-z]{8,32}$` (400 otherwise) and are only ever
 * joined to a scope root's fixed subdirectory. Mutations go through the sim
 * core (`writeEvent`, `linkDraft`, `writeConfigPatch`), so every validation
 * and the D8 content screen apply.
 */
import { homedir } from "node:os";
import path from "node:path";
import {
  type Admission,
  type AdmitCwdOptions,
  admissionAllows,
  admitCwd,
  releaseAdmission,
} from "@blackbelt-technology/pi-dashboard-shared/cwd-guard.js";
import {
  type AttemptView,
  checkGlobalGlobs,
  checkProjectGlobs,
  contentHash,
  currentAttempt,
  DEFAULT_GLOBAL_GLOBS,
  DEFAULT_PROJECT_GLOBS,
  dismissDraft,
  gitInfo,
  globalConfigPath,
  ID_RE,
  JOB_ID_RE,
  linkDraft,
  listDraftsFor,
  loadGlobalConfig,
  loadProjectConfig,
  loadScope,
  type LoadedScope,
  type Prediction,
  type ProblemView,
  problemStatus,
  PROBLEM_ID_RE,
  projectConfigPath,
  readRawConfig,
  recordedHere,
  type SimEventInput,
  writeConfigPatch,
  writeEvent,
} from "@blackbelt-technology/pi-dashboard-sim-extension/core";
import type { FastifyInstance, FastifyReply } from "fastify";
import type {
  SimAgent,
  SimAttempt,
  SimDraft,
  SimPrediction,
  SimProblemDetail,
  SimProblemSummary,
  SimProblemsResponse,
  SimScope,
} from "../shared/types.js";
import { type AgentJobs, startDir } from "./agent-jobs.js";
import type { SimObserver } from "./observer.js";

export interface SimRouteDeps {
  agentDir: string;
  knownCwds: () => string[];
  admitOptions?: AdmitCwdOptions;
  observer?: Pick<SimObserver, "start" | "getStatus" | "isRunning">;
  homeDir?: string;
  /** Agent checks and retries; absent on a host that can't start sessions. */
  jobs?: AgentJobs;
}

type Q = { cwd?: string; scope?: string };

function deny(reply: FastifyReply, cwd: string | undefined, admission: Admission | { kind: "refuse" }): void {
  if (!cwd) {
    reply.code(400).send({ error: "Missing cwd" });
    return;
  }
  if (admission.kind === "indeterminate") {
    reply.code(503).header("Retry-After", "1").send({ error: "cwd-admission-unavailable", retryAfterMs: 1000 });
    return;
  }
  reply.code(403).send({ error: "cwd not allowed", reason: "cwd is not a known session or pinned directory." });
}

async function admit(deps: SimRouteDeps, reply: FastifyReply, cwd: string | undefined): Promise<Admission | { kind: "refuse" }> {
  if (typeof cwd !== "string" || !cwd) return { kind: "refuse" };
  const a = await admitCwd(cwd, deps.knownCwds, deps.admitOptions);
  if (a.kind === "admit") reply.raw.once("close", () => releaseAdmission((a as Extract<Admission, { kind: "admit" }>).token));
  return a;
}

const scopeOf = (s: string | undefined): SimScope | null => (s === undefined || s === "project" ? "project" : s === "global" ? "global" : null);

function toPrediction(a: AttemptView, i: number): SimPrediction {
  const p = a.attempt.predicted[i];
  const o = a.outcomes[i];
  return {
    kind: p.kind,
    value: p.value,
    result: o.result,
    source: o.source,
    localEvidence: o.source === "recurrence" || o.source === "oracle",
    ...(o.auto?.counts ? { counts: { nb: o.auto.counts.nb, cb: o.auto.counts.cb, na: o.auto.counts.na, ca: o.auto.counts.ca } } : {}),
    ...(o.auto?.run ? { run: o.auto.run } : {}),
    ...(o.source === "manual" && o.auto ? { autoResult: o.auto.result } : {}),
  };
}

/**
 * An attempt withheld by the CONTENT SCREEN (secret, injection marker, machine
 * path, over-long) is redacted for every client: the reason is shown, the text
 * is not. Web-derived attempts without an approval stay readable — a human must
 * read them to decide.
 */
const redacted = (a: AttemptView): boolean => a.withheldKind === "screen";
const REDACTED = "[withheld]";

function toAttempt(a: AttemptView, extra: { recordedHere: boolean; startsIn?: string; agent: (index: number) => SimAgent | undefined }): SimAttempt {
  const x = a.attempt;
  const hide = redacted(a);
  return {
    id: x.id,
    problemId: x.problemId,
    at: x.at,
    what: hide ? REDACTED : x.what,
    rationale: hide ? REDACTED : x.rationale,
    files: hide ? [] : x.files,
    trust: x.trust,
    status: a.status,
    reviewed: a.reviewed,
    deliverable: a.deliverable,
    ...(a.withheldReason ? { withheldReason: a.withheldReason } : {}),
    ...(a.withheldKind ? { withheldKind: a.withheldKind } : {}),
    // The provenance is screened too, so it can be what failed.
    provenance: hide
      ? { projectName: REDACTED }
      : {
          projectName: x.provenance.projectName,
          model: x.provenance.model,
          provider: x.provenance.provider,
          branch: x.provenance.branch,
          headSha: x.provenance.headSha,
        },
    recordedHere: extra.recordedHere,
    contentHash: hide ? "" : contentHash(x),
    problemName: hide ? REDACTED : x.problemName,
    ...(!hide && x.problemDescription ? { problemDescription: x.problemDescription } : {}),
    ...(!hide && extra.startsIn ? { startsIn: extra.startsIn } : {}),
    predictions: x.predicted.map((_, i) => {
      const p = toPrediction(a, i);
      if (hide) return { ...p, value: REDACTED, run: undefined };
      const agent = extra.agent(i);
      return agent ? { ...p, agent } : p;
    }),
  };
}

function summary(p: ProblemView): SimProblemSummary {
  const last = p.attempts[p.attempts.length - 1];
  // Header fallback only from an attempt that is not content-screened out.
  const readable = p.attempts.find((a) => !redacted(a));
  const name = p.name ?? readable?.attempt.problemName;
  const description = p.description ?? readable?.attempt.problemDescription;
  return {
    id: p.id,
    ...(name === undefined ? { hiddenReason: last?.withheldReason ?? "withheld" } : { name }),
    ...(description === undefined ? {} : { description }),
    ...problemStatus(p),
    withheld: p.withheld,
    attempts: p.attempts.length,
    pending: p.attempts.filter((a) => a.status === "pending").length,
    hitRate: p.hitRate,
    latestAt: p.latestAt,
    latestOutcome: last ? last.outcomes.map((o) => o.result).join("/") : "n/a",
  };
}

export function mountSimRoutes(fastify: FastifyInstance, deps: SimRouteDeps): void {
  const home = deps.homeDir ?? homedir();
  const agent = deps.agentDir;

  /** Resolve the scope for a request; sends the error reply and returns null on refusal. */
  const resolveScope = async (q: Q, reply: FastifyReply): Promise<{ scope: SimScope; toplevel?: string; cwd?: string } | null> => {
    const scope = scopeOf(q.scope);
    if (!scope) {
      reply.code(400).send({ error: "scope must be project or global" });
      return null;
    }
    if (scope === "global" && !q.cwd) return { scope };
    const admission = await admit(deps, reply, q.cwd);
    if (!admissionAllows(admission as Admission, q.cwd)) {
      deny(reply, q.cwd, admission);
      return null;
    }
    if (scope === "global") return { scope, cwd: q.cwd };
    const g = gitInfo(q.cwd);
    if (!g) {
      reply.code(400).send({ error: "project scope needs a git repository", code: "not-a-repo" });
      return null;
    }
    return { scope, toplevel: g.toplevel, cwd: q.cwd };
  };

  const load = (s: { scope: SimScope; toplevel?: string }): LoadedScope =>
    loadScope(s.scope, { agentDir: agent, toplevel: s.toplevel, homeDir: home });

  fastify.get<{ Querystring: Q }>("/api/sim/problems", async (req, reply) => {
    const s = await resolveScope(req.query, reply);
    if (!s) return;
    const l = load(s);
    const views = l.problems.flatMap((p) => p.attempts);
    const unlinked = s.cwd ? listDraftsFor(agent, s.cwd).filter((d) => d.scope === s.scope).length : 0;
    const problems = l.problems.map(summary);
    const body: SimProblemsResponse = {
      scope: s.scope,
      problems,
      needsYou: problems.filter((p) => p.group === "needs").length + unlinked,
      pendingQueue: views
        .filter((a) => a.status === "pending")
        .map((a) => ({ attempt: a.attempt.id, problemId: a.resolvedProblemId, at: a.attempt.at, what: redacted(a) ? REDACTED : a.attempt.what })),
      withheldQueue: views
        .filter((a) => !a.deliverable)
        .map((a) => ({ attempt: a.attempt.id, problemId: a.resolvedProblemId, at: a.attempt.at, reason: a.withheldReason ?? "withheld", trust: a.attempt.trust })),
      summary: { problems: l.problems.length, pending: views.filter((a) => a.status === "pending").length, unlinked },
      unreadable: l.data.malformed.length,
      observer: deps.observer?.getStatus() ?? { running: false },
    };
    return body;
  });

  fastify.get<{ Querystring: Q; Params: { id: string } }>("/api/sim/problems/:id", async (req, reply) => {
    const { id } = req.params;
    if (!PROBLEM_ID_RE.test(id)) {
      reply.code(400).send({ error: "invalid id" });
      return;
    }
    const s = await resolveScope(req.query, reply);
    if (!s) return;
    const l = load(s);
    const p = l.problems.find((x) => x.id === id);
    if (!p) {
      reply.code(404).send({ error: "unknown problem" });
      return;
    }
    const agents = s.scope === "project" ? deps.jobs?.agents(l) : undefined;
    const commonDir = s.toplevel && gitInfo(s.toplevel)?.commonDir;
    const detail: SimProblemDetail = {
      ...summary(p),
      current: currentAttempt(p).attempt.id,
      timeline: p.attempts.map((a) =>
        toAttempt(a, {
          recordedHere: !!commonDir && recordedHere(agent, commonDir, a.attempt),
          startsIn: s.toplevel && (path.relative(s.toplevel, startDir(s.toplevel, a.attempt.provenance.cwdRel)) || "."),
          agent: (i) => agents?.get(`${a.attempt.id}#${i}`),
        }),
      ),
    };
    return { problem: detail };
  });

  fastify.get<{ Querystring: Q }>("/api/sim/unlinked", async (req, reply) => {
    const { cwd } = req.query;
    const admission = await admit(deps, reply, cwd);
    if (!admissionAllows(admission as Admission, cwd)) {
      deny(reply, cwd, admission);
      return;
    }
    const drafts: SimDraft[] = listDraftsFor(agent, cwd).map((d) => ({
      id: d.id,
      path: d.path,
      scope: d.scope,
      tool: d.tool,
      at: d.at,
      ...(d.provenance.model ? { model: d.provenance.model } : {}),
    }));
    return { drafts };
  });

  fastify.post<{
    Querystring: Q;
    Params: { id: string };
    Body: { problem?: { name?: string; description?: string; id?: string }; rationale?: string; what?: string; predicted?: Prediction[] };
  }>("/api/sim/unlinked/:id/link", async (req, reply) => {
    const { id } = req.params;
    if (!ID_RE.test(id) || !id.startsWith("d-")) {
      reply.code(400).send({ error: "invalid id" });
      return;
    }
    const { cwd } = req.query;
    const admission = await admit(deps, reply, cwd);
    if (!admissionAllows(admission as Admission, cwd)) {
      deny(reply, cwd, admission);
      return;
    }
    const b = req.body ?? {};
    try {
      const res = linkDraft(
        agent,
        cwd,
        id,
        { problem: b.problem ?? {}, rationale: String(b.rationale ?? ""), what: b.what, predicted: Array.isArray(b.predicted) ? b.predicted : [] },
        { homeDir: home },
      );
      reply.code(201);
      return { attempt: res.attempt.id, problemId: res.attempt.problemId, scope: res.scope };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      reply.code(/unknown draft/.test(msg) ? 404 : 400).send({ error: msg });
    }
  });

  fastify.delete<{ Querystring: Q; Params: { id: string } }>("/api/sim/unlinked/:id", async (req, reply) => {
    const { id } = req.params;
    if (!ID_RE.test(id) || !id.startsWith("d-")) {
      reply.code(400).send({ error: "invalid id" });
      return;
    }
    const { cwd } = req.query;
    const admission = await admit(deps, reply, cwd);
    if (!admissionAllows(admission as Admission, cwd)) {
      deny(reply, cwd, admission);
      return;
    }
    if (!dismissDraft(agent, cwd, id)) {
      reply.code(404).send({ error: "unknown draft" });
      return;
    }
    reply.code(204).send();
  });

  fastify.post<{ Querystring: Q; Body: SimEventInput }>("/api/sim/events", async (req, reply) => {
    const s = await resolveScope(req.query, reply);
    if (!s) return;
    const b = (req.body ?? {}) as SimEventInput & Record<string, unknown>;
    for (const k of ["attempt", "from", "into"] as const) {
      const v = b[k];
      if (v !== undefined && (typeof v !== "string" || !ID_RE.test(v))) {
        reply.code(400).send({ error: `invalid ${k}` });
        return;
      }
    }
    try {
      const l = load(s);
      const e = writeEvent(l.root, b, l.data);
      if (s.scope === "project") {
        try {
          deps.jobs?.userEvent(l, e);
        } catch (err) {
          // The answer is stored; a second try would store it twice.
          req.log.error({ err }, "[sim-plugin] ending the agent session of an answered check failed");
        }
      }
      reply.code(201);
      return { event: e };
    } catch (err) {
      reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  /** The project scope of an agent route, or null after the refusal was sent. */
  const agentScope = async (q: Q, reply: FastifyReply) => {
    if (!deps.jobs) {
      reply.code(503).send({ error: "this dashboard can't start agent sessions" });
      return null;
    }
    const s = await resolveScope({ cwd: q.cwd }, reply);
    return s && { jobs: deps.jobs, scope: load(s) };
  };

  fastify.post<{ Querystring: Q; Body: { kind?: unknown; attempt?: unknown; prediction?: unknown; confirm?: unknown } }>("/api/sim/agent", async (req, reply) => {
    const { kind, attempt, prediction, confirm } = req.body ?? {};
    if (
      (kind !== "check" && kind !== "fix") ||
      typeof attempt !== "string" ||
      !ID_RE.test(attempt) ||
      !num(prediction, 0, 1000) ||
      (confirm !== undefined && (typeof confirm !== "string" || !/^[0-9a-f]{64}$/.test(confirm)))
    ) {
      reply.code(400).send({ error: "expected { kind: check | fix, attempt, prediction, confirm?: <hash> }" });
      return;
    }
    const s = await agentScope(req.query, reply);
    if (!s) return;
    const r = await s.jobs.start(s.scope, { kind, attempt, prediction: prediction as number, ...(confirm === undefined ? {} : { confirm }) });
    reply.code(r.code);
    return r.body;
  });

  fastify.post<{ Querystring: Q; Params: { job: string } }>("/api/sim/agent/:job/ignore", async (req, reply) => {
    if (!JOB_ID_RE.test(req.params.job)) {
      reply.code(400).send({ error: "invalid id" });
      return;
    }
    const s = await agentScope(req.query, reply);
    if (!s) return;
    const code = s.jobs.ignore(s.scope, req.params.job);
    if (code === 204) reply.code(204).send();
    else reply.code(code).send({ error: code === 404 ? "unknown agent session" : "the agent is still working on another fix" });
  });

  fastify.post<{ Body: { redo?: boolean } }>("/api/sim/observe", async (req, reply) => {
    if (!deps.observer) {
      reply.code(503).send({ error: "observer unavailable" });
      return;
    }
    if (!deps.observer.start(req.body?.redo === true)) {
      reply.code(409).send({ error: "observation already running", observer: deps.observer.getStatus() });
      return;
    }
    reply.code(202);
    return { started: true, observer: deps.observer.getStatus() };
  });

  fastify.get<{ Querystring: Q }>("/api/sim/config", async (req, reply) => {
    const s = await resolveScope(req.query, reply);
    if (!s) return;
    if (s.scope === "global") {
      const c = loadGlobalConfig(agent);
      const raw = readRawConfig(globalConfigPath(agent));
      // `harnessGlobs` = the user's own globs (editable); defaults are listed apart, so a save never copies them.
      const custom = checkGlobalGlobs(Array.isArray(raw.harnessGlobs) ? raw.harnessGlobs : []).valid;
      return { scope: "global", config: { ...c, harnessGlobs: custom, defaults: [...DEFAULT_GLOBAL_GLOBS] }, raw };
    }
    const c = loadProjectConfig(s.toplevel as string);
    const raw = readRawConfig(projectConfigPath(s.toplevel as string));
    const custom = checkProjectGlobs(Array.isArray(raw.harnessGlobs) ? raw.harnessGlobs : []);
    return { scope: "project", config: { harnessGlobs: custom.valid, invalid: c.invalid, defaults: [...DEFAULT_PROJECT_GLOBS] }, raw };
  });

  fastify.put<{ Querystring: Q; Body: Record<string, unknown> }>("/api/sim/config", async (req, reply) => {
    const s = await resolveScope(req.query, reply);
    if (!s) return;
    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      reply.code(400).send({ error: "body must be an object" });
      return;
    }
    const picked = s.scope === "global" ? pickGlobal(body) : { patch: body };
    if ("error" in picked) {
      reply.code(400).send({ error: picked.error });
      return;
    }
    const patch = picked.patch;
    const file = s.scope === "global" ? globalConfigPath(agent) : projectConfigPath(s.toplevel as string);
    const res = writeConfigPatch(file, patch, s.scope);
    if (!res.ok) {
      reply.code(400).send({ error: res.error });
      return;
    }
    return { ok: true, config: res.config };
  });
}

const num = (v: unknown, lo: number, hi: number): boolean => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
const GLOBAL_RULES: Record<string, [check: (v: unknown) => boolean, expect: string]> = {
  harnessGlobs: [(v) => Array.isArray(v) && v.length <= 100, "an array of at most 100 globs"],
  deliveryBudget: [(v) => num(v, 1024, 64 * 1024), "an integer from 1024 to 65536"],
  windowN: [(v) => num(v, 1, 200), "an integer from 1 to 200"],
  autoObserve: [(v) => typeof v === "boolean", "a boolean"],
  webTools: [(v) => Array.isArray(v) && v.length <= 50 && v.every((x) => typeof x === "string" && x.length > 0 && x.length <= 128), "at most 50 tool names"],
};

/** Validate a global-config patch: unknown keys refused, every value in range (no silent drops). */
function pickGlobal(body: Record<string, unknown>): { patch: Record<string, unknown> } | { error: string } {
  for (const [k, v] of Object.entries(body)) {
    const rule = GLOBAL_RULES[k];
    if (!rule) return { error: `unknown global setting ${k}` };
    if (!rule[0](v)) return { error: `${k} must be ${rule[1]}` };
  }
  return { patch: body };
}
