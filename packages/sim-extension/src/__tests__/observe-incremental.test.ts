// E29: an unchanged corpus reads 0 session JSONL files (fs spy); one append reads exactly 1.
import * as fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createAttempt } from "../core/attempt.js";
import { clearGitCache } from "../core/env.js";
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
