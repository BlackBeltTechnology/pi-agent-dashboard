/**
 * The `/api/sim/*` routes over a real repository and store, with a fake host (spawn, prompt, shutdown,
 * session list, events). `session()` plays the extension's part by writing the job's files.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  type Attempt,
  createAttempt,
  jobDir,
  listAllJobDirs,
  type Prediction,
  projectKey,
  readJobFile,
  writeJobFile,
} from "@blackbelt-technology/pi-dashboard-sim-extension/core";
import Fastify, { type FastifyInstance } from "fastify";
import { vi } from "vitest";
import type { SimAgent, SimProblemDetail } from "../../../shared/types.js";
import { type AgentJobs, type AgentJobsDeps, createAgentJobs } from "../../agent-jobs.js";
import { mountSimRoutes } from "../../sim-routes.js";

const cleanups: Array<() => unknown> = [];
export async function cleanupAgentWorlds(): Promise<void> {
  for (const c of cleanups.splice(0).reverse()) await c();
}

const tmp = (): string => {
  const d = realpathSync(mkdtempSync(path.join(tmpdir(), "sim-agent-")));
  cleanups.push(() => rmSync(d, { recursive: true, force: true }));
  return d;
};

export const ORACLE: Prediction = { kind: "oracle", value: "npm test" };
type SpawnResult = Awaited<ReturnType<AgentJobsDeps["host"]["spawnSession"]>>;

export function agentWorld() {
  const root = path.join(tmp(), "p");
  mkdirSync(path.join(root, ".pi/skills/x"), { recursive: true });
  writeFileSync(path.join(root, ".pi/skills/x/SKILL.md"), "x");
  execFileSync("git", ["init", "-q"], { cwd: root });
  const home = tmp();
  const agentDir = path.join(home, ".pi", "agent");
  mkdirSync(path.join(agentDir, "skills/g"), { recursive: true });
  writeFileSync(path.join(agentDir, "skills/g/SKILL.md"), "x");

  const sessions = new Map<string, { status: string; connected: boolean }>();
  const lines: string[] = [];
  const spawn = vi.fn(async (_o: Record<string, unknown>): Promise<SpawnResult> => ({ success: true }));
  const send = vi.fn((_id: string, _text: string) => true);
  const shutdown = vi.fn(async (_id: string) => true);
  const abort = vi.fn(async (_a: { sessionId?: string; spawnToken?: string }) => true);

  /** One dashboard server process; `restart()` replaces it, the files stay. */
  const boot = () => {
    const on = { resolved: [] as Array<(id: string, ref: Record<string, unknown>) => void>, event: [] as Array<(id: string, e: unknown) => void>, ended: [] as Array<(id: string) => void> };
    const sub = <T>(list: T[]) => (h: T) => {
      list.push(h);
      return () => void list.splice(list.indexOf(h), 1);
    };
    const jobs: AgentJobs = createAgentJobs({
      agentDir,
      homeDir: home,
      host: {
        spawnSession: spawn as unknown as AgentJobsDeps["host"]["spawnSession"],
        sendToSession: send,
        shutdownSession: shutdown,
        abortSpawnedRun: abort,
        onSessionResolved: sub(on.resolved),
        onEvent: sub(on.event),
        onSessionEnded: sub(on.ended),
        sessionManager: { getSession: (id) => sessions.get(id), isConnected: (id) => sessions.get(id)?.connected === true },
      },
      logger: { info: (m) => void lines.push(m), warn: (m) => void lines.push(m) },
    });
    const app: FastifyInstance = Fastify();
    mountSimRoutes(app, { agentDir, knownCwds: () => [root], homeDir: home, jobs });
    cleanups.push(async () => {
      jobs.close();
      await app.close();
    });
    return { on, jobs, app };
  };
  let server = boot();

  const dirOf = (job: string) => jobDir(agentDir, projectKey(root), job);
  const q = `cwd=${encodeURIComponent(root)}`;
  const inject = async (method: "GET" | "POST", url: string, payload?: Record<string, unknown>) => {
    const r = await server.app.inject({ method, url: `${url}?${q}`, ...(payload ? { payload } : {}) });
    return { code: r.statusCode, body: r.body ? r.json() : undefined };
  };
  const w = {
    root,
    agentDir,
    sessions,
    lines,
    spawn,
    send,
    shutdown,
    abort,
    dirOf,
    inject,
    restart: () => {
      server.jobs.close();
      server = boot();
    },
    record: (over: Record<string, unknown> = {}, name = "P"): Attempt =>
      createAttempt(
        { problem: { name }, what: "w", files: [".pi/skills/x/SKILL.md"], rationale: "r", predicted: [ORACLE], ...over },
        { cwd: root, agentDir, homeDir: home, trust: "agent", provenance: { model: "faux-1" } },
      ).attempt,
    /** Change a stored note, as a pull or an editor would. */
    edit: (a: Attempt, over: Record<string, unknown>) => {
      const f = path.join(root, ".pi/sim/attempts", `${a.id}.json`);
      writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, "utf8")), ...over }));
    },
    start: (a: Attempt | string, kind: "check" | "fix" = "check", confirm?: string, prediction = 0) =>
      inject("POST", "/api/sim/agent", { kind, attempt: typeof a === "string" ? a : a.id, prediction, ...(confirm ? { confirm } : {}) }),
    event: (e: Record<string, unknown>) => inject("POST", "/api/sim/events", e),
    mark: (a: Attempt, result: string, prediction = 0) => inject("POST", "/api/sim/events", { type: "manual-outcome", attempt: a.id, prediction, result }),
    detail: async (a: Attempt): Promise<SimProblemDetail> => (await inject("GET", `/api/sim/problems/${a.problemId}`)).body.problem,
    agentOf: async (a: Attempt): Promise<SimAgent | undefined> =>
      (await w.detail(a)).timeline.find((x) => x.id === a.id)?.predictions[0].agent,
    jobs: () => listAllJobDirs(agentDir).map((d) => readJobFile(d, "job")),
    resolve: (session: string, job: string) => {
      for (const h of [...server.on.resolved]) h(session, { simJob: { job } });
    },
    emit: (session: string, eventType: string) => {
      for (const h of [...server.on.event]) h(session, { eventType });
    },
    ended: (session: string) => {
      for (const h of [...server.on.ended]) h(session);
    },
    /** The spawned session registers and the extension takes the job; the caller lets the poll timer run. */
    session: (job: string, id: string, active = true) => {
      sessions.set(id, { status: "streaming", connected: true });
      writeJobFile(dirOf(job), "claim", { sessionId: id, pid: 1, at: "" });
      writeJobFile(dirOf(job), "ready", { active, at: "" });
      w.resolve(id, job);
    },
    /** Start and connect a session; returns the job id. */
    running: async (a: Attempt, id: string, kind: "check" | "fix" = "check"): Promise<string> => {
      const r = await w.start(a, kind);
      if (r.code !== 202) throw new Error(`start failed: ${r.code} ${JSON.stringify(r.body)}`);
      w.session(r.body.job, id);
      return r.body.job;
    },
  };
  return w;
}
