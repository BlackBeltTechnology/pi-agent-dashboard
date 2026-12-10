// Lazy entry (test-plan #E7): the four combinations of kernel `enabled` × `skills.enabled` against the
// package entry factory with a recording pi, plus a module-graph probe: skills-only mode loads none of
// the kernel graph; kernel mode loads `kernel.js`.
// See change: add-context-manager-skill-search (design D1, task 3.4).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const KERNEL_GRAPH = ["chassis", "registry", "state", "scopes", "blackhole/index", "kernel"] as const;
const loaded = new Set<string>();

let home: string;
let project: string;
let prev: Record<string, string | undefined>;

const writeConfig = (dir: string, body: unknown): void => {
  mkdirSync(join(dir, ".pi", "dashboard"), { recursive: true });
  writeFileSync(join(dir, ".pi", "dashboard", "context_manager.json"), JSON.stringify(body));
};

function recordingPi() {
  const calls = { hooks: [] as string[], tools: [] as string[], commands: [] as string[] };
  const pi = {
    on: (event: string) => void calls.hooks.push(event),
    registerTool: (t: { name: string }) => void calls.tools.push(t.name),
    registerCommand: (name: string) => void calls.commands.push(name),
    getAllTools: () => [],
    getActiveTools: () => [],
    setActiveTools: () => {},
    events: { on: () => {}, emit: () => {} },
  };
  return { pi, calls };
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "cm-entry-home-"));
  project = mkdtempSync(join(tmpdir(), "cm-entry-proj-"));
  prev = { HOME: process.env.HOME, PI_CONTEXT_MANAGER: process.env.PI_CONTEXT_MANAGER, PI_CONTEXT_MANAGER_SKILLS: process.env.PI_CONTEXT_MANAGER_SKILLS };
  process.env.HOME = home;
  delete process.env.PI_CONTEXT_MANAGER;
  delete process.env.PI_CONTEXT_MANAGER_SKILLS;
  vi.spyOn(process, "cwd").mockReturnValue(project);
  loaded.clear();
  vi.resetModules();
  for (const name of KERNEL_GRAPH) {
    vi.doMock(`../${name}.js`, async (importOriginal) => {
      loaded.add(name);
      return importOriginal();
    });
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.doUnmock("../kernel.js");
  for (const [k, v] of Object.entries(prev)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  rmSync(home, { recursive: true, force: true });
  rmSync(project, { recursive: true, force: true });
});

async function load() {
  const { pi, calls } = recordingPi();
  const entry = (await import("../extension.js")).default;
  await entry(pi as never);
  return calls;
}

describe("package entry", () => {
  it("kernel off, skills off: registers nothing and loads no kernel module", async () => {
    const calls = await load();
    expect(calls).toEqual({ hooks: [], tools: [], commands: [] });
    expect([...loaded]).toEqual([]);
  });

  it("kernel off, skills on: exactly the 4 hooks and /context, no kernel module loaded", async () => {
    writeConfig(project, { skills: { enabled: true } });
    const calls = await load();
    expect(calls.hooks.sort()).toEqual(["before_agent_start", "session_shutdown", "session_start", "turn_start"]);
    expect(calls.commands).toEqual(["context"]);
    expect(calls.tools).toEqual([]);
    expect([...loaded]).toEqual([]);
  });

  it("kernel on, skills off: loads the kernel", async () => {
    writeConfig(project, { enabled: true });
    const calls = await load();
    expect(loaded.has("kernel")).toBe(true);
    expect(calls.commands).toContain("context");
  });

  it("kernel on, skills on: loads the kernel, which carries the skills bodies", async () => {
    writeConfig(project, { enabled: true, skills: { enabled: true } });
    const calls = await load();
    expect(loaded.has("kernel")).toBe(true);
    expect(calls.hooks).toContain("before_agent_start");
  });
});
