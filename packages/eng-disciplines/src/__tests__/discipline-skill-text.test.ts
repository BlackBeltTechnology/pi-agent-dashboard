/**
 * Text guards for the discipline-skill rules adopted from mattpocock/skills
 * (test-plan #S1-#S15, #S30, #S31, #S38, #S39). The skill bodies are prose an agent
 * follows, so the prose is what these assertions pin: deleting a rule fails here.
 * See change: refine-eng-disciplines-from-pocock.
 */
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PKG, REPO, read } from "./files";

const SKILLS = join(PKG, ".pi", "skills");
const skill = (name: string, file = "SKILL.md") => read(join(SKILLS, name, file));

/** Text from the first `start` to the next `end` after it (or EOF). */
function slice(text: string, start: string | RegExp, end?: string | RegExp): string {
  const i = typeof start === "string" ? text.indexOf(start) : text.search(start);
  expect(i, `missing section start: ${String(start)}`).toBeGreaterThan(-1);
  const rest = text.slice(i + 1);
  const j = end === undefined ? -1 : typeof end === "string" ? rest.indexOf(end) : rest.search(end);
  return j < 0 ? text.slice(i) : text.slice(i, i + 1 + j);
}

const DESCRIPTIONS: Record<string, string> = {
  "systematic-debugging":
    "Root-cause a bug already in front of you, instead of guessing at fixes. Use on triggers like \"root cause this\", \"why is this failing\", \"debug systematically\", \"this test is flaky\", \"it works locally but not in CI\", or when a fix attempt has already failed once. Enforces a phased evidence-first process before any code change. Not a feature-build or ship workflow.",
  "scenario-design":
    "'Draft real-life test SCENARIOS (not smoke tests) from a change/feature spec. Derives edge-case, performance, frontend-quirk and error-handling scenarios with ISTQB techniques, routes each to a test level, and writes test-plan.md, emitting clarification questions on a spec gap. Use on \"design test scenarios\", \"what should we test\", \"build a test plan\", \"find edge cases\".'",
  "review-code":
    "'Review a code change well — engine-agnostic critical review discipline for an inline dev loop. Defines what to look for (design→correctness→complexity→tests→naming→security), a severity taxonomy, and a review→fix→re-review loop with a hard stop. Use on \"review this code\", \"review my diff\", \"is this change good\", \"critique this implementation\", \"review before commit\". Not a ship-gate.'",
  "code-simplification":
    "Active simplify pass for working code. Use when explicitly asked to \"simplify this\", \"reduce complexity\", \"clean this up\", \"make this clearer\", or when behavior-preserving readability/maintainability is the goal. Complements the project's passive simplicity-first rule by running a deliberate complexity-reduction loop. Not a spec, plan, or review workflow — does not change behavior.",
  "interview-me":
    "'Pre-spec intent extraction — one question at a time until ~95% confidence about what the user actually wants, BEFORE any openspec proposal exists. Use when an ask is underspecified (missing who/why/success/constraint), or on \"interview me\", \"grill me\", \"stress-test my thinking\". Upstream of openspec-explore; writes no specs. Interactive only — never in CI or autonomous loops.'",
  "doubt-driven-review":
    "'In-flight adversarial check on a non-trivial decision BEFORE it stands — distinct from post-hoc review of a finished diff. Use on \"stress-test this decision\", \"are we sure about this\", \"verify before commit\", \"poke holes in this\", when working in unfamiliar code, or before an irreversible step (migration, prod deploy, public API). Runs earlier than code-review, while course-correction is cheap.'",
};

describe("systematic-debugging — loop before theory (#S1-#S9)", () => {
  const t = skill("systematic-debugging");
  const phase1 = slice(t, "### Phase 1", "### Phase 2");
  const ladder = slice(phase1, "Loop ladder");

  it("#S1 no hypothesis before a red-capable command has been run once", () => {
    expect(t).toContain("red-capable");
    expect(phase1).toMatch(/no hypothes\w+ is formed before/i);
    expect(phase1).toMatch(/before any hypothes/i);
  });

  it("#S2 the ladder rungs appear in the documented order, curl against :8000", () => {
    const at = (s: string) => {
      const i = ladder.indexOf(s);
      expect(i, `rung keyword missing: ${s}`).toBeGreaterThan(-1);
      return i;
    };
    const order = ["vitest", "curl", "Playwright", "replay", "throwaway harness", "git bisect run", "old-vs-new"].map(at);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    const curlRung = ladder.split("\n").find((l) => l.includes("curl")) ?? "";
    expect(curlRung).toContain("localhost:8000");
  });

  it("#S3 exactly seven rungs, each stating when it applies", () => {
    const rungs = ladder.split("\n").filter((l) => /^\d+\.\s/.test(l));
    expect(rungs).toHaveLength(7);
    for (const r of rungs) expect(r, r).toContain("Use when");
  });

  it("#S4 flaky bugs: raise the rate, state it as N failures in M runs before judging a fix", () => {
    expect(phase1).toContain("N failures in M runs");
    expect(phase1).toMatch(/loop the trigger/i);
    expect(phase1).toMatch(/raise the reproduction rate/i);
    expect(phase1).toMatch(/before a fix is judged/i);
  });

  it("#S5 no loop buildable: stop and ask for environment, artifact or permission; no hypotheses", () => {
    expect(phase1).toMatch(/stop and ask the user/i);
    for (const w of ["environment", "artifact", "permission"]) expect(phase1).toContain(w);
    expect(phase1).toMatch(/no hypothes\w+ without a loop|do not (form|guess)[^.]*without a loop/i);
  });

  it("#S6 minimise the reproduction until every element is load-bearing", () => {
    expect(phase1).toContain("until every");
    expect(phase1).toContain("load-bearing");
  });

  it("#S7 3–5 ranked falsifiable hypotheses, shown without blocking; one variable still holds", () => {
    const p3 = slice(t, "### Phase 3", "### Phase 4");
    expect(p3).toContain("3–5");
    expect(p3).toMatch(/ranked/);
    expect(p3).toMatch(/falsifiable/);
    expect(p3).toContain("shown to the user");
    expect(p3).toContain("non-blocking");
    expect(p3).toMatch(/one\*{0,2} variable/i);
  });

  it("#S8 untagged debug logging is a Red Flag, and the tag rule lives only there", () => {
    const flags = slice(t, "## Red Flags", "## Verification");
    expect(flags).toContain("[DEBUG-");
    expect(flags).toContain("grep out before commit");
    expect(t.split("[DEBUG-").length).toBe(flags.split("[DEBUG-").length);
  });

  it("#S9 existing behaviour pinned", () => {
    expect(t).toContain("Rule of Three");
    expect(t).toContain("tee /tmp/pi-test.log");
  });
});

describe("descriptions unchanged — no trigger drift (#S10)", () => {
  it.each(Object.keys(DESCRIPTIONS))("%s", (name) => {
    const line = skill(name)
      .split("\n")
      .find((l) => l.startsWith("description:"));
    expect(line).toBe(`description: ${DESCRIPTIONS[name]}`);
  });
});

describe("TDD guidance (#S11, #S12)", () => {
  it("#S11 scenario-design forbids a tautological observable", () => {
    const g = slice(skill("scenario-design"), "## Guardrails", "\n## References");
    expect(g).toMatch(/literal or spec value/);
    expect(g).toMatch(/never recomputed/);
    expect(g).toMatch(/own formula/);
  });

  it("#S12 code-discipline §4 carries the four TDD rules", () => {
    const doc = read(join(REPO, ".pi", "skills", "implement", "references", "code-discipline.md"));
    const s4 = slice(doc, "## 4.", "## 5.");
    expect(s4).toContain("independent expected");
    expect(s4).toContain("vertical slice");
    expect(s4).toMatch(/system boundar[^.]*network[^.]*time[^.]*fs[^.]*child process/);
    expect(s4).toContain("public interface");
  });
});

describe("review-code rubric (#S13-#S15)", () => {
  const t = skill("review-code");

  it("#S13 conformance class covers unrequested behaviour and quotes the line", () => {
    const row = t.split("\n").find((l) => l.startsWith("| **Spec and task conformance**")) ?? "";
    expect(row).toMatch(/unrequested/);
    expect(row).toMatch(/scope creep/);
    expect(row).toMatch(/[Qq]uote the requirement or task line/);
    expect(t).toMatch(/Reproducing test first/);
    expect(t).toMatch(/Re-read the fix against the finding's class/);
  });

  it("#S14 smell baseline names exactly seven smells at suggestion severity", () => {
    const para = slice(t, "**Smell baseline.**", "\n\n");
    const smells = [
      "Duplicated Code",
      "Feature Envy",
      "Data Clumps",
      "Primitive Obsession",
      "Shotgun Surgery",
      "Speculative Generality",
      "Middle Man",
    ];
    for (const s of smells) expect(para, s).toContain(s);
    expect(para).toContain("`suggestion`");
    expect(para).toMatch(/repo conventions override/i);
    const listed = para.split(":")[1]?.split(".")[0]?.split(",") ?? [];
    expect(listed.filter((s) => smells.some((m) => s.includes(m)))).toHaveLength(7);
  });

  it("#S15 inline diff rules are fenced within 3 lines of the diff commands", () => {
    const lines = t.split("\n");
    const lineOf = (needle: string) => lines.findIndex((l) => l.includes(needle));
    const fence = lineOf("inline use only; the ship gate's Scope section overrides");
    expect(fence).toBeGreaterThan(-1);
    for (const needle of ["git diff --merge-base", "git ls-files --others --exclude-standard", "abort"]) {
      const at = lineOf(needle);
      expect(at, needle).toBeGreaterThan(-1);
      expect(Math.abs(at - fence), needle).toBeLessThanOrEqual(3);
    }
  });
});

describe("code-simplification (#S30)", () => {
  it("SKILL.md carries the deciders and keeps the abstraction caveat", () => {
    const t = skill("code-simplification");
    const step2 = slice(t, "### Step 2", "### Step 3");
    expect(step2).toMatch(/deletion test/i);
    expect(step2).toMatch(/single[- ]adapter[^\n]*(test|system[- ]boundary)/i);
    expect(slice(t, "### 4. Maintain Balance", "### 5.")).toMatch(/leverage/i);
    expect(slice(t, "**When NOT to use:**", "## The Five Principles")).toContain("Design-It-Twice");
    expect(t).toContain('Removing "unnecessary" abstraction');
  });

  it("SKILL.agent.md mirrors them", () => {
    const t = skill("code-simplification", "SKILL.agent.md");
    expect(t).toMatch(/deletion test/i);
    expect(t).toMatch(/single[- ]adapter[^\n]*(test|system[- ]boundary)/i);
    expect(t).toMatch(/leverage/i);
    expect(t.split("\n").find((l) => l.startsWith("- NOT")) ?? "").toContain("Design-It-Twice");
  });
});

describe("interview-me (#S31)", () => {
  const t = skill("interview-me");

  it("Step 2: facts are the agent's, decisions the user's; bare yes only for lookup-able facts", () => {
    const s2 = slice(t, "### Step 2", "### Step 3");
    expect(s2).toMatch(/facts/i);
    expect(s2).toMatch(/decisions/i);
    expect(s2).toMatch(/look(s|ed)? (it |them )?up/i);
    expect(s2).toMatch(/bare "?yes"?[^.]*lookup-able fact/i);
    expect(slice(t, "### Step 5", "### The 95%")).toMatch(/explicit "yes\."/);
  });

  it("Step 3: term-drift rule", () => {
    expect(slice(t, "### Step 3", "### Step 4")).toMatch(/term[- ]drift/i);
  });

  it("one question at a time stays; no batched question rounds", () => {
    expect(t).toMatch(/one question at a time/i);
    expect(t).not.toMatch(/question rounds?/i);
  });
});

describe("skill-creator (#S38, #S39)", () => {
  const t = read(join(REPO, "packages", "authoring-toolkit", ".pi", "skills", "skill-creator", "SKILL.md"));

  it("#S38 has a Writing for agents section with four items", () => {
    const sec = slice(t, /^#{2,3} Writing for agents/m, /\n#{2} (?!#)/);
    expect(sec).toMatch(/context[^\n]*cognitive load/i);
    expect(sec).toMatch(/one trigger per branch/i);
    expect(sec).toMatch(/explicit completion criteria/i);
    expect(sec).toMatch(/prune no-op lines/i);
  });

  it("#S39 frontmatter stays valid (check-skill-frontmatter exits 0)", () => {
    const r = spawnSync(process.execPath, ["scripts/check-skill-frontmatter.mjs"], { cwd: REPO, encoding: "utf8" });
    expect(r.status, r.stdout + r.stderr).toBe(0);
  });
});

// change: prevent-flaky-tests (test-plan E32)
describe("stable-tests (E32)", () => {
  const t = skill("stable-tests");
  const description = t.split("\n").find((l) => l.startsWith("description:")) ?? "";

  it("triggers on waits, timers, processes, files, ports and parallel runs", () => {
    for (const w of ["waits", "timers", "process", "files", "ports", "parallel"]) expect(description, w).toContain(w);
  });

  it("keeps its description within the repository budget of 400 characters", () => {
    expect(description.replace(/^description: '|'$/g, "").length).toBeLessThanOrEqual(400);
  });

  it("sends an existing failure to systematic-debugging", () => {
    expect(description).toContain("systematic-debugging");
    expect(slice(t, "**Existing failure?**", "\n## ")).toContain("systematic-debugging");
  });

  it("covers the eight causes, each with a wrong and a right example", () => {
    const causes = slice(t, "## The eight causes", "\n## Not a fix").split("\n### ").slice(1);
    const topics = [/fixed wait/i, /did not happen/i, /fake clock/i, /exit and output/i, /ready signal/i, /cleanup/i, /files and ports/i, /speed and memory/i];
    expect(causes).toHaveLength(topics.length);
    for (const [i, topic] of topics.entries()) {
      expect(causes[i].split("\n")[0]).toMatch(topic);
      expect(causes[i], causes[i].split("\n")[0]).toMatch(/\/\/ Wrong[\s\S]*\/\/ Right/);
    }
  });

  it("says that a longer timeout, a retry or a skip is not a fix", () => {
    expect(slice(t, "## Not a fix", "\n## Checklist")).toMatch(/longer test timeout, a retry or a skip is not a fix/);
  });

  it("ends with a checklist that includes repeated runs under load", () => {
    const list = slice(t, "## Checklist");
    expect(list).not.toMatch(/\n## /);
    expect(list).toMatch(/repeatedly under load/);
  });

  it("names no path or command of this repository", () => {
    expect(t).not.toMatch(/packages\/|scripts\/|npm (run|test)|pnpm|test:stress|PI_TEST|pi-dashboard|AGENTS\.md|openspec/i);
  });
});

// change: prevent-flaky-tests (test-plan E33, E34)
describe("scenario-design: speed checks and asynchronous scenarios", () => {
  const t = skill("scenario-design");
  const schema = skill("scenario-design", "references/test-plan-schema.md");

  it("E33 routes no speed or load row to a blocking level", () => {
    const rows = t.split("\n").filter((l) => /^(\||>\s+│)/.test(l) && /\bperf\b|soak/.test(l));
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const r of rows) expect(r, r).toMatch(/non-blocking|\*\.budget\.test\.ts/);
    expect(rows.some((r) => r.includes("*.budget.test.ts"))).toBe(true);
    expect(t).toMatch(/no such lane[^.]*New infra needed/i);
  });

  it("E33 the performance example of the schema is a budget row, and no model example has a time limit", () => {
    expect(schema.split("\n").find((l) => l.startsWith("| P1 |"))).toMatch(/\| L1 \|.*\*\.budget\.test\.ts/);
    expect(t).not.toMatch(/within\s+500ms/);
  });

  it("E34 an asynchronous scenario names its signal; an absence names a later event", () => {
    const phase2 = slice(t, "## Phase 2", "\n## Phase 3");
    expect(phase2).toMatch(/observable signal[^.]*test waits for/i);
    expect(phase2).toMatch(/fixed time is never the signal/i);
    expect(phase2).toMatch(/not\*\s+happen[^.]*later event/i);
    expect(phase2).toMatch(/no signal[^.]*gap/i);
  });
});
