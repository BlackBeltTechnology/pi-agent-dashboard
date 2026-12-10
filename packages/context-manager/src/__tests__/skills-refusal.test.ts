// The skills feature works while the kernel is off or refused (test-plan #E9, #E8): `skill_search` stays
// active and the `skills` section stays the pinned block; the kernel's own tools follow the kernel state.
// See change: add-context-manager-skill-search (design D1; tasks 3.6, 3.7).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import contextManager from "../extension.js";
import { REGISTRY_KEY } from "../registry.js";
import { getSessionState } from "../state.js";
import { kernelExtension, useKernelEnv } from "./helpers/chassis-fixtures.js";
import { createFakePi, type FakeExtension, fromPiFactory } from "./helpers/fake-pi.js";
import { kbFake } from "./helpers/kb-rig.js";

const env = useKernelEnv();
let prevSkills: string | undefined;
beforeEach(() => {
  prevSkills = process.env.PI_CONTEXT_MANAGER_SKILLS;
  process.env.PI_CONTEXT_MANAGER_SKILLS = "1";
});
afterEach(() => {
  if (prevSkills === undefined) delete process.env.PI_CONTEXT_MANAGER_SKILLS;
  else process.env.PI_CONTEXT_MANAGER_SKILLS = prevSkills;
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
  vi.restoreAllMocks();
});

const skills = Array.from({ length: 40 }, (_, i) => ({ name: `s-${i}`, description: `d ${i}`, filePath: `/s/${i}/SKILL.md` }));

/** Registers a context-mode tool on demand; its `sourceInfo` path lies inside a package named like the old package. */
const oldPackage = (): FakeExtension & { registerLate: () => void } => {
  mkdirSync(join(env.loadDir, "old", "dist"), { recursive: true });
  writeFileSync(join(env.loadDir, "old", "package.json"), JSON.stringify({ name: "pi-hermes-memory" }));
  let api: { registerTool: (t: Record<string, unknown>) => void } | undefined;
  return {
    name: "pi-hermes-memory",
    sourceInfo: { source: "local", path: join(env.loadDir, "old", "dist", "index.js") },
    factory: (pi) => {
      api = pi as never;
    },
    registerLate: () => api?.registerTool({ name: "memory_add", description: "x", parameters: {} }),
  };
};

describe("skills with the kernel off or refused", () => {
  it("kernel off, skills on: skill_search active, no context_search, pinned block (E9)", async () => {
    delete process.env.PI_CONTEXT_MANAGER;
    const fake = createFakePi({ cwd: env.cwd, extensions: [fromPiFactory("cm", contextManager)] });
    await fake.start();
    const turn = await fake.beforeAgentStart({ messageType: "user", prompt: "hello there" }, { skills });
    expect(fake.getActiveTools()).toContain("skill_search");
    expect(fake.getAllTools().map((t) => t.name)).not.toContain("context_search");
    expect(turn.systemPromptOptions.sections.skills).toContain("skill_search");
    expect(turn.systemPromptOptions.sections.skills).toContain("40");
  });

  it("kernel active then refused: skill_search stays, kernel tools leave, pinned block stays (E8)", async () => {
    const late = oldPackage();
    const fake = createFakePi({ cwd: env.cwd, extensions: [late, kernelExtension(env.loadDir), kbFake()] });
    await fake.start();
    const first = await fake.beforeAgentStart({ messageType: "user", prompt: "one" }, { skills });
    expect(getSessionState(fake.ctx.sessionManager)).toBe("active");
    expect(fake.getActiveTools()).toEqual(expect.arrayContaining(["context_search", "context_get", "skill_search"]));
    expect(first.systemPromptOptions.sections.skills).toContain("skill_search");

    late.registerLate(); // a pi-hermes-memory tool source appears between prompts
    const second = await fake.beforeAgentStart({ messageType: "user", prompt: "two" }, { skills });
    expect(getSessionState(fake.ctx.sessionManager)).toBe("refused");
    for (const t of ["context_search", "context_get"]) expect(fake.getActiveTools()).not.toContain(t);
    expect(fake.getActiveTools()).toContain("skill_search");
    expect(second.systemPromptOptions.sections.skills).toContain("skill_search");
    expect(fake.errors).toEqual([]);
  });
});
