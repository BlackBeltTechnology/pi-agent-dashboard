/**
 * The `cli_tools` system-prompt section.
 * See change: bundle-agent-cli-tools (test-plan E26-E29, X7).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildCliToolsSection, type CliTool, findCliTools, registerCliToolsPrompt } from "../cli-tools-prompt.js";
import { registerDashboardContextInjector } from "../dashboard-context-injector.js";

const ALL: CliTool[] = ["rg", "fd", "jq", "uv"];

function fakePi() {
  const handlers: Record<string, Array<(e: unknown) => unknown>> = {};
  return {
    on: vi.fn((evt: string, h: (e: unknown) => unknown) => {
      handlers[evt] = [...(handlers[evt] ?? []), h];
    }),
    fire: (evt: string, e?: unknown) => (handlers[evt] ?? []).map((h) => h(e)),
  };
}

interface Options {
  cwd: string;
  selectedTools: string[];
  hiddenTools: string[];
  sections: Record<string, string>;
}
const options = (over: Partial<Options> = {}): Options => ({ cwd: "/x", selectedTools: ["bash"], hiddenTools: [], sections: {}, ...over });

/** The section one turn receives. */
function turn(pi: ReturnType<typeof fakePi>, over?: Partial<Options>): string | undefined {
  const o = options(over);
  expect(pi.fire("before_agent_start", { systemPromptOptions: o }).every((r) => r === undefined)).toBe(true);
  return o.sections.cli_tools;
}

describe("buildCliToolsSection (E26)", () => {
  const names = (text: string | undefined) => /shell: ([^.]*)\./.exec(text ?? "")?.[1];

  it("names exactly the tools present", () => {
    expect(names(buildCliToolsSection(ALL))).toBe("rg, fd, jq, uv");
    expect(names(buildCliToolsSection(["rg", "fd", "jq"]))).toBe("rg, fd, jq");
    expect(names(buildCliToolsSection(["jq", "uv"]))).toBe("jq, uv");
    expect(buildCliToolsSection([])).toBeUndefined();
  });

  it("mentions Python only with uv, and hidden files only with rg or fd", () => {
    expect(buildCliToolsSection(["rg", "fd", "jq"])).not.toMatch(/uv|Python/);
    const noSearch = buildCliToolsSection(["jq", "uv"]);
    expect(noSearch).not.toMatch(/hidden|\brg\b|\bfd\b/);
    expect(noSearch).toContain("Python");
  });

  it("words the hidden-file sentence for a single search tool", () => {
    expect(buildCliToolsSection(["rg"])).toContain("rg skips hidden and gitignored files; for a complete search use `rg --hidden --no-ignore`.");
    expect(buildCliToolsSection(["fd"])).toContain("fd skips hidden and gitignored files; for a complete search use `fd -HI`.");
  });
});

it("all four tools fit in 600 characters, with the flags and the download note (E27)", () => {
  const text = buildCliToolsSection(ALL) as string;
  expect(text.length).toBeLessThanOrEqual(600);
  expect(text).toContain("--hidden --no-ignore");
  expect(text).toContain("-HI");
  expect(text).toContain("download Python");
});

describe("registerCliToolsPrompt", () => {
  it("needs a visible shell tool (E28)", () => {
    const pi = fakePi();
    registerCliToolsPrompt(pi as never, () => true, () => ALL);
    pi.fire("session_start");
    expect(turn(pi, { selectedTools: ["read", "bash"] })).toBeDefined();
    expect(turn(pi, { selectedTools: ["powershell"] })).toBeDefined();
    expect(turn(pi, { selectedTools: ["read"] })).toBeUndefined();
    expect(turn(pi, { selectedTools: ["bash"], hiddenTools: ["bash"] })).toBeUndefined();
  });

  it("does nothing for a stale generation or a malformed event", () => {
    const pi = fakePi();
    let active = true;
    registerCliToolsPrompt(pi as never, () => active, () => ALL);
    pi.fire("session_start");
    expect(pi.fire("before_agent_start", undefined)).toEqual([undefined]);
    expect(pi.fire("before_agent_start", { systemPromptOptions: "nope" })).toEqual([undefined]);
    active = false;
    expect(turn(pi)).toBeUndefined();
  });

  it("a failing lookup leaves the session section and raises nothing (X7)", () => {
    const pi = fakePi();
    registerDashboardContextInjector(pi as never, () => ({ sessionId: "S1", attachedChange: null }), () => true);
    registerCliToolsPrompt(pi as never, () => true, () => {
      throw new Error("EACCES");
    });
    expect(() => pi.fire("session_start")).not.toThrow();
    const o = options();
    pi.fire("before_agent_start", { systemPromptOptions: o });
    expect(Object.keys(o.sections)).toEqual(["dashboard_session"]);
  });
});

describe("findCliTools", () => {
  let dir: string;
  const saved = { PATH: process.env.PATH, PI_CODING_AGENT_DIR: process.env.PI_CODING_AGENT_DIR };
  const suffix = process.platform === "win32" ? ".exe" : "";
  const put = (folder: string, name: string, mode = 0o755) => {
    fs.mkdirSync(path.join(dir, folder), { recursive: true });
    fs.writeFileSync(path.join(dir, folder, name + suffix), "", { mode });
  };

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "find-cli-tools-"));
    process.env.PATH = path.join(dir, "path");
    process.env.PI_CODING_AGENT_DIR = path.join(dir, "agent");
  });
  afterEach(() => {
    process.env.PATH = saved.PATH;
    if (saved.PI_CODING_AGENT_DIR === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = saved.PI_CODING_AGENT_DIR;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("looks in pi's own bin folder and on PATH", () => {
    put("agent/bin", "fd");
    put("path", "jq");
    expect(findCliTools()).toEqual(["fd", "jq"]);
  });

  it("ignores folders and files that cannot be executed", () => {
    fs.mkdirSync(path.join(dir, "path", `rg${suffix}`), { recursive: true });
    if (process.platform !== "win32") put("path", "uv", 0o644);
    expect(findCliTools()).toEqual([]);
  });

  it("keeps the text of the first turn when a tool disappears (E29)", () => {
    for (const tool of ALL) put("path", tool);
    const pi = fakePi();
    registerCliToolsPrompt(pi as never, () => true);
    pi.fire("session_start");
    const first = turn(pi);
    expect(first).toContain("rg, fd, jq, uv");
    fs.rmSync(path.join(dir, "path", `rg${suffix}`));
    expect(turn(pi)).toBe(first);
  });
});
