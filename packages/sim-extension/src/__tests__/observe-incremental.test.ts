// E29: an unchanged corpus reads 0 session JSONL files (fs spy); one append reads exactly 1.
import * as fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createAttempt } from "../core/attempt.js";
import { clearGitCache } from "../core/env.js";
import { readSignalCache, writeSignalCache } from "../core/observe/cache.js";
import { runObservation } from "../core/observe/run.js";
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
    expect(fresh.version).toBe(2);
    // simulate the stale pre-fix cache: version 1, flag-less run read as ok:true
    const stale = JSON.parse(JSON.stringify(fresh)) as typeof fresh;
    stale.version = 1;
    for (const f of Object.values(stale.files)) for (const o of f.oracleRuns) (o as { ok: boolean | null }).ok = true;
    writeSignalCache(agent, stale);
    jsonlReads.length = 0;
    await runObservation({ agentDir: agent, env: {} });
    expect(jsonlReads).toEqual([file]);
    const after = readSignalCache(agent);
    expect(after.version).toBe(2);
    expect(Object.values(after.files)[0].oracleRuns[0].ok).toBeNull();
  });
});
