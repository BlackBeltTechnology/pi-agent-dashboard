/**
 * Agent sessions the user starts from the SIM page (redesign-sim-page-and-agent-checks, design D3, D4, D6).
 *
 * The state of a job is which files exist in its directory (sim core `jobs.ts`); this module writes the
 * server's files and holds only timers and the session of each open job. `end.json` is the arbiter: whoever
 * writes it first decides why the job ended, and only that writer stops the run. An open job locks its
 * problem in its checkout. Every start, refusal and end is one log line; note text never reaches a prompt,
 * a session name, argv or the log.
 */
import { randomUUID } from "node:crypto";
import { realpathSync, statSync } from "node:fs";
import path from "node:path";
import type { ServerPluginContext } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import {
  type AttemptView,
  contentHash,
  gitInfo,
  hasJobFile,
  type Job,
  type JobEndReason,
  type JobKind,
  type JobSuggestion,
  jobDir,
  type LoadedScope,
  listAllJobDirs,
  listJobDirs,
  mergeEdges,
  newJobId,
  projectKeyOfCommonDir,
  readJobFile,
  readSuggestion,
  recordedHere,
  removeJobDir,
  resolveProblemId,
  type SimEvent,
  writeJobFile,
} from "@blackbelt-technology/pi-dashboard-sim-extension/core";
import type { SimAgent } from "../shared/types.js";

/** The key of the ref a job's spawn files, and so of `pluginRefs.sim`. */
const JOB_REF_KEY = "simJob";
/** The only prompt a job session receives. */
const JOB_PROMPT = 'Call the sim_job tool with the action "read" and follow the instructions it returns.';
const SESSION_NAME: Record<JobKind, string> = { check: "SIM: check a fix", fix: "SIM: try another fix" };
/** Check sessions: an allowlist, because a denylist can't cover the tools of other extensions. `bash` runs the check. */
const CHECK_TOOLS = ["read", "bash", "grep", "find", "ls", "sim_job"];

const NO_SESSION_MS = 60_000;
const READY_MS = 10_000;
const READY_POLL_MS = 200;
/** A reload unregisters the session like an exit does; wait this long for it to come back. */
const RELOAD_GRACE_MS = 15_000;
/** After a server start, open jobs stay locked this long while sessions reconnect. */
const RECONNECT_MS = 60_000;
/** Invisible or reordering characters: the command a user confirms must be the one they see. */
const HIDDEN = /[\p{Cf}\u0000-\u0008\u000b-\u001f\u007f]/u;
const KEEP_MS = 90 * 24 * 60 * 60 * 1000;

export interface AgentJobsDeps {
  agentDir: string;
  homeDir: string;
  host: Pick<ServerPluginContext, "spawnSession" | "sendToSession" | "shutdownSession" | "abortSpawnedRun" | "onSessionResolved" | "onEvent" | "onSessionEnded"> & {
    sessionManager: Pick<ServerPluginContext["sessionManager"], "getSession" | "isConnected">;
  };
  logger: { info(m: string): void; warn(m: string): void };
}

interface StartRequest {
  kind: JobKind;
  attempt: string;
  prediction: number;
  /** Hash of the content the user confirmed. */
  confirm?: string;
}

type StartOutcome =
  | { code: 202; body: { job: string } }
  | { code: 409; body: { error: string; running: string } }
  | { code: 422 | 428 | 502; body: { error: string } };

export interface AgentJobs {
  start(scope: LoadedScope, req: StartRequest): Promise<StartOutcome>;
  /** What the page shows for each prediction of this checkout, keyed `<attempt>#<index>`. */
  agents(scope: LoadedScope): Map<string, SimAgent>;
  /** The user answered, undid or stopped sharing: end the suggestion and a running check. Never throws: the answer is already stored. */
  userEvent(scope: LoadedScope, event: SimEvent): void;
  ignore(scope: LoadedScope, job: string): 204 | 404 | 409;
  close(): void;
}

interface OpenJob {
  dir: string;
  job: Job;
  sessionId?: string;
  prompted: boolean;
  /** Waiting for the session, then for its tool. */
  startTimer?: NodeJS.Timeout;
  /** Waiting for a session that went away to come back. */
  reloadTimer?: NodeJS.Timeout;
}
type Timer = "startTimer" | "reloadTimer";

/** A settled user decision about this job's prediction or its whole attempt. */
function targets(e: SimEvent, job: Job): boolean {
  if (e.type === "merge" || e.attempt !== job.attempt) return false;
  if (e.type === "manual-outcome") return e.prediction === job.prediction;
  return e.type === "revert" || e.decision === "decline";
}

/** Where an agent works on a note: the directory it was recorded from when that is a real one of this checkout, else the root. */
export function startDir(toplevel: string, cwdRel: string | undefined): string {
  if (!cwdRel) return toplevel;
  try {
    const real = realpathSync(path.resolve(toplevel, cwdRel));
    const inside = real === toplevel || real.startsWith(`${toplevel}${path.sep}`);
    return inside && statSync(real).isDirectory() && gitInfo(real)?.toplevel === toplevel ? real : toplevel;
  } catch {
    return toplevel;
  }
}

/** Why no agent may work on this prediction, or null. */
function refusal(a: AttemptView | undefined, req: StartRequest): string | null {
  if (!a) return "this is not a fix of this project";
  const p = a.attempt.predicted[req.prediction];
  if (!p) return "the note has no such prediction";
  if (a.status === "reverted") return "the change was marked as undone";
  if (!a.deliverable) return "the note is not shared with agents";
  if (req.kind === "check" && p.kind !== "oracle") return "an agent can check a command, not an error";
  if (HIDDEN.test(p.value)) return "the command contains hidden characters";
  if (req.kind === "fix" && a.outcomes[req.prediction].result !== "missed") return "only a fix that didn't work can be retried";
  return null;
}

export function createAgentJobs(deps: AgentJobsDeps): AgentJobs {
  const { host, logger, agentDir } = deps;
  const open = new Map<string, OpenJob>();
  /** Runs stopped before their session appeared: shut down when it appears after all. */
  const abandoned = new Set<string>();

  const keyOf = (scope: LoadedScope): string => projectKeyOfCommonDir(gitInfo(scope.scopeKey)?.commonDir ?? scope.scopeKey);
  const screenOf = (checkout: string) => ({ homeDir: deps.homeDir, agentDir, toplevel: checkout });
  const isStreaming = (id: string): boolean =>
    host.sessionManager.isConnected?.(id) === true && (host.sessionManager.getSession(id) as { status?: unknown } | undefined)?.status === "streaming";

  const wait = (o: OpenJob, slot: Timer, ms: number, fn: () => void): void => {
    clearTimeout(o[slot]);
    o[slot] = setTimeout(fn, ms);
    o[slot]?.unref?.();
  };
  const clearTimers = (o: OpenJob): void => {
    clearTimeout(o.startTimer);
    clearTimeout(o.reloadTimer);
  };

  async function stopRun(o: OpenJob): Promise<void> {
    const sessionId = o.sessionId ?? readJobFile(o.dir, "claim")?.sessionId;
    if (!sessionId) abandoned.add(o.job.id);
    try {
      if (sessionId && (await host.shutdownSession(sessionId))) return;
      await host.abortSpawnedRun({ ...(sessionId ? { sessionId } : {}), spawnToken: o.job.spawnToken });
    } catch (e) {
      logger.warn(`[sim-plugin] agent job ${o.job.id}: stopping the run failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** Runs in timers too, so it never throws. `detail` goes to the log only: every observer can read the page. */
  function end(o: OpenJob, reason: JobEndReason, opts: { stop?: boolean; detail?: string } = {}): void {
    clearTimers(o);
    try {
      const first = writeJobFile(o.dir, "end", { reason, at: new Date().toISOString() });
      open.delete(o.job.id);
      if (!first) return;
      logger.info(
        `[sim-plugin] agent ${o.job.kind} ended job=${o.job.id} attempt=${o.job.attempt} session=${o.sessionId ?? "none"} reason=${reason}${opts.detail ? ` (${opts.detail.slice(0, 300)})` : ""}`,
      );
    } catch (e) {
      // Without `end.json` the problem stays locked until the next start of the server.
      logger.warn(`[sim-plugin] agent job ${o.job.id} could not be ended (${reason}): ${e instanceof Error ? e.message : String(e)}`);
    }
    if (opts.stop) void stopRun(o);
  }

  /** The session registered: send the prompt only once the extension says that the tool is active. */
  function awaitReady(o: OpenJob, sessionId: string, deadline: number): void {
    if (hasJobFile(o.dir, "end")) return;
    const ready = readJobFile(o.dir, "ready");
    if (!ready) {
      if (Date.now() >= deadline) end(o, "no-extension", { stop: true });
      else wait(o, "startTimer", READY_POLL_MS, () => awaitReady(o, sessionId, deadline));
      return;
    }
    if (!ready.active) return end(o, "tool-removed", { stop: true });
    if (!host.sendToSession(sessionId, JOB_PROMPT)) return end(o, "not-connected", { stop: true });
    o.prompted = true;
    logger.info(`[sim-plugin] agent ${o.job.kind} prompted job=${o.job.id} session=${sessionId}`);
  }

  const bySession = (sessionId: string): OpenJob | undefined => [...open.values()].find((o) => o.sessionId === sessionId);

  const unsubscribe = [
    host.onSessionResolved((sessionId, ref) => {
      const id = (ref[JOB_REF_KEY] as { job?: unknown } | undefined)?.job;
      if (typeof id !== "string") return;
      if (abandoned.delete(id)) {
        void host.shutdownSession(sessionId);
        return;
      }
      const o = open.get(id);
      if (!o || o.sessionId) return; // a re-registration, or a job that is over
      o.sessionId = sessionId;
      clearTimeout(o.startTimer); // it appeared in time
      awaitReady(o, sessionId, Date.now() + READY_MS);
    }),
    host.onEvent((sessionId, event) => {
      if (open.size === 0 || (event as { eventType?: unknown } | undefined)?.eventType !== "agent_settled") return;
      const o = bySession(sessionId);
      if (o?.prompted) end(o, "settled");
    }),
    host.onSessionEnded((sessionId) => {
      const o = bySession(sessionId);
      if (o) wait(o, "reloadTimer", RELOAD_GRACE_MS, () => (isStreaming(sessionId) ? undefined : end(o, "session-ended")));
    }),
  ];

  // Jobs that were open when the server stopped keep their lock until the sessions had time to reconnect.
  for (const dir of listAllJobDirs(agentDir)) {
    const job = hasJobFile(dir, "end") ? undefined : readJobFile(dir, "job");
    if (job) open.set(job.id, { dir, job, sessionId: readJobFile(dir, "claim")?.sessionId, prompted: hasJobFile(dir, "ready") });
  }
  const restored = [...open.values()];
  const settleRestored = (o: OpenJob): void => {
    o.sessionId ??= readJobFile(o.dir, "claim")?.sessionId;
    if (!o.sessionId) end(o, "restart", { stop: true });
    else if (!isStreaming(o.sessionId)) end(o, "restart");
  };
  const isOld = (dir: string): boolean => hasJobFile(dir, "end") && !(Date.now() - Date.parse(readJobFile(dir, "job")?.at ?? "") < KEEP_MS);
  const sweep = setTimeout(() => {
    for (const o of restored.filter((x) => open.has(x.job.id))) settleRestored(o);
    for (const dir of listAllJobDirs(agentDir).filter(isOld)) removeJobDir(dir);
  }, RECONNECT_MS);
  sweep.unref?.();

  /** `job.json` never changes, and the page polls. */
  const jobCache = new Map<string, Job>();
  const jobAt = (dir: string): Job | undefined => {
    const job = jobCache.get(dir) ?? readJobFile(dir, "job");
    if (job) jobCache.set(dir, job);
    return job;
  };
  const jobsOf = (scope: LoadedScope): Array<{ dir: string; job: Job }> =>
    listJobDirs(agentDir, keyOf(scope)).flatMap((dir) => {
      const job = jobAt(dir);
      return job && job.checkout === scope.scopeKey ? [{ dir, job }] : [];
    });

  /** The open job of `problemId` in this checkout. Resolved now, so a merge can't strand the lock. */
  function runningFor(scope: LoadedScope, problemId: string): { sessionId?: string } | undefined {
    const edges = mergeEdges(scope.data.events);
    const hit = jobsOf(scope).find(({ dir, job }) => {
      if (hasJobFile(dir, "end")) return false;
      const own = scope.data.attempts.find((a) => a.id === job.attempt)?.problemId ?? job.problemId;
      return resolveProblemId(own, edges) === problemId;
    });
    return hit && { sessionId: open.get(hit.job.id)?.sessionId ?? readJobFile(hit.dir, "claim")?.sessionId };
  }

  function lastSuggestion(scope: LoadedScope, req: StartRequest): JobSuggestion | undefined {
    for (const { dir, job } of jobsOf(scope).reverse()) {
      if (job.kind !== "check" || job.attempt !== req.attempt || job.prediction !== req.prediction) continue;
      const s = readSuggestion(dir, screenOf(job.checkout));
      if (s) return s;
    }
    return undefined;
  }

  const refuse = (code: 422 | 428, scope: LoadedScope, req: StartRequest, error: string): StartOutcome => {
    logger.info(`[sim-plugin] agent ${req.kind} refused attempt=${req.attempt} cwd=${scope.scopeKey}: ${error}`);
    return { code, body: { error } };
  };

  /** Everything up to the stored `job.json` is synchronous: that file is the lock. */
  function reserve(scope: LoadedScope, req: StartRequest): StartOutcome | OpenJob {
    const view = scope.problems.flatMap((p) => p.attempts).find((a) => a.attempt.id === req.attempt);
    const why = refusal(view, req);
    if (why || !view) return refuse(422, scope, req, why ?? "unknown note");
    const running = runningFor(scope, view.resolvedProblemId);
    if (running) {
      logger.info(`[sim-plugin] agent ${req.kind} refused attempt=${req.attempt} cwd=${scope.scopeKey}: already running`);
      return { code: 409, body: { error: "an agent is already working on this problem", running: running.sessionId ?? "starting" } };
    }
    const a = view.attempt;
    const commonDir = gitInfo(scope.scopeKey)?.commonDir ?? scope.scopeKey;
    const confirmed = req.confirm === undefined ? recordedHere(agentDir, commonDir, a) : req.confirm === contentHash(a);
    if (!confirmed) return refuse(428, scope, req, "read and confirm the note first: its content was not recorded on this computer");
    const o = createJob(scope, req, view, commonDir);
    writeJobFile(o.dir, "job", o.job);
    open.set(o.job.id, o);
    return o;
  }

  /** What the session gets, taken from the content that was just checked. */
  function createJob(scope: LoadedScope, req: StartRequest, view: AttemptView, commonDir: string): OpenJob {
    const a = view.attempt;
    const id = newJobId();
    const last = req.kind === "fix" ? lastSuggestion(scope, req) : undefined;
    const job: Job = {
      id,
      kind: req.kind,
      at: new Date().toISOString(),
      checkout: scope.scopeKey,
      cwd: startDir(scope.scopeKey, a.provenance.cwdRel),
      attempt: a.id,
      prediction: req.prediction,
      predicted: { kind: a.predicted[req.prediction].kind, value: a.predicted[req.prediction].value }, // nothing else is shown or screened
      problemId: view.resolvedProblemId,
      note: {
        problem: a.problemName,
        ...(a.problemDescription ? { description: a.problemDescription } : {}),
        cause: a.rationale,
        change: a.what,
        files: a.files,
        recordedAt: a.at,
        ...(a.provenance.model ? { model: a.provenance.model } : {}),
      },
      ...(last ? { lastSuggestion: last } : {}),
      seenEvents: scope.data.events.filter((e) => e.type !== "merge" && e.attempt === a.id).map((e) => e.id),
      spawnToken: randomUUID(),
    };
    return { dir: jobDir(agentDir, projectKeyOfCommonDir(commonDir), id), job, prompted: false };
  }

  /** The user has decided since the job started, here or through a file that arrived. */
  const isSettled = (scope: LoadedScope, dir: string, job: Job): boolean =>
    hasJobFile(dir, "decision") || scope.data.events.some((e) => targets(e, job) && !job.seenEvents.includes(e.id));

  /** What one job has to say about its prediction, or null. */
  function describe(scope: LoadedScope, dir: string, job: Job): SimAgent | null {
    const over = hasJobFile(dir, "end");
    const sessionId = open.get(job.id)?.sessionId ?? readJobFile(dir, "claim")?.sessionId;
    const base = { job: job.id, kind: job.kind, ...(sessionId ? { sessionId } : {}) };
    // A retry works on whatever the user decides about the first try.
    if (job.kind === "fix" && !over) return { ...base, phase: "running" };
    if (isSettled(scope, dir, job) || hasJobFile(dir, "recorded")) return null;
    const suggestion = job.kind === "check" ? readSuggestion(dir, screenOf(job.checkout)) : undefined;
    if (suggestion) return { ...base, phase: "suggested", suggestion };
    return over ? { ...base, phase: "stopped", reason: readJobFile(dir, "end")?.reason } : { ...base, phase: "running" };
  }

  function decide(dir: string, job: Job, event: SimEvent): void {
    const action = event.type === "revert" ? "reverted" : event.type === "review" ? "declined" : "answered";
    writeJobFile(dir, "decision", { action, at: new Date().toISOString() });
    const o = open.get(job.id);
    if (o) end(o, "answered", { stop: true });
  }

  return {
    async start(scope, req) {
      const o = reserve(scope, req);
      if ("code" in o) return o;
      const { job } = o;
      wait(o, "startTimer", NO_SESSION_MS, () => end(o, "no-session", { stop: true }));
      let error: string | undefined;
      try {
        const r = await host.spawnSession({
          cwd: job.cwd,
          name: SESSION_NAME[job.kind],
          scope: {
            ...(job.kind === "check" ? { tools: CHECK_TOOLS, noMcp: true, noSkills: true } : {}),
            extensionConfig: { sim: { job: job.id } },
          },
          pluginRef: { [JOB_REF_KEY]: { job: job.id } },
          spawnToken: job.spawnToken,
        });
        if (!r.success) error = r.message ?? "the session could not be started";
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      }
      if (error !== undefined) {
        end(o, "start-failed", { detail: error });
        return { code: 502, body: { error } };
      }
      logger.info(`[sim-plugin] agent ${job.kind} started job=${job.id} attempt=${job.attempt} cwd=${job.cwd}`);
      return { code: 202, body: { job: job.id } };
    },

    agents(scope) {
      const out = new Map<string, SimAgent | null>();
      for (const { dir, job } of jobsOf(scope).reverse()) {
        const key = `${job.attempt}#${job.prediction}`;
        if (!out.has(key)) out.set(key, describe(scope, dir, job)); // only the newest job of a prediction speaks
      }
      return new Map([...out].filter((e): e is [string, SimAgent] => e[1] !== null));
    },

    userEvent(scope, event) {
      try {
        for (const { dir, job } of jobsOf(scope)) if (job.kind === "check" && targets(event, job)) decide(dir, job, event);
      } catch (e) {
        logger.warn(`[sim-plugin] ending the check of an answered prediction failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    },

    ignore(scope, id) {
      const hit = jobsOf(scope).find((j) => j.job.id === id);
      if (!hit) return 404;
      const o = open.get(id);
      if (o && hit.job.kind === "fix") return 409;
      writeJobFile(hit.dir, "decision", { action: "ignored", at: new Date().toISOString() });
      if (o) end(o, "answered", { stop: true });
      return 204;
    },

    close() {
      for (const off of unsubscribe) off();
      clearTimeout(sweep);
      for (const o of open.values()) clearTimers(o);
    },
  };
}
