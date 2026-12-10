// A forced system prompt is never overridden by the skills feature, and exactly one `[context-manager]`
// forced-prompt line is logged per session whichever side logs it (test-plan #E22, #E23, #E24).
// See change: add-context-manager-skill-search (design D10; tasks 4.2, 4.17-4.19).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import contextManager from "../extension.js";
import { REGISTRY_KEY } from "../registry.js";
import { kernelExtension, oldPackageExtension, useKernelEnv } from "./helpers/chassis-fixtures.js";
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
});

const skills = Array.from({ length: 40 }, (_, i) => ({ name: `s-${i}`, description: `d ${i}`, filePath: `/s/${i}/SKILL.md` }));
const forcer = (text: string): FakeExtension => ({
  name: "forcer",
  factory: (pi) => {
    (pi as unknown as { on: (e: string, fn: () => unknown) => void }).on("before_agent_start", () => ({ systemPrompt: text }));
  },
});
const forcedLines = (): string[] => env.warn.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith("[context-manager]") && l.includes("forced"));

describe("forced prompt with the skills feature", () => {
  it("kernel refused: two user turns log exactly one forced line (E22)", async () => {
    const fake = createFakePi({ cwd: env.cwd, extensions: [forcer("F"), oldPackageExtension(), kernelExtension(env.loadDir), kbFake()] });
    await fake.start();
    for (let i = 0; i < 2; i++) {
      const turn = await fake.beforeAgentStart({ messageType: "user", prompt: `p${i}` }, { skills });
      expect(turn.systemPrompt).toBe("F");
      expect(Object.getOwnPropertyDescriptor(turn.systemPromptOptions.sections, "skills")).toBeUndefined();
    }
    expect(forcedLines()).toHaveLength(1);
    expect(forcedLines()[0]).toContain("skills section not delivered");
  });

  it("skills-only: the forced text stays, one forced line, no extra message (E23)", async () => {
    delete process.env.PI_CONTEXT_MANAGER; // kernel off: the entry registers the skills host only
    const fake = createFakePi({ cwd: env.cwd, extensions: [forcer("F"), fromPiFactory("cm", contextManager)] });
    await fake.start();
    const turn = await fake.beforeAgentStart({ messageType: "user", prompt: "please cut a release for the package" }, { skills });
    expect(turn.systemPrompt).toBe("F");
    expect(turn.messages).toEqual([]);
    expect(forcedLines()).toHaveLength(1);
  });

  it("kernel active: its verbatim line is the only one over two turns (E24)", async () => {
    const fake = createFakePi({ cwd: env.cwd, extensions: [forcer("F"), kernelExtension(env.loadDir), kbFake()] });
    await fake.start();
    for (let i = 0; i < 2; i++) await fake.beforeAgentStart({ messageType: "user", prompt: `p${i}` }, { skills });
    expect(forcedLines()).toEqual(["[context-manager] prompt forced by an earlier handler; pinned section not delivered"]);
  });
});
