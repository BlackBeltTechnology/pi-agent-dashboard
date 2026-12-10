// Pinned block contract on pi's real SDK (test-plan #E15, #E16, #E4, #E10, #E11-#E14, #E17-#E21, #X5):
// the `skills` section is rendered by the accessor after every `before_agent_start` handler ran.
// The catalogue is seeded by an extension registered before the context manager (a stand-in for pi's
// discovery, which the harness disables); guards before/after it are further inline extensions.
// See change: add-context-manager-skill-search (design D2, D5; tasks 4.3-4.16).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import contextManager from "../extension.js";
import { renderBlock, type SkillEntry } from "../skills/section.js";
import { fauxAssistantMessage, fauxToolCall, type Harness, startHarness } from "./helpers/agent-session.js";

type Pi = { on: (event: string, fn: (e: Record<string, any>) => unknown) => void };
type Factory = (pi: never) => void;

let home: string;
let prev: Record<string, string | undefined>;
const open: Harness[] = [];
let warn: MockInstance<typeof console.warn>;

const writeGlobal = (skills: Record<string, unknown>): void => {
  mkdirSync(join(home, ".pi", "dashboard"), { recursive: true });
  writeFileSync(join(home, ".pi", "dashboard", "context_manager.json"), JSON.stringify({ skills }));
};

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "cm-section-"));
  prev = { HOME: process.env.HOME, PI_CONTEXT_MANAGER: process.env.PI_CONTEXT_MANAGER, PI_CONTEXT_MANAGER_SKILLS: process.env.PI_CONTEXT_MANAGER_SKILLS };
  process.env.HOME = home;
  delete process.env.PI_CONTEXT_MANAGER;
  delete process.env.PI_CONTEXT_MANAGER_SKILLS;
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  for (const h of open.splice(0)) h.cleanup();
  warn.mockRestore();
  for (const [k, v] of Object.entries(prev)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  rmSync(home, { recursive: true, force: true });
});

const mk = (prefix: string, n: number, extra: Partial<SkillEntry> = {}): SkillEntry[] =>
  Array.from({ length: n }, (_, i) => ({ name: `${prefix}-${i}`, description: `description ${i}`, filePath: `/skills/${prefix}-${i}/SKILL.md`, ...extra }));

/** Extension that sets the run's catalogue (what pi's discovery would provide). */
const seed =
  (skills: SkillEntry[]): Factory =>
  (pi) =>
    (pi as Pi).on("before_agent_start", (e) => {
      e.systemPromptOptions.skills = skills.map((s) => ({ ...s }));
    });

/** Extension that edits the run's options after/before the context manager, by registration order. */
const edit =
  (fn: (opts: Record<string, any>) => void): Factory =>
  (pi) =>
    (pi as Pi).on("before_agent_start", (e) => void fn(e.systemPromptOptions));

async function session(factories: Factory[], opts: { tools?: string[]; turns?: number } = {}): Promise<{ h: Harness; section: (turn?: number) => string | undefined; system: (turn?: number) => string }> {
  const turns = opts.turns ?? 1;
  const h = await startHarness({
    extensionFactories: factories as never,
    script: Array.from({ length: turns }, () => fauxAssistantMessage("ok")),
    ...(opts.tools ? { tools: opts.tools } : {}),
  });
  open.push(h);
  for (let i = 0; i < turns; i++) await h.run(`turn ${i}`);
  const system = (turn = 0): string => h.requests[turn]?.system ?? "";
  return { h, system, section: (turn = 0) => /<skills>\n([\s\S]*?)\n<\/skills>/.exec(system(turn))?.[1] };
}

const PINS9 = ["plan-proposal", "ship-it", "ship-change", "doubt-driven-review", "scenario-design", "review-code", "systematic-debugging", "pi-dashboard", "browser"];
const installed = (names: string[]): SkillEntry[] => names.map((name) => ({ name, description: `about ${name}`, filePath: `/skills/${name}/SKILL.md` }));

describe("pinned block on real pi", () => {
  it("replaces the index with the size, skill_search and the installed pinned names in pin order (E15)", async () => {
    writeGlobal({ enabled: true });
    const five = ["browser", "plan-proposal", "ship-it", "review-code", "pi-dashboard"]; // installed subset of the 9 default pins
    const { section, system } = await session([seed([...installed(five), ...mk("other", 185)]), contextManager]);
    expect(system()).not.toContain("<available_skills>");
    const text = section() ?? "";
    expect(text).toContain("190");
    expect(text).toContain("skill_search");
    const listed = [...text.matchAll(/^- ([a-z-]+):/gm)].map((m) => m[1]);
    expect(listed).toEqual(PINS9.filter((p) => five.includes(p)));
  });

  it("renders byte-identically on two consecutive turns (E16)", async () => {
    writeGlobal({ enabled: true });
    const { section } = await session([seed([...installed(PINS9), ...mk("x", 40)]), contextManager], { turns: 2 });
    expect(section(0)).toBeTruthy();
    expect(section(1)).toBe(section(0));
  });

  it("keeps each session's settings fixed at its start (E4)", async () => {
    writeGlobal({ enabled: true, pinned: ["a"] });
    const cat = [...installed(["a", "b"]), ...mk("x", 40)];
    const A = await session([seed(cat), contextManager], { turns: 2 });
    // session A ran 2 turns already with `a`; rewrite the file and start session B
    writeGlobal({ enabled: true, pinned: ["b"] });
    const B = await session([seed(cat), contextManager]);
    expect(A.section(1)).toContain("- a:");
    expect(A.section(1)).not.toContain("- b:");
    expect(B.section()).toContain("- b:");
    expect(B.section()).not.toContain("- a:");
  });

  it("A's second turn after the rewrite still names a (E4, mid-session rewrite)", async () => {
    writeGlobal({ enabled: true, pinned: ["a"] });
    const cat = [...installed(["a", "b"]), ...mk("x", 40)];
    const h = await startHarness({ extensionFactories: [seed(cat), contextManager] as never, script: [fauxAssistantMessage("1"), fauxAssistantMessage("2")] });
    open.push(h);
    await h.run("one");
    writeGlobal({ enabled: true, pinned: ["b"] });
    await h.run("two");
    const second = /<skills>\n([\s\S]*?)\n<\/skills>/.exec(h.requests[1]?.system ?? "")?.[1] ?? "";
    expect(second).toContain("- a:");
    expect(second).not.toContain("- b:");
  });

  it("scopes catalogue and pins to each session in one process (E10, render part)", async () => {
    writeGlobal({ enabled: true, pinned: ["alpha-1", "beta-1"] });
    const A = await session([seed(mk("alpha", 35)), contextManager]);
    const B = await session([seed(mk("beta", 35)), contextManager]);
    expect(A.section()).toContain("35");
    expect(A.section()).toContain("- alpha-1:");
    expect(A.section()).not.toContain("beta-");
    expect(B.section()).toContain("- beta-1:");
    expect(B.section()).not.toContain("alpha-");
  });

  it("steps aside at 29 and applies at 30; disable-model-invocation skills do not count (E11)", async () => {
    writeGlobal({ enabled: true });
    const at29 = await session([seed(mk("s", 29)), contextManager]);
    expect(at29.system()).toContain("<available_skills>");
    expect(at29.section()).not.toContain("skill_search");
    const at30 = await session([seed(mk("s", 30)), contextManager]);
    expect(at30.system()).not.toContain("<available_skills>");
    expect(at30.section()).toContain("skill_search");
    const hidden = await session([seed([...mk("s", 29), ...mk("h", 2, { disableModelInvocation: true })]), contextManager]);
    expect(hidden.system()).not.toContain("skill_search"); // 31 skills, 2 disabled: 29 visible
  });

  it("keeps the full index when an earlier guard leaves 6 skills (E12)", async () => {
    writeGlobal({ enabled: true });
    const guard = edit((o) => void o.skills.splice(6));
    const { system } = await session([seed(mk("s", 40)), guard, contextManager]);
    expect(system()).toContain("<available_skills>");
    expect((system().match(/<skill>/g) ?? []).length).toBe(6);
  });

  it("leaves pi's section alone when no tool can read a skill file (E13)", async () => {
    writeGlobal({ enabled: true });
    const { system } = await session([seed(mk("s", 190)), contextManager], { tools: ["edit", "write"] });
    expect(system()).not.toContain("skill_search");
    expect(system()).not.toContain("<available_skills>");
  });

  it("applies when read is selected but hidden (E14)", async () => {
    writeGlobal({ enabled: true });
    const hide = edit((o) => {
      o.hiddenTools = [...(o.hiddenTools ?? []), "read", "bash"];
    });
    const { system, section } = await session([seed(mk("s", 190)), hide, contextManager]);
    expect(section()).toContain("skill_search");
    expect(system()).not.toContain("<available_skills>");
  });

  it("leaves a section an earlier extension set (E17)", async () => {
    writeGlobal({ enabled: true });
    const early = edit((o) => {
      o.sections = { ...(o.sections ?? {}), skills: "y" };
    });
    const { section } = await session([seed(mk("s", 60)), early, contextManager]);
    expect(section()).toBe("y");
  });

  it("lets a later extension replace the section without error (E18)", async () => {
    writeGlobal({ enabled: true });
    const late = edit((o) => {
      o.sections.skills = "x";
    });
    const { section } = await session([seed(mk("s", 60)), contextManager, late]);
    expect(section()).toBe("x");
  });

  it("omits a pinned skill a later guard removes, by splice and by reassignment (E19)", async () => {
    writeGlobal({ enabled: true, pinned: ["implement"] });
    const cat = [...installed(["implement"]), ...mk("s", 40)];
    const splice = edit((o) => void o.skills.splice(o.skills.findIndex((s: SkillEntry) => s.name === "implement"), 1));
    const reassign = edit((o) => {
      o.skills = o.skills.filter((s: SkillEntry) => s.name !== "implement");
    });
    for (const guard of [splice, reassign]) {
      const { section } = await session([seed(cat), contextManager, guard]);
      expect(section()).toContain("40");
      expect(section()).not.toContain("implement");
    }
  });

  it("skips a pinned skill that is not installed, silently (E20)", async () => {
    writeGlobal({ enabled: true, pinned: ["release-cut"] });
    const { section } = await session([seed(mk("s", 40)), contextManager]);
    expect(section()).not.toContain("release-cut");
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("[context-manager]"))).toHaveLength(0);
  });

  it("cuts pinned descriptions at 110 characters (E21)", async () => {
    writeGlobal({ enabled: true, pinned: ["p110", "p111"] });
    const cat: SkillEntry[] = [
      { name: "p110", description: "a".repeat(110), filePath: "/s/p110/SKILL.md" },
      { name: "p111", description: "b".repeat(111), filePath: "/s/p111/SKILL.md" },
      ...mk("s", 40),
    ];
    const { section } = await session([seed(cat), contextManager]);
    expect(section()).toContain(`- p110: ${"a".repeat(110)} (`);
    expect(section()).toContain(`- p111: ${"b".repeat(110)} (`);
    expect(section()).not.toContain("b".repeat(111));
  });

  it("completes the turn with a missing file and an empty description (X5, render part)", async () => {
    writeGlobal({ enabled: true, pinned: ["ghost"] });
    const cat: SkillEntry[] = [{ name: "ghost", description: "", filePath: "/does/not/exist/SKILL.md" }, ...mk("s", 40)];
    const { section, h } = await session([seed(cat), contextManager]);
    expect(section()).toContain("- ghost:");
    expect(h.session.messages.at(-1)?.role).toBe("assistant");
  });

  it("renders an entry whose description is undefined (X5; pi itself rejects it earlier, so unit-level)", () => {
    const block = renderBlock([{ name: "ghost", filePath: "/nope/SKILL.md" } as SkillEntry], ["ghost"]);
    expect(block).toContain("- ghost:  (/nope/SKILL.md)");
  });

  it("skill_search in session B never returns session A's skills (E10, search part)", async () => {
    writeGlobal({ enabled: true });
    await session([seed(mk("alpha", 35)), contextManager]); // session A, same process
    const B = await startHarness({
      extensionFactories: [seed(mk("beta", 35)), contextManager] as never,
      script: [fauxAssistantMessage([fauxToolCall("skill_search", { query: "alpha" }, { id: "t1" })]), fauxAssistantMessage("done")],
    });
    open.push(B);
    await B.run("find alpha");
    const results = B.toolResults().filter((r) => r.tool === "skill_search");
    expect(results).toHaveLength(1);
    expect(results[0]?.isError).toBe(false);
    expect(results[0]?.text).not.toContain("alpha-");
    expect(results[0]?.text).toContain("catalogue: 35 skills");
  });

  it("search and render complete in one turn over an entry with a missing file (X5, search part)", async () => {
    writeGlobal({ enabled: true });
    const cat: SkillEntry[] = [{ name: "ghost", description: "", filePath: "/does/not/exist/SKILL.md" }, ...mk("s", 40)];
    const h = await startHarness({
      extensionFactories: [seed(cat), contextManager] as never,
      script: [fauxAssistantMessage([fauxToolCall("skill_search", { query: "ghost", load: true }, { id: "t2" })]), fauxAssistantMessage("done")],
    });
    open.push(h);
    await h.run("go");
    const res = h.toolResults().find((r) => r.tool === "skill_search");
    expect(res?.isError).toBe(false);
    expect(res?.text).toContain("Could not load /does/not/exist/SKILL.md");
    expect(h.session.messages.at(-1)?.role).toBe("assistant");
  });
});
