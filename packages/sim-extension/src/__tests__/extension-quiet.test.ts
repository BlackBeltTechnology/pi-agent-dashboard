// F1: a session that never edits the harness pays nothing — no tool declaration,
// no injection, no session JSONL read. See change: add-self-improvement-memory.
import * as fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { repo, tmp } from "./helpers/fixtures.js";

const reads: string[] = [];
vi.mock("node:fs", async (orig) => {
  const actual = await orig<typeof import("node:fs")>();
  const spy = (fn: (...a: unknown[]) => unknown) =>
    (...args: unknown[]) => {
      reads.push(String(args[0]));
      return fn(...args);
    };
  const mocked = {
    ...actual,
    readFileSync: spy(actual.readFileSync as never),
    createReadStream: spy(actual.createReadStream as never),
    openSync: spy(actual.openSync as never),
  };
  return { ...mocked, default: mocked };
});

describe("F1 quiet sessions", () => {
  let prev: string | undefined;
  beforeAll(() => {
    prev = process.env.PI_CODING_AGENT_DIR;
    process.env.PI_CODING_AGENT_DIR = path.join(tmp(), "agent");
  });
  afterAll(() => {
    if (prev === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = prev;
  });

  it("only src/ edits: inactive tool, no setActiveTools(sim), no message, no JSONL read", async () => {
    const { fakePi } = await import("./helpers/fake-pi.js");
    const r = repo("p", { "src/a.ts": "x" });
    const f = fakePi({ cwd: r });
    reads.length = 0;
    await f.fire("session_start", { reason: "startup" });
    await f.edit("src/a.ts");
    await f.edit("src/a.ts", "write");
    await f.fire("agent_end");
    const tool = f.tools.get("sim")!;
    expect(tool.defaultActive).toBe(false);
    expect(tool.promptSnippet).toBeUndefined();
    expect(tool.promptGuidelines).toBeUndefined();
    expect(f.setCalls.flat()).not.toContain("sim");
    expect(f.sent).toHaveLength(0);
    expect(f.appended).toHaveLength(0);
    expect(reads.filter((p) => p.endsWith(".jsonl"))).toEqual([]);
    expect(fs.existsSync(path.join(r, ".pi/sim"))).toBe(false);
    // The spy is live (non-vacuous): a real .jsonl read is captured.
    const probe = path.join(tmp(), "s.jsonl");
    fs.writeFileSync(probe, "{}\n");
    fs.readFileSync(probe, "utf8");
    expect(reads).toContain(probe);
  });
});
