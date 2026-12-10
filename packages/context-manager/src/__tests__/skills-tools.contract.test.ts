// `skill_search` in the active tool set (test-plan #E35-#E39): per-session lifecycle on pi's real SDK
// (project override, `--tools` allowlist, resume) and on the fake runner (restored tool in an off session,
// reserved name for consumers).
// See change: add-context-manager-skill-search (design D8; tasks 5.10-5.14).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import contextManager from "../extension.js";
import { KERNEL_TOOL_NAMES, registerTool, resetExtensionPoints, SKILLS_TOOL_NAMES } from "../extension-points.js";
import { SKILL_SEARCH, skillSearchDefinition } from "../skills/tool.js";
import { fauxAssistantMessage, type Harness, startHarness } from "./helpers/agent-session.js";
import { createFakePi, fromPiFactory } from "./helpers/fake-pi.js";

let home: string;
let prev: Record<string, string | undefined>;
const open: Harness[] = [];

const writeSkills = (dir: string, skills: Record<string, unknown>): string => {
  mkdirSync(join(dir, ".pi", "dashboard"), { recursive: true });
  const file = join(dir, ".pi", "dashboard", "context_manager.json");
  writeFileSync(file, JSON.stringify({ skills }));
  return file;
};

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "cm-skills-tools-"));
  prev = { HOME: process.env.HOME, PI_CONTEXT_MANAGER: process.env.PI_CONTEXT_MANAGER, PI_CONTEXT_MANAGER_SKILLS: process.env.PI_CONTEXT_MANAGER_SKILLS };
  process.env.HOME = home;
  delete process.env.PI_CONTEXT_MANAGER;
  delete process.env.PI_CONTEXT_MANAGER_SKILLS;
  resetExtensionPoints();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  for (const h of open.splice(0)) h.cleanup();
  vi.restoreAllMocks();
  resetExtensionPoints();
  for (const [k, v] of Object.entries(prev)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  rmSync(home, { recursive: true, force: true });
});

const start = async (opts: Partial<Parameters<typeof startHarness>[0]> = {}): Promise<Harness> => {
  const h = await startHarness({ extensionFactories: [contextManager], script: [fauxAssistantMessage("ok"), fauxAssistantMessage("ok")], ...opts });
  open.push(h);
  return h;
};

describe("skill_search activation", () => {
  it("is active in a session of an enabled process", async () => {
    writeSkills(home, { enabled: true });
    expect((await start()).activeTools()).toContain(SKILL_SEARCH);
  });

  it("is not active when the session's project file turns the feature off (E35)", async () => {
    writeSkills(home, { enabled: true });
    const h = await start({ projectFiles: { ".pi/dashboard/context_manager.json": JSON.stringify({ skills: { enabled: false } }) } });
    expect(h.activeTools()).not.toContain(SKILL_SEARCH);
  });

  it("does not widen a --tools allowlist (E36)", async () => {
    writeSkills(home, { enabled: true });
    const h = await start({ tools: ["read", "grep"] });
    expect(h.activeTools()).not.toContain(SKILL_SEARCH);
  });

  it("is active again on the first run after resume (E37)", async () => {
    writeSkills(home, { enabled: true });
    const first = await start({ persist: true });
    await first.run("one");
    first.dispose();
    const second = await first.resume({ script: [fauxAssistantMessage("two")] });
    open.push(second);
    await second.run("after resume");
    expect(second.activeTools()).toContain(SKILL_SEARCH);
    expect(second.requests[0]?.activeTools).toContain(SKILL_SEARCH);
  });
});

describe("skill_search in an off session (fake runner)", () => {
  it("removes a restored skill_search and leaves other tools alone (E38)", async () => {
    writeSkills(home, { enabled: true }); // the process loads the feature; this session's project file turns it off
    const restorer = fromPiFactory("restorer", (pi: { registerTool: (d: unknown) => void }) => {
      pi.registerTool(skillSearchDefinition()); // stands in for the registration the transcript restored
      pi.registerTool({ name: "pending_tool", parameters: {}, execute: () => ({}) });
    });
    const cwd = mkdtempSync(join(tmpdir(), "cm-skills-tools-cwd-"));
    writeSkills(cwd, { enabled: false });
    const fake = createFakePi({ cwd, extensions: [restorer, fromPiFactory("cm", contextManager)] });
    await fake.start();
    expect(fake.getActiveTools()).not.toContain(SKILL_SEARCH);
    expect(fake.getActiveTools()).toContain("pending_tool");
    rmSync(cwd, { recursive: true, force: true });
  });

  it("leaves another extension's tool of that name alone", async () => {
    writeSkills(home, { enabled: true });
    const other = fromPiFactory("other", (pi: { registerTool: (d: unknown) => void }) => pi.registerTool({ name: SKILL_SEARCH, parameters: {}, execute: () => ({}) }));
    const cwd = mkdtempSync(join(tmpdir(), "cm-skills-tools-cwd-"));
    writeSkills(cwd, { enabled: false });
    const fake = createFakePi({ cwd, extensions: [other, fromPiFactory("cm", contextManager)] });
    await fake.start();
    expect(fake.getActiveTools()).toContain(SKILL_SEARCH);
    rmSync(cwd, { recursive: true, force: true });
  });
});

describe("reserved tool name", () => {
  it("refuses a consumer tool named skill_search; the kernel list is unchanged (E39)", () => {
    expect(registerTool("consumer", { name: SKILL_SEARCH, parameters: {}, execute: () => ({}) } as never)).toBe(false);
    expect(SKILLS_TOOL_NAMES).toContain(SKILL_SEARCH);
    expect([...KERNEL_TOOL_NAMES]).toEqual(["context_search", "context_get"]);
  });
});
