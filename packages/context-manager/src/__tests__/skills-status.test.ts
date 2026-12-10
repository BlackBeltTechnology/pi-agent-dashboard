// Skills feature status and log (test-plan #E48, #E49, #E50): one `[context-manager]` line per session at the
// first `turn_start` (after every handler of the run), and the skills block of `/context status` in every
// kernel state (kernel `disabled`/skills-only, `refused`).
// See change: add-context-manager-skill-search (design D2, D10; tasks 7.2-7.4).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import contextManager from "../extension.js";
import { REGISTRY_KEY } from "../registry.js";
import type { SkillEntry } from "../skills/section.js";
import { kernelExtension, oldPackageExtension, useKernelEnv } from "./helpers/chassis-fixtures.js";
import { createFakePi, type FakePi, fromPiFactory } from "./helpers/fake-pi.js";

const env = useKernelEnv();
let info: MockInstance<typeof console.info>;
let prevSkills: string | undefined;
beforeEach(() => {
  prevSkills = process.env.PI_CONTEXT_MANAGER_SKILLS;
  delete process.env.PI_CONTEXT_MANAGER_SKILLS;
  delete process.env.PI_CONTEXT_MANAGER;
  info = vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => {
  if (prevSkills === undefined) delete process.env.PI_CONTEXT_MANAGER_SKILLS;
  else process.env.PI_CONTEXT_MANAGER_SKILLS = prevSkills;
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

const writeGlobal = (skills: Record<string, unknown>): void => {
  mkdirSync(join(env.home, ".pi", "dashboard"), { recursive: true });
  writeFileSync(join(env.home, ".pi", "dashboard", "context_manager.json"), JSON.stringify({ skills }));
};
const cat = (n: number, named: string[] = []): SkillEntry[] => [...named.map((name) => ({ name, description: name, filePath: `/s/${name}/SKILL.md` })), ...Array.from({ length: n - named.length }, (_, i) => ({ name: `s-${i}`, description: `d ${i}`, filePath: `/s/${i}/SKILL.md` }))];
const skillsLines = (): string[] => info.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith("[context-manager] skills:"));
async function status(fake: FakePi): Promise<string> {
  const before = fake.notifications.length;
  await fake.runCommand("context", "status");
  return fake.notifications
    .slice(before)
    .map((n) => n.message)
    .join("\n");
}

describe("skills log line", () => {
  it("is written once at the first turn_start, after the run, naming state, size, pins and layers (E48)", async () => {
    writeGlobal({ enabled: true, pinned: ["a", "b"] });
    const fake = createFakePi({ cwd: env.cwd, extensions: [fromPiFactory("cm", contextManager)] });
    await fake.start();
    await fake.beforeAgentStart({ messageType: "custom" }, { skills: cat(190, ["a"]) }); // first run is `custom`
    expect(skillsLines()).toHaveLength(0); // not at before_agent_start: handlers may still change the catalogue
    await fake.turnStart();
    await fake.beforeAgentStart({ messageType: "user", prompt: "second" }, { skills: cat(190, ["a"]) });
    await fake.turnStart(1);
    const lines = skillsLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("active");
    expect(lines[0]).toContain("190");
    expect(lines[0]).toMatch(/pinned a \(global\), missing b/);
    expect(lines[0]).toContain("hint on (default)");
  });

  it("is not written when the feature is off for the session", async () => {
    writeGlobal({ enabled: true });
    mkdirSync(join(env.cwd, ".pi", "dashboard"), { recursive: true });
    writeFileSync(join(env.cwd, ".pi", "dashboard", "context_manager.json"), JSON.stringify({ skills: { enabled: false } }));
    const second = createFakePi({ cwd: env.cwd, extensions: [fromPiFactory("cm", contextManager)] });
    await second.start();
    await second.beforeAgentStart({ messageType: "user", prompt: "x" }, { skills: cat(190) });
    await second.turnStart();
    expect(skillsLines()).toHaveLength(0);
  });
});

describe("/context status", () => {
  it("skills-only after a turn: kernel disabled, skills active, size and pins (E49)", async () => {
    writeGlobal({ enabled: true, pinned: ["a"] });
    const fake = createFakePi({ cwd: env.cwd, extensions: [fromPiFactory("cm", contextManager)] });
    await fake.start();
    await fake.beforeAgentStart({ messageType: "user", prompt: "hello" }, { skills: cat(190, ["a"]) });
    await fake.turnStart();
    const text = await status(fake);
    expect(text).toContain("state: disabled");
    expect(text).toContain("skills: active");
    expect(text).toContain("190 visible");
    expect(text).toMatch(/pinned: a \(global\); missing: none/);
  });

  it("skills-only before any run reports an unbound catalogue (E50 b)", async () => {
    writeGlobal({ enabled: true });
    const fake = createFakePi({ cwd: env.cwd, extensions: [fromPiFactory("cm", contextManager)] });
    await fake.start();
    expect(await status(fake)).toContain("catalogue: not yet bound");
  });

  it("a refused session shows the refusal and the skills block (E50 a)", async () => {
    process.env.PI_CONTEXT_MANAGER = "1";
    process.env.PI_CONTEXT_MANAGER_SKILLS = "1";
    const fake = createFakePi({ cwd: env.cwd, extensions: [oldPackageExtension(), kernelExtension(env.loadDir)] });
    await fake.start();
    await fake.beforeAgentStart({ messageType: "user", prompt: "hello" }, { skills: cat(40) });
    const text = await status(fake);
    expect(text).toContain("state: refused");
    expect(text).toContain("skills: active");
    expect(text).toContain("40 visible");
  });
});
