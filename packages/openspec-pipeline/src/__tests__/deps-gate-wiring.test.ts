/**
 * Skill-text wiring of the dependency gate: the ship-it prose runs the script
 * at entry with the stated timeout and failure semantics (#X12, S116), and
 * plan-proposal commits `dependencies.yaml` (#X13). The skills ARE the
 * orchestration, so the prose is what is pinned. Relocated from
 * `.pi/skills/ship-it/scripts/__tests__/` and repointed to the package skills.
 * See change: add-openspec-change-dependencies, add-portable-openspec-pipeline.
 */
import { describe, expect, it } from "vitest";
import { flat, readSkill, stripExampleFences } from "./helpers/skill-text.ts";

const read = (skill: "ship-it" | "plan-proposal") => flat(readSkill(skill));

describe("#X12 ship-it dependency gate", () => {
  const skill = () => read("ship-it");
  const raw = () => readSkill("ship-it");
  const section = () => {
    const s = raw();
    return s.slice(s.indexOf("### 1.5."), s.indexOf("### 2. Run apply")).replace(/\s+/g, " ");
  };

  it("runs after the entry gate and before any implementation step", () => {
    const s = raw();
    expect(s.indexOf("### 1. Orient")).toBeLessThan(s.indexOf("### 1.5."));
    expect(s.indexOf("### 1.5.")).toBeLessThan(s.indexOf("### 2. Run apply"));
    expect(section()).toMatch(/after\*\* the `SHIP_IT_BLOCKED\.md` entry gate/);
  });

  it("invokes the script with --change and a 60 s overall timeout", () => {
    expect(section()).toContain("cli deps-gate --change <change>");
    expect(section()).toMatch(/60 s overall timeout/);
  });

  // S116: ordering + literals of the config-driven wiring.
  it("S116 runs after the SHIP_IT_BLOCKED.md idempotency check and before implementation", () => {
    const s = raw();
    const entryGate = s.indexOf("**Entry gate — a previous hand-back.**");
    const call = s.indexOf("cli deps-gate --change <change>");
    const apply = s.indexOf("### 2. Run apply");
    expect(entryGate).toBeGreaterThan(-1);
    expect(entryGate).toBeLessThan(call);
    expect(call).toBeLessThan(apply);
  });

  it("S116 mentions the 60-second timeout, 'dependencies not checked' and the isolation-root working directory", () => {
    expect(section()).toMatch(/60 s overall timeout/);
    expect(section()).toContain("dependencies not checked");
    expect(section()).toMatch(/from the isolation root \(the gate defaults its working directory to the current one, so never from the skill directory\)/);
  });

  it("S116 is disabled by gates.deps.enabled, and never reached through a package runner", () => {
    expect(section()).toMatch(/When `cfg\.gates\.deps\.enabled` is false, skip it and record \*"dependencies not checked"\*/);
    expect(stripExampleFences(raw())).not.toMatch(/\bnpx\b/);
    expect(section()).not.toMatch(/\bnpx\b|\btsx\b/);
  });

  it("a crash, timeout or unparseable output is 'not checked', never a stop", () => {
    expect(section()).toMatch(/Crash, timeout or unparseable output.*dependencies not checked.*continue/);
  });

  it("an interactive decline writes SHIP_IT_BLOCKED.md; headless continues and reports", () => {
    expect(section()).toMatch(/Interactive\*\* → `ask_user`/);
    expect(section()).toMatch(/on \*stop\* write `SHIP_IT_BLOCKED\.md` naming them/);
    expect(section()).toMatch(/Headless\*\* → \*\*continue\*\* and carry the open blockers into the final report/);
  });

  it("error issues stop through the SHIP_IT_BLOCKED.md escape hatch; offline says cycles were not checked", () => {
    expect(section()).toMatch(/status: blocked.*write `SHIP_IT_BLOCKED\.md`/);
    expect(section()).toMatch(/cycles and inferred edges were \*\*not checked\*\*/);
  });

  it("is listed with the skill's scripts", () => {
    expect(skill()).toContain("src/openspec-deps-gate.ts");
  });
});

describe("#X13 plan-proposal commit list", () => {
  it("includes dependencies.yaml when present", () => {
    expect(read("plan-proposal")).toMatch(
      /Commit `proposal\.md`.*`test-plan\.md` on the base branch `git\.baseBranch`[^.]*— plus `dependencies\.yaml` when the change has one/,
    );
  });
});
