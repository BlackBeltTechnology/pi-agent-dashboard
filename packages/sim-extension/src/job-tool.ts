/**
 * The `sim_job` tool of a session the user started from the SIM page (redesign-sim-page-and-agent-checks,
 * design D3). The job id arrives in one environment variable, which is removed so that nested agent
 * processes don't inherit it; `claim.json` binds the job to this session id AND process id. A reload keeps
 * both, a resume in another process, a fork or a nested agent doesn't. The tool is registered only for a
 * claimed job, never at load: a registered tool named in `--tools` would be active.
 */
import { homedir } from "node:os";
import { Type } from "typebox";
import { gitInfo, projectKey } from "./core/env.js";
import { renderJob } from "./core/job-instructions.js";
import {
  checkSuggestion,
  hasJobFile,
  JOB_ENV,
  JOB_ID_RE,
  type Job,
  jobDir,
  readJobFile,
  SIM_JOB_ENTRY,
  VERDICTS,
  writeJobFile,
} from "./core/jobs.js";

export const JOB_TOOL = "sim_job";

interface Host {
  registerTool(tool: unknown): void;
  appendEntry(customType: string, data?: unknown): void;
  getActiveTools(): string[];
  setActiveTools(names: string[]): void;
}
type BranchEntry = { type: string; customType?: string; data?: unknown };

export interface JobSession {
  /** Take or restore this session's job; call on every `session_start`. */
  start(cwd: string, sessionId: string | undefined, branch: readonly BranchEntry[]): void;
  /** A check whose run is not over: no `sim` tool and no delivery in this session. */
  openCheck(): boolean;
  /** The retry whose first record belongs to the job's problem, until that record is written. */
  openFix(): Job | undefined;
  /** Store what the retry recorded; without an attempt nothing happens. */
  recorded(attempt: string | undefined): void;
  /** Drop the tool once the check is over, so the session is an ordinary one again. */
  release(): void;
}

const now = (): string => new Date().toISOString();

export function createJobSession(pi: Host, agent: string): JobSession {
  let current: { job: Job; dir: string } | undefined;

  const drop = (): void => {
    current = undefined;
    const active = pi.getActiveTools();
    if (active.includes(JOB_TOOL)) pi.setActiveTools(active.filter((n) => n !== JOB_TOOL));
  };

  /** The job directory this session may use, claimed now or by this very process before a reload. */
  const claimed = (cwd: string, sessionId: string | undefined, branch: readonly BranchEntry[]): string | undefined => {
    const fresh = process.env[JOB_ENV];
    delete process.env[JOB_ENV];
    if (!sessionId) return undefined;
    const entry = branch.filter((e) => e.type === "custom" && e.customType === SIM_JOB_ENTRY).pop()?.data as { job?: unknown } | undefined;
    const id = fresh ?? entry?.job;
    if (typeof id !== "string" || !JOB_ID_RE.test(id)) return undefined;
    const dir = jobDir(agent, projectKey(cwd), id);
    if (fresh && !hasJobFile(dir, "end") && hasJobFile(dir, "job")) writeJobFile(dir, "claim", { sessionId, pid: process.pid, at: now() });
    const claim = readJobFile(dir, "claim");
    // Checked after the claim: the server may have given up on the session in between.
    return claim?.sessionId === sessionId && claim.pid === process.pid && !hasJobFile(dir, "end") ? dir : undefined;
  };

  const read = (job: Job, dir: string) => {
    if (job.kind === "check" && hasJobFile(dir, "end")) throw new Error("this check is over");
    return { content: renderJob(job).map((text) => ({ type: "text" as const, text })), details: { job: job.id, kind: job.kind } };
  };

  const suggest = (job: Job, dir: string, { verdict, reason, next }: Record<string, unknown>) => {
    if (job.kind !== "check") throw new Error("only a check can suggest a result");
    const r = checkSuggestion({ verdict, reason, ...(next === undefined ? {} : { next }) }, { homeDir: homedir(), agentDir: agent, toplevel: job.checkout });
    if (!r.ok) throw new Error(`suggestion refused: ${r.error}`);
    if (hasJobFile(dir, "end") || hasJobFile(dir, "decision")) throw new Error("suggestion refused: the check is over");
    if (!writeJobFile(dir, "suggestion", { ...r.suggestion, at: now() })) throw new Error("suggestion refused: a result was already suggested");
    return { content: [{ type: "text" as const, text: "Suggested. The user decides. You are done; stop here." }], details: { job: job.id } };
  };

  const execute = async (_id: string, params: Record<string, unknown>) => {
    if (!current) throw new Error("this session has no task");
    if (params.action === "read") return read(current.job, current.dir);
    if (params.action === "suggest") return suggest(current.job, current.dir, params);
    throw new Error("action must be read or suggest");
  };

  const register = (): void =>
    pi.registerTool({
      name: JOB_TOOL,
      label: "SIM task",
      description:
        "The task the user started this session for. `read` returns the instructions, the note and the command. " +
        "`suggest` (checks only, once) sends the user a suggested result; it changes nothing by itself.",
      parameters: Type.Object({
        action: Type.Union([Type.Literal("read"), Type.Literal("suggest")]),
        verdict: Type.Optional(Type.Union(VERDICTS.map((v) => Type.Literal(v)))),
        reason: Type.Optional(Type.String({ description: "Why, in one to three plain sentences" })),
        next: Type.Optional(Type.String({ description: "Only with missed: one concrete next step" })),
      }),
      execute,
    });

  return {
    start(cwd, sessionId, branch) {
      const dir = claimed(cwd, sessionId, branch);
      const job = dir ? readJobFile(dir, "job") : undefined;
      if (!dir || !job || job.checkout !== gitInfo(cwd)?.toplevel) {
        drop();
        return;
      }
      current = { job, dir };
      register();
      // The mark comes before `ready`: no prompted check may lack it (the observer skips checks by it).
      const marked = branch.some((e) => e.customType === SIM_JOB_ENTRY && (e.data as { job?: unknown } | undefined)?.job === job.id);
      if (!marked) pi.appendEntry(SIM_JOB_ENTRY, { job: job.id, kind: job.kind });
      writeJobFile(dir, "ready", { active: pi.getActiveTools().includes(JOB_TOOL), at: now() });
    },
    openCheck: () => current?.job.kind === "check" && !hasJobFile(current.dir, "end"),
    openFix: () => (current?.job.kind === "fix" && !hasJobFile(current.dir, "recorded") ? current.job : undefined),
    recorded(attempt) {
      if (current && attempt) writeJobFile(current.dir, "recorded", { attempt, at: now() });
    },
    release() {
      if (current?.job.kind === "check" && hasJobFile(current.dir, "end")) drop();
    },
  };
}
