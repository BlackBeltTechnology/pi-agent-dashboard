// pi-sim CLI + worker parity (test-plan E17, E34). See change: add-self-improvement-memory.
/**
 * @structural-pin no source text is asserted: the `.ts` paths are entry points spawned as processes; the reads are JSON / JSONL files the test itself produced.
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { describe, expect, it } from "vitest";
import { createAttempt } from "../core/attempt.js";
import { draftsDir, listDrafts, writeDraft } from "../core/drafts.js";
import { clearGitCache, gitInfo } from "../core/env.js";
import { sha1 } from "../core/ids.js";
import { outcomesDirFor } from "../core/outcome-store.js";
import { readScope } from "../core/store.js";
import { baseRecord, ctxFor, repo, tmp } from "./helpers/fixtures.js";
import { DAY, HOUR, writeSession } from "./helpers/sessions.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.resolve(here, "../cli.ts");
const WORKER = path.resolve(here, "../core/observe/worker.mjs");

function cli(agent: string, cwd: string, ...args: string[]) {
  const r = spawnSync(process.execPath, ["--import", "tsx", CLI, ...args, "--cwd", cwd], {
    encoding: "utf8",
    env: { ...process.env, PI_CODING_AGENT_DIR: agent, PI_CODING_AGENT_SESSION_DIR: "" },
  });
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() };
}

describe("E17 review without the dashboard", () => {
  it("drafts, link (trust:user), mark, dismiss", () => {
    clearGitCache();
    const r = repo();
    const agent = path.join(tmp(), "agent");
    const key = sha1(r);
    const d1 = writeDraft(agent, key, { path: ".pi/skills/x/SKILL.md", scope: "project", tool: "edit", sessionId: "s", provenance: { projectName: "p", model: "faux-1" } });
    const d2 = writeDraft(agent, key, { path: "AGENTS.md", scope: "project", tool: "write", sessionId: "s", provenance: { projectName: "p" } });

    const list = cli(agent, r, "drafts");
    expect(list.code).toBe(0);
    expect(list.out).toContain(d1.id);
    expect(list.out).toContain(".pi/skills/x/SKILL.md");

    const link = cli(agent, r, "link", d1.id, "--problem", "P", "--rationale", "root cause r", "--predict", "err:bash:enoent");
    expect(link.err).toBe("");
    expect(link.code).toBe(0);
    const [a] = readScope(path.join(r, ".pi/sim")).attempts;
    expect(a).toMatchObject({ trust: "user", problemName: "P", files: [".pi/skills/x/SKILL.md"], provenance: { model: "faux-1" } });

    const mark = cli(agent, r, "mark", a.id, "0", "missed");
    expect(mark.code).toBe(0);
    expect(readScope(path.join(r, ".pi/sim")).events).toMatchObject([{ type: "manual-outcome", attempt: a.id, prediction: 0, result: "missed" }]);

    expect(cli(agent, r, "dismiss", d2.id).code).toBe(0);
    expect(listDrafts(agent, key)).toEqual([]);
    expect(readdirSync(draftsDir(agent, key))).toEqual([]);
  });

  it("a refused link keeps the draft and writes nothing", () => {
    clearGitCache();
    const r = repo();
    const agent = path.join(tmp(), "agent");
    const d = writeDraft(agent, sha1(r), { path: ".pi/skills/x/SKILL.md", scope: "project", tool: "edit", provenance: { projectName: "p" } });
    const res = cli(agent, r, "link", d.id, "--problem", "P", "--rationale", "token sk-abcdefgh1234", "--predict", "err:bash:enoent");
    expect(res.code).toBe(1);
    expect(res.err).toMatch(/content screen/);
    expect(listDrafts(agent, sha1(r))).toHaveLength(1);
    expect(existsSync(path.join(r, ".pi/sim/attempts"))).toBe(false);
  });
});

function runWorker(workerData: Record<string, unknown>): Promise<{ kind: string; result?: { changed: number } }> {
  return new Promise((resolve, reject) => {
    const w = new Worker(WORKER, { workerData, execArgv: [] });
    let end: { kind: string } | undefined;
    w.on("message", (m) => {
      if (["result", "error", "cancelled", "load-failed"].includes(m.kind)) end = m;
    });
    w.on("error", reject);
    w.on("exit", () => (end ? resolve(end) : reject(new Error("worker exited without a result"))));
  });
}

describe("E34 CLI and worker entry agree", () => {
  it("identical outcome files on the same corpus; the CLI prints the changed count", async () => {
    clearGitCache();
    const at = new Date(Date.now() - 40 * DAY);
    const r = repo();
    const base = tmp();
    const agentA = path.join(base, "a", "agent");
    const { attempt } = createAttempt(baseRecord({ predicted: [{ kind: "signature", value: "err:bash:enoent" }, { kind: "oracle", value: "npm test" }] }), ctxFor(r, agentA, { now: at }));
    const sessions = path.join(agentA, "sessions", "--p--");
    for (let i = 0; i < 3; i++) writeSession(sessions, { cwd: r, start: new Date(at.getTime() - (i + 2) * DAY), end: new Date(at.getTime() - (i + 2) * DAY + HOUR), errors: [{ tool: "bash", text: "ENOENT" }] });
    for (let i = 0; i < 20; i++) writeSession(sessions, { cwd: r, start: new Date(at.getTime() + DAY + i * HOUR), end: new Date(at.getTime() + DAY + i * HOUR + 1000), bash: i === 3 ? [{ command: "npm test", ok: true, at: new Date(at.getTime() + DAY + 3 * HOUR) }] : [] });
    const agentB = path.join(base, "b", "agent");
    cpSync(agentA, agentB, { recursive: true });

    const res = cli(agentA, r, "observe");
    expect(res.code).toBe(0);
    expect(res.out).toMatch(/2 predictions changed state/);

    const w = await runWorker({ agentDir: agentB, env: {}, windowN: 20 });
    expect(w.kind).toBe("result");
    expect(w.result?.changed).toBe(2);

    const commonDir = gitInfo(r)!.commonDir;
    const read = (agent: string) => {
      const f = JSON.parse(readFileSync(path.join(outcomesDirFor(agent, "project", commonDir), `${attempt.id}.json`), "utf8"));
      return f.predictions.map((p: Record<string, unknown>) => ({ ...p, frozenAt: undefined }));
    };
    expect(read(agentA)).toEqual(read(agentB));
    expect(read(agentA).map((p: { result: string }) => p.result)).toEqual(["fixed", "fixed"]);
  }, 60_000);
});
