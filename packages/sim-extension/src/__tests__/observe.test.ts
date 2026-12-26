// Observation (test-plan E19–E30). See change: add-self-improvement-memory.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createAttempt } from "../core/attempt.js";
import { clearGitCache, gitInfo, projectKeyOfCommonDir } from "../core/env.js";
import { pooledCounts, recurrenceResult, windowCounts } from "../core/observe/recurrence.js";
import { runObservation } from "../core/observe/run.js";
import { extractSignals, listSessionFiles, sessionRoots } from "../core/observe/sessions.js";
import { outcomesDirFor, readOutcome } from "../core/outcome-store.js";
import { deriveProblems, outcomeDirLookup } from "../core/problems.js";
import { readScope, writeEvent } from "../core/store.js";
import { baseRecord, ctxFor, git, repo, tmp } from "./helpers/fixtures.js";
import { DAY, HOUR, writeSession } from "./helpers/sessions.js";

const N = 20;

describe("E19 recurrence decision table", () => {
  const young = 1 * DAY;
  it.each([
    [{ cb: 3, nb: 20, ca: 0, na: 20 }, young, "fixed"],
    [{ cb: 10, nb: 20, ca: 2, na: 20 }, young, "reduced"],
    [{ cb: 10, nb: 20, ca: 5, na: 20 }, young, "reduced"],
    [{ cb: 10, nb: 20, ca: 6, na: 20 }, young, "missed"],
    [{ cb: 4, nb: 20, ca: 4, na: 20 }, young, "missed"],
    [{ cb: 1, nb: 20, ca: 0, na: 20 }, young, "inconclusive"],
    [{ cb: 3, nb: 20, ca: 0, na: 5 }, 30 * DAY, "fixed"],
    [{ cb: 3, nb: 20, ca: 0, na: 0 }, 30 * DAY, "inconclusive"],
    [{ cb: 3, nb: 20, ca: 0, na: 19 }, 29 * DAY, "pending"],
  ])("%j age %d → %s", (c, age, want) => {
    expect(recurrenceResult(c, N, age)).toBe(want);
  });
});

describe("E20 windows exclude spanning and active sessions", () => {
  it("recording + spanning sessions in neither window; a 10-minute-old session not counted", () => {
    const now = Date.parse("2026-03-01T00:00:00Z");
    const at = "2026-02-20T12:00:00.000Z";
    const mk = (start: number, end: number, sig = false) => ({
      startedAt: new Date(start).toISOString(),
      endedAt: new Date(end).toISOString(),
      signatures: sig ? ["err:bash:enoent"] : [],
    });
    const t = Date.parse(at);
    const sessions = [
      mk(t - HOUR, t + HOUR, true), // recording session (spans the attempt, hits after record)
      mk(t - 2 * DAY, t + 2 * DAY, true), // spanning
      ...Array.from({ length: 19 }, (_, i) => mk(t + DAY + i * HOUR, t + DAY + i * HOUR + 1000)),
      mk(now - 20 * 60 * 1000, now - 10 * 60 * 1000), // last entry 10 min ago → still active
      ...Array.from({ length: 3 }, (_, i) => mk(t - 5 * DAY + i, t - 4 * DAY + i, true)),
    ];
    const c = windowCounts(sessions, at, "err:bash:enoent", N, now);
    expect(c).toEqual({ nb: 3, cb: 3, na: 19, ca: 0 });
    expect(recurrenceResult(c, N, now - t)).toBe("pending");
  });
});

describe("E21 unrecovered failures are signatures", () => {
  it("a bash error with no retry yields err:bash:<class>", () => {
    const dir = tmp();
    const f = writeSession(dir, {
      cwd: "/x",
      start: new Date("2026-01-01T00:00:00Z"),
      end: new Date("2026-01-01T01:00:00Z"),
      errors: [{ tool: "bash", text: "ENOENT: no such file or directory" }],
    });
    const s = extractSignals({ path: f, size: 0, mtimeMs: 0 });
    expect(s.signatures).toEqual(["err:bash:enoent"]);
    expect(s.cwd).toBe("/x");
    expect(s.endedAt).toBe("2026-01-01T01:00:00.000Z");
  });
});

describe("E22 global recurrence pools affected projects only", () => {
  it("Q (cb 0) is excluded even with later hits", () => {
    const pooled = pooledCounts({
      P: { nb: 20, cb: 3, na: 20, ca: 0 },
      R: { nb: 20, cb: 2, na: 20, ca: 1 },
      Q: { nb: 20, cb: 0, na: 50, ca: 50 },
    });
    expect(pooled).toEqual({ nb: 40, cb: 5, na: 40, ca: 1 });
  });
});

/** A project repo + agent dir + sessions root with one attempt recorded at `at`. */
function world(at: Date, predicted: unknown[]) {
  clearGitCache();
  const r = repo();
  const agent = path.join(tmp("sim-obs-"), "agent");
  const sessions = path.join(agent, "sessions", "--p--");
  const { attempt } = createAttempt(baseRecord({ predicted }), ctxFor(r, agent, { now: at }));
  const commonDir = gitInfo(r)!.commonDir;
  const outDir = outcomesDirFor(agent, "project", commonDir);
  return { r, agent, sessions, attempt, commonDir, outDir };
}

describe("oracle outcomes (E24, E25)", () => {
  it("E24 latest run wins (fail day 2, ok day 5 → fixed); no run by day 31 → inconclusive", async () => {
    const at = new Date("2026-01-01T00:00:00Z");
    const w = world(at, [{ kind: "oracle", value: "npm test" }]);
    writeSession(w.sessions, { cwd: w.r, start: new Date(at.getTime() + DAY), end: new Date(at.getTime() + 6 * DAY), bash: [
      { command: "npm test", ok: false, at: new Date(at.getTime() + 2 * DAY) },
      { command: "npm test", ok: true, at: new Date(at.getTime() + 5 * DAY) },
    ] });
    const other = createAttempt(baseRecord({ problem: { name: "Other" }, predicted: [{ kind: "oracle", value: "npm run lint" }] }), ctxFor(w.r, w.agent, { now: at }));
    await runObservation({ agentDir: w.agent, env: {}, now: at.getTime() + 31 * DAY });
    expect(readOutcome(w.outDir, w.attempt.id)?.predictions[0].result).toBe("fixed");
    expect(readOutcome(w.outDir, other.attempt.id)?.predictions[0].result).toBe("inconclusive");
  });

  it("E25 the recording session's own later npm test counts", async () => {
    const at = new Date("2026-01-01T00:00:00Z");
    const w = world(at, [{ kind: "oracle", value: "npm test" }]);
    writeSession(w.sessions, { cwd: w.r, start: new Date(at.getTime() - HOUR), end: new Date(at.getTime() + HOUR), bash: [
      { command: "npm test", ok: true, at: new Date(at.getTime() + 30 * 60 * 1000) },
    ] });
    await runObservation({ agentDir: w.agent, env: {}, now: at.getTime() + 2 * DAY });
    expect(readOutcome(w.outDir, w.attempt.id)?.predictions[0].result).toBe("fixed");
  });
});

describe("oracle outcomes: absent isError is unknown (add-session-step-table E36, E37)", () => {
  it("E36 oracleRuns[].ok is false / true / null for isError true / false / absent", () => {
    const dir = tmp();
    const t0 = new Date("2026-01-01T00:00:00Z");
    const f = writeSession(dir, {
      cwd: "/x",
      start: t0,
      end: new Date(t0.getTime() + 5 * HOUR),
      bash: [
        { command: "npm test", ok: false, at: new Date(t0.getTime() + HOUR) },
        { command: "npm test", ok: true, at: new Date(t0.getTime() + 2 * HOUR) },
        { command: "npm test", ok: null, at: new Date(t0.getTime() + 3 * HOUR) },
      ],
    });
    const s = extractSignals({ path: f, size: 0, mtimeMs: 0 });
    expect(s.oracleRuns.map((r) => r.ok)).toEqual([false, true, null]);
  });

  it("E37 a flag-less later run is pending then inconclusive, never fixed", async () => {
    const at = new Date("2026-01-01T00:00:00Z");
    const w = world(at, [{ kind: "oracle", value: "npm test" }]);
    writeSession(w.sessions, { cwd: w.r, start: new Date(at.getTime() + DAY), end: new Date(at.getTime() + 3 * DAY), bash: [
      { command: "npm test", ok: null, at: new Date(at.getTime() + 2 * DAY) },
    ] });
    await runObservation({ agentDir: w.agent, env: {}, now: at.getTime() + 2 * DAY });
    expect(readOutcome(w.outDir, w.attempt.id)?.predictions[0].result).toBe("pending");
    await runObservation({ agentDir: w.agent, env: {}, now: at.getTime() + 31 * DAY });
    expect(readOutcome(w.outDir, w.attempt.id)?.predictions[0].result).toBe("inconclusive");
  });
});

describe("machine-local, manual override, lifecycle (E26–E28)", () => {
  it("E26 observation leaves the repo clean and writes under <agent-dir>/sim/state/<project-key>/outcomes", async () => {
    const at = new Date("2026-01-01T00:00:00Z");
    const w = world(at, [{ kind: "signature", value: "err:bash:enoent" }]);
    git(w.r, "add", "-A");
    git(w.r, "commit", "-q", "-m", "sim");
    await runObservation({ agentDir: w.agent, env: {}, now: at.getTime() + DAY });
    // no session of the project exists yet → nothing evaluated beyond the pending file
    writeSession(w.sessions, { cwd: w.r, start: new Date(at.getTime() + HOUR), end: new Date(at.getTime() + 2 * HOUR) });
    await runObservation({ agentDir: w.agent, env: {}, now: at.getTime() + DAY });
    expect(git(w.r, "status", "--porcelain")).toBe("");
    expect(w.outDir).toBe(path.join(w.agent, "sim/state", projectKeyOfCommonDir(w.commonDir), "outcomes"));
    expect(readdirSync(w.outDir)).toEqual([`${w.attempt.id}.json`]);
  });

  /** 3 before-sessions with the signature, then `after` clean sessions. */
  function recurrenceWorld(after: number) {
    const at = new Date("2026-01-10T00:00:00Z");
    const w = world(at, [{ kind: "signature", value: "err:bash:enoent" }, { kind: "oracle", value: "npm test" }]);
    for (let i = 0; i < 3; i++)
      writeSession(w.sessions, { cwd: w.r, start: new Date(at.getTime() - (i + 2) * DAY), end: new Date(at.getTime() - (i + 2) * DAY + HOUR), errors: [{ tool: "bash", text: "ENOENT: x" }] });
    const files: string[] = [];
    for (let i = 0; i < after; i++)
      files.push(writeSession(w.sessions, { cwd: w.r, start: new Date(at.getTime() + DAY + i * HOUR), end: new Date(at.getTime() + DAY + i * HOUR + 1000), bash: i === 0 ? [{ command: "npm test", ok: true, at: new Date(at.getTime() + DAY) }] : [] }));
    return { ...w, at, files };
  }

  it("E27 a manual missed overrides an automatic fixed; both stored", async () => {
    const w = recurrenceWorld(20);
    await runObservation({ agentDir: w.agent, env: {}, now: w.at.getTime() + 5 * DAY });
    expect(readOutcome(w.outDir, w.attempt.id)?.predictions[0].result).toBe("fixed");
    writeEvent(path.join(w.r, ".pi/sim"), { type: "manual-outcome", attempt: w.attempt.id, prediction: 0, result: "missed" });
    const [p] = deriveProblems(readScope(path.join(w.r, ".pi/sim")), { screen: {}, outcomes: outcomeDirLookup([w.outDir]) });
    expect(p.attempts[0].outcomes[0]).toMatchObject({ result: "missed", source: "manual", auto: { result: "fixed" } });
  });

  it("E28 pending → observed; a resumed after-window session cannot rewrite a frozen fixed; --redo recomputes", async () => {
    const w = recurrenceWorld(20);
    const problems = () => deriveProblems(readScope(path.join(w.r, ".pi/sim")), { screen: {}, outcomes: outcomeDirLookup([w.outDir]) });
    expect(problems()[0].attempts[0].status).toBe("pending");
    await runObservation({ agentDir: w.agent, env: {}, now: w.at.getTime() + 5 * DAY });
    expect(problems()[0].attempts[0].status).toBe("observed");
    // A resumed after-window session now hits the signature.
    for (const f of w.files.slice(1, 12)) appendFileSync(f, `${JSON.stringify({ type: "message", id: "x", timestamp: new Date(w.at.getTime() + 2 * DAY).toISOString(), message: { role: "toolResult", toolCallId: "nope", toolName: "bash", isError: true, content: [{ type: "text", text: "ENOENT" }] } })}\n${JSON.stringify({ type: "message", id: "y", timestamp: new Date(w.at.getTime() + 2 * DAY).toISOString(), message: { role: "assistant", content: [{ type: "toolCall", id: "nope", name: "bash", arguments: {} }] } })}\n`);
    await runObservation({ agentDir: w.agent, env: {}, now: w.at.getTime() + 5 * DAY });
    expect(readOutcome(w.outDir, w.attempt.id)?.predictions[0].result).toBe("fixed");
    const redo = await runObservation({ agentDir: w.agent, env: {}, now: w.at.getTime() + 5 * DAY, redo: true });
    expect(redo.changed).toBeGreaterThan(0);
    expect(readOutcome(w.outDir, w.attempt.id)?.predictions[0].result).toBe("missed");
  });
});

describe("review B1: global pooling keys projects by common dir", () => {
  it("two projects with the same directory name both count", async () => {
    clearGitCache();
    const at = new Date("2026-01-10T00:00:00Z");
    const a = repo("app");
    const b = repo("app");
    const agent = path.join(tmp(), "agent");
    mkdirSync(path.join(agent, "skills/g"), { recursive: true });
    writeFileSync(path.join(agent, "skills/g/SKILL.md"), "g");
    const { attempt } = createAttempt(baseRecord({ files: [path.join(agent, "skills/g/SKILL.md")] }), ctxFor(a, agent, { now: at }));
    for (const r of [a, b]) {
      const dir = path.join(agent, "sessions", `--${r.replace(/\//g, "-")}--`);
      for (let i = 0; i < 2; i++)
        writeSession(dir, { cwd: r, start: new Date(at.getTime() - (i + 2) * DAY), end: new Date(at.getTime() - (i + 2) * DAY + HOUR), errors: [{ tool: "bash", text: "ENOENT" }] });
    }
    await runObservation({ agentDir: agent, env: {}, now: at.getTime() + DAY });
    const c = readOutcome(outcomesDirFor(agent, "global"), attempt.id)?.predictions[0].counts;
    expect(c).toMatchObject({ nb: 4, cb: 4 });
    expect(Object.keys(c?.perProject ?? {})).toHaveLength(2);
  });
});

describe("E30 session enumeration", () => {
  it("agent sessions, PI_CODING_AGENT_SESSION_DIR and an absolute project sessionDir; empty / vanished cwd dropped", async () => {
    clearGitCache();
    const r = repo();
    const agent = path.join(tmp(), "agent");
    const envDir = tmp("sim-envsess-");
    const projDir = tmp("sim-projsess-");
    mkdirSync(path.join(r, ".pi"), { recursive: true });
    writeFileSync(path.join(r, ".pi/settings.json"), JSON.stringify({ sessionDir: projDir }));
    const start = new Date("2026-01-01T00:00:00Z");
    const end = new Date("2026-01-01T01:00:00Z");
    const a = writeSession(path.join(agent, "sessions", "--p--"), { cwd: r, start, end });
    const b = writeSession(envDir, { cwd: r, start, end });
    const c = writeSession(projDir, { cwd: r, start, end });
    writeSession(path.join(agent, "sessions", "--e--"), { cwd: "", start, end });
    const gone = path.join(tmp(), "gone");
    mkdirSync(gone);
    writeSession(path.join(agent, "sessions", "--g--"), { cwd: gone, start, end });
    rmSync(gone, { recursive: true });
    const env = { PI_CODING_AGENT_SESSION_DIR: envDir };
    const roots = sessionRoots(agent, env, [r]);
    expect(roots).toEqual(expect.arrayContaining([path.join(agent, "sessions"), envDir, projDir]));
    expect(listSessionFiles(roots)).toHaveLength(5);
    const res = await runObservation({ agentDir: agent, env });
    expect(res.sessions).toBe(5);
    // Only the three with a live git cwd are grouped into the project (dropped ones contribute nothing).
    const idx = JSON.parse(readFileSync(path.join(agent, "sim/state/cache", `index-${projectKeyOfCommonDir(gitInfo(r)!.commonDir)}.json`), "utf8"));
    expect(idx.sessions).toHaveLength(3);
    expect(existsSync(a) && existsSync(b) && existsSync(c)).toBe(true);
  });
});

// Folded from openspec/changes/redesign-sim-page-and-agent-checks/test-plan.md: #E6 #E7.
describe("agent check sessions are not evidence", () => {
  const now = Date.now();
  const setup = (predicted: unknown[], ageDays: number) => {
    clearGitCache();
    const r = repo();
    const agent = path.join(tmp(), "agent");
    const at = new Date(now - ageDays * DAY);
    const { attempt } = createAttempt(baseRecord({ predicted }), ctxFor(r, agent, { now: at }));
    const dir = path.join(agent, "sessions", "--p--");
    const result = async () => {
      await runObservation({ agentDir: agent, env: {}, now });
      return readOutcome(outcomesDirFor(agent, "project", gitInfo(r)?.commonDir), attempt.id)?.predictions ?? [];
    };
    return { r, dir, at, agent, result };
  };
  const session = (w: ReturnType<typeof setup>, startMs: number, over: Partial<Parameters<typeof writeSession>[1]>) =>
    writeSession(w.dir, { cwd: w.r, start: new Date(startMs), end: new Date(startMs + HOUR), ...over });

  it("E6 a check, a fork of it and a 120-day-old one leave the prediction pending and count in no window", async () => {
    const w = setup([{ kind: "oracle", value: "npm test" }, { kind: "signature", value: "err:bash:enoent" }], 2);
    const start = now - DAY;
    const bash = [{ command: "npm test", ok: true, at: new Date(start + 1000) }];
    const errors = [{ tool: "bash", text: "ENOENT: no such file" }];
    const check = session(w, start, { job: "check", bash, errors });
    // A fork copies the parent's entries into its own file.
    writeFileSync(path.join(w.dir, "2026-01-01T00-00-00-000Z_fork.jsonl"), readFileSync(check, "utf8"));
    session(w, now - 120 * DAY, { job: "check", errors });
    const [oracle, signature] = await w.result();
    expect(oracle.result).toBe("pending");
    expect(signature.counts).toMatchObject({ nb: 0, na: 0 });
    const index = JSON.parse(readFileSync(path.join(w.agent, "sim/state/cache", `index-${projectKeyOfCommonDir(gitInfo(w.r)?.commonDir ?? "")}.json`), "utf8"));
    expect(index.sessions).toEqual([]);
  });

  it("E7 a retry session counts like any other session", async () => {
    const w = setup([{ kind: "oracle", value: "npm test" }], 2);
    session(w, now - DAY, { job: "fix", bash: [{ command: "npm test", ok: true, at: new Date(now - DAY + 1000) }] });
    expect((await w.result())[0].result).toBe("fixed");
  });
});
