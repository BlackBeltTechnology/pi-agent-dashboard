// The per-prompt skills hint (test-plan #E40-#E47, #E34): ranking on name and description at handler time,
// skip rules, 3-name / 300-char shape, and delivery as the run's ONE `context-manager` message in every kernel state.
// See change: add-context-manager-skill-search (design D3, D6; tasks 6.3-6.11).
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import contextManager from "../extension.js";
import { REGISTRY_KEY } from "../registry.js";
import { computeHint, HINT_MAX_CHARS, HINT_MIN_SCORE } from "../skills/hint.js";
import { rank } from "../skills/rank.js";
import type { SkillEntry } from "../skills/section.js";
import { kernelExtension, oldPackageExtension, useKernelEnv } from "./helpers/chassis-fixtures.js";
import { createFakePi, type FakeExtension, fromPiFactory } from "./helpers/fake-pi.js";
import { kbFake } from "./helpers/kb-rig.js";
import { providerExtension } from "./helpers/provider-rig.js";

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

const PROMPT = "I want to cut a new release of the dashboard: bump versions, tag and publish";
const filler = (n: number): SkillEntry[] => Array.from({ length: n }, (_, i) => ({ name: `filler-${i}`, description: `handles topic${i} widgets and gadgets number${i}`, filePath: `/s/filler-${i}/SKILL.md` }));
const releaseCut: SkillEntry = { name: "release-cut", description: "cut and tag a new release: bump versions and publish", filePath: "/s/release-cut/SKILL.md" };
const catalogue = (extra: SkillEntry[] = [releaseCut]): SkillEntry[] => [...filler(40), ...extra];

const skillsOnly = (): FakeExtension => fromPiFactory("cm", contextManager);
const hintMessages = (messages: unknown[]): { content: string; display: boolean }[] =>
  (messages as { customType?: string; content: string; display: boolean }[]).filter((m) => m.customType === "context-manager");

async function turn(extensions: FakeExtension[], prompt: string, skills = catalogue(), messageType: "user" | "custom" = "user") {
  delete process.env.PI_CONTEXT_MANAGER;
  const fake = createFakePi({ cwd: env.cwd, extensions });
  await fake.start();
  const out = await fake.beforeAgentStart({ messageType, prompt }, { skills });
  return { fake, out, msgs: hintMessages(out.messages) };
}

const writeGlobal = (skills: Record<string, unknown>): void => {
  mkdirSync(join(env.home, ".pi", "dashboard"), { recursive: true });
  writeFileSync(join(env.home, ".pi", "dashboard", "context_manager.json"), JSON.stringify({ skills }));
};

describe("hint content and skip rules", () => {
  it("names the unpinned skill a release prompt matches, as one hidden message (E40)", async () => {
    const { msgs } = await turn([skillsOnly()], PROMPT);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]?.content).toContain("release-cut");
    expect(msgs[0]?.display).toBe(false);
  });

  it("needs 6 words (E41)", async () => {
    expect((await turn([skillsOnly()], "cut release bump tag publish")).msgs).toHaveLength(0); // 5 words
    const six = computeHint({ skills: catalogue() }, "cut release bump tag publish versions", [], 0.1);
    const five = computeHint({ skills: catalogue() }, "cut release bump tag publish", [], 0.1);
    expect(six).toContain("release-cut");
    expect(five).toBeUndefined();
  });

  it("skips hint:false, a slash command and an expanded skill block (E42 a-c)", async () => {
    writeGlobal({ hint: false });
    expect((await turn([skillsOnly()], PROMPT)).msgs).toHaveLength(0);
    rmSync(join(env.home, ".pi"), { recursive: true, force: true });
    expect((await turn([skillsOnly()], `/review ${PROMPT}`)).msgs).toHaveLength(0);
    expect((await turn([skillsOnly()], `<skill name="release-cut" location="/s">${PROMPT}</skill>`)).msgs).toHaveLength(0);
  });

  it("hints exactly when the top score reaches the floor (E42 d)", () => {
    const opts = { skills: catalogue() };
    const top = rank(PROMPT, opts.skills.map((s) => ({ name: s.name, description: s.description ?? "", filePath: s.filePath })), 5)[0]?.score ?? 0;
    expect(top).toBeGreaterThanOrEqual(HINT_MIN_SCORE); // the release prompt clears the shipped floor
    expect(computeHint(opts, PROMPT, [], top + 0.01)).toBeUndefined();
    expect(computeHint(opts, PROMPT, [], top)).toContain("release-cut");
  });

  it("is at most 3 unpinned names, 300 characters, with no path (E43)", () => {
    const long = (i: number): SkillEntry => ({ name: `release-cut-${"x".repeat(60)}-${i}`, description: "cut and tag a new release: bump versions and publish", filePath: `/skills/long-${i}/SKILL.md` });
    const pinned: SkillEntry = { name: "release-pinned", description: "cut and tag a new release: bump versions and publish", filePath: "/skills/pinned/SKILL.md" };
    const skills = [...filler(40), ...[1, 2, 3, 4, 5].map(long), pinned];
    const text = computeHint({ skills }, PROMPT, ["release-pinned"], 0.1) ?? "";
    expect(text).not.toBe("");
    expect(text.length).toBeLessThanOrEqual(HINT_MAX_CHARS);
    expect((text.match(/release-cut-/g) ?? []).length).toBeLessThanOrEqual(3);
    expect(text).not.toContain("release-pinned");
    expect(text).not.toContain("/skills/");
  });

  it("may name a skill a later guard removed, while skill_search returns and loads nothing from it (E34)", async () => {
    const guard = fromPiFactory("guard", (pi: { on: (e: string, fn: (ev: { systemPromptOptions: { skills: SkillEntry[] } }) => void) => void }) =>
      pi.on("before_agent_start", (ev) => {
        ev.systemPromptOptions.skills = ev.systemPromptOptions.skills.filter((s) => s.name !== "release-cut");
      }),
    );
    const { fake, msgs } = await turn([skillsOnly(), guard], PROMPT); // guard registered after the context manager
    expect(msgs[0]?.content).toContain("release-cut"); // documented leak: ranked before the guard ran
    const res = (await fake.callTool("skill_search", { query: "release cut", load: true })) as { content: { text: string }[] };
    expect(res.content[0]?.text).not.toContain("release-cut");
    expect(res.content[0]?.text).not.toContain("/s/release-cut");
  });

  it("emits no message on a custom run such as a Retry (E47)", async () => {
    const { msgs } = await turn([skillsOnly()], PROMPT, catalogue(), "custom");
    expect(msgs).toHaveLength(0);
  });
});

describe("hint delivery by kernel state", () => {
  it("kernel active with the first-contact nudge pending: one displayed message, no hint (E44)", async () => {
    process.env.PI_CONTEXT_MANAGER = "1";
    const fake = createFakePi({ cwd: env.cwd, extensions: [kernelExtension(env.loadDir), kbFake()] });
    await fake.start();
    const out = await fake.beforeAgentStart({ messageType: "user", prompt: PROMPT }, { skills: catalogue() });
    const msgs = hintMessages(out.messages);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]?.display).toBe(true);
    expect(msgs[0]?.content).not.toContain("release-cut");
  });

  it("kernel active: cues and the hint share one message (E45)", async () => {
    process.env.PI_CONTEXT_MANAGER = "1";
    const cue = (id: string): { id: string; kind: "cue"; text: string } => ({ id, kind: "cue", text: `${id}: ${"c".repeat(290)}`.slice(0, 300) });
    const lessons = providerExtension("lessons", () => ({ messageItems: () => [cue("l1"), cue("l2")] }));
    const fake = createFakePi({ cwd: env.cwd, extensions: [kernelExtension(env.loadDir), lessons] });
    await fake.start();
    const out = await fake.beforeAgentStart({ messageType: "user", prompt: PROMPT }, { skills: catalogue() });
    const msgs = hintMessages(out.messages);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]?.content).toContain("l1:");
    expect(msgs[0]?.content).toContain("l2:");
    expect(msgs[0]?.content).toContain("release-cut");
  });

  it("kernel refused: one message holding only the hint (E46)", async () => {
    process.env.PI_CONTEXT_MANAGER = "1";
    const fake = createFakePi({ cwd: env.cwd, extensions: [oldPackageExtension(), kernelExtension(env.loadDir), kbFake()] });
    await fake.start();
    const out = await fake.beforeAgentStart({ messageType: "user", prompt: PROMPT }, { skills: catalogue() });
    const msgs = hintMessages(out.messages);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]?.content).toMatch(/^Skills that may fit this request: .*release-cut/);
    expect(msgs[0]?.content.includes("\n\n")).toBe(false);
  });
});
