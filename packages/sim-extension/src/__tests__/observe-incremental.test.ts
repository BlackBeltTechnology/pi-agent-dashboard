// E29: an unchanged corpus reads 0 session JSONL files (fs spy); one append reads exactly 1.
import * as fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createAttempt } from "../core/attempt.js";
import { clearGitCache } from "../core/env.js";
import { readSignalCache, writeSignalCache } from "../core/observe/cache.js";
import { runObservation } from "../core/observe/run.js";
import { outcomesDirFor, readOutcome } from "../core/outcome-store.js";
import { baseRecord, ctxFor, repo, tmp } from "./helpers/fixtures.js";
import { HOUR, writeSession } from "./helpers/sessions.js";

const jsonlReads: string[] = [];
vi.mock("node:fs", async (orig) => {
  const actual = await orig<typeof import("node:fs")>();
  const readFileSync = ((p: fs.PathOrFileDescriptor, ...rest: unknown[]) => {
    if (String(p).endsWith(".jsonl")) jsonlReads.push(String(p));
    return (actual.readFileSync as (...a: unknown[]) => unknown)(p, ...rest);
  }) as typeof actual.readFileSync;
  const mocked = { ...actual, readFileSync };
  return { ...mocked, default: mocked };
});

describe("E29 incremental observation", () => {
  it("second run reads 0 JSONL files; after one append exactly 1", async () => {
    clearGitCache();
    const at = new Date("2026-01-10T00:00:00Z");
    const r = repo();
    const agent = path.join(tmp(), "agent");
    createAttempt(baseRecord(), ctxFor(r, agent, { now: at }));
    const dir = path.join(agent, "sessions", "--p--");
    const files = Array.from({ length: 5 }, (_, i) =>
      writeSession(dir, { cwd: r, start: new Date(at.getTime() + i * HOUR), end: new Date(at.getTime() + i * HOUR + 1000) }),
    );
    jsonlReads.length = 0;
    await runObservation({ agentDir: agent, env: {} });
    expect(new Set(jsonlReads).size).toBe(5);
    jsonlReads.length = 0;
    const second = await runObservation({ agentDir: agent, env: {} });
    expect(jsonlReads).toEqual([]);
    expect(second.filesRead).toBe(0);
    fs.appendFileSync(files[2], `${JSON.stringify({ type: "message", id: "z", timestamp: new Date().toISOString(), message: { role: "assistant", content: [] } })}\n`);
    jsonlReads.length = 0;
    await runObservation({ agentDir: agent, env: {} });
    expect(jsonlReads).toEqual([files[2]]);
  });
});

// Folded from openspec/changes/redesign-sim-page-and-agent-checks/test-plan.md: #P1.
describe("P1 incremental run with a check session (signal cache version 3)", () => {
  it("the second run reads 0 files", async () => {
    clearGitCache();
    const at = new Date("2026-01-10T00:00:00Z");
    const r = repo();
    const agent = path.join(tmp(), "agent");
    createAttempt(baseRecord(), ctxFor(r, agent, { now: at }));
    const dir = path.join(agent, "sessions", "--p--");
    for (let i = 0; i < 5; i++)
      writeSession(dir, { cwd: r, start: new Date(at.getTime() + i * HOUR), end: new Date(at.getTime() + i * HOUR + 1000), ...(i === 4 ? { job: "check" as const } : {}) });
    expect((await runObservation({ agentDir: agent, env: {} })).filesRead).toBe(5);
    expect(readSignalCache(agent).version).toBe(3);
    expect(Object.values(readSignalCache(agent).files).filter((f) => f.check)).toHaveLength(1);
    jsonlReads.length = 0;
    const second = await runObservation({ agentDir: agent, env: {} });
    expect([jsonlReads.length, second.filesRead]).toEqual([0, 0]);
    expect(second.durationMs).toBeLessThanOrEqual(30_000);
  });
});

describe("E38 signal cache version bump (add-session-step-table)", () => {
  it("a version-1 cache holding ok:true for a flag-less run is discarded and re-read as ok:null", async () => {
    clearGitCache();
    const at = new Date("2026-01-10T00:00:00Z");
    const r = repo();
    const agent = path.join(tmp(), "agent");
    createAttempt(baseRecord(), ctxFor(r, agent, { now: at }));
    const dir = path.join(agent, "sessions", "--p--");
    const file = writeSession(dir, {
      cwd: r,
      start: new Date(at.getTime() + HOUR),
      end: new Date(at.getTime() + 2 * HOUR),
      bash: [{ command: "npm test", ok: null, at: new Date(at.getTime() + HOUR + 1000) }],
    });
    await runObservation({ agentDir: agent, env: {} });
    const fresh = readSignalCache(agent);
    expect(fresh.version).toBe(3);
    // simulate the stale pre-fix cache: version 1, flag-less run read as ok:true
    const stale = JSON.parse(JSON.stringify(fresh)) as typeof fresh;
    stale.version = 1;
    for (const f of Object.values(stale.files)) for (const o of f.oracleRuns) (o as { ok: boolean | null }).ok = true;
    writeSignalCache(agent, stale);
    jsonlReads.length = 0;
    await runObservation({ agentDir: agent, env: {} });
    expect(jsonlReads).toEqual([file]);
    const after = readSignalCache(agent);
    expect(after.version).toBe(3);
    expect(Object.values(after.files)[0].oracleRuns[0].ok).toBeNull();
  });
});

// Folded from openspec/changes/redesign-sim-page-and-agent-checks/test-plan.md: #E5.
describe("E5 a check joined with && that was stored as pending", () => {
  it("is fixed by a normal run (no redo) once the same command passed", async () => {
    clearGitCache();
    const now = Date.now();
    const at = new Date(now - 3 * 24 * HOUR);
    const r = repo();
    const agent = path.join(tmp(), "agent");
    const joined = "npm run build && npm test";
    const { attempt } = createAttempt(baseRecord({ predicted: [{ kind: "oracle", value: joined }] }), ctxFor(r, agent, { now: at }));
    const dir = path.join(agent, "sessions", "--p--");
    writeSession(dir, { cwd: r, start: new Date(at.getTime() + HOUR), end: new Date(at.getTime() + 2 * HOUR) });
    await runObservation({ agentDir: agent, env: {} });
    const outcomes = outcomesDirFor(agent, "project", path.join(r, ".git"));
    expect(readOutcome(outcomes, attempt.id)?.predictions[0].result).toBe("pending");
    const run = new Date(at.getTime() + 4 * HOUR);
    writeSession(dir, { cwd: r, start: new Date(at.getTime() + 3 * HOUR), end: new Date(at.getTime() + 5 * HOUR), bash: [{ command: joined, ok: true, at: run }] });
    await runObservation({ agentDir: agent, env: {} });
    expect(readOutcome(outcomes, attempt.id)?.predictions[0].result).toBe("fixed");
  });
});
