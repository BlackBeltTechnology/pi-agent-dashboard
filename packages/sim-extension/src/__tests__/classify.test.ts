// Harness classification + config (test-plan E13, E14). See change: add-self-improvement-memory.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { classifyHarnessEdit } from "../core/classify.js";
import { checkGlobalGlobs, checkProjectGlobs } from "../core/config.js";
import { repo, tmp } from "./helpers/fixtures.js";

function touch(file: string) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, "x");
}

describe("classifyHarnessEdit (E13 decision table)", () => {
  const r = repo("p", {
    ".pi/skills/x/SKILL.md": "x",
    "packages/foo/AGENTS.md": "x",
    ".pi/skills/AGENTS.md": "x",
    "packages/eng-disciplines/.pi/skills/review-code/SKILL.md": "x",
    "AGENTS.md": "x",
    "src/a.ts": "x",
  });
  const agent = path.join(tmp(), "agent");
  touch(path.join(agent, "skills/x/SKILL.md"));
  touch(path.join(agent, "projects-memory/p/skills/y/SKILL.md"));
  const edit = (p: string, isError = false) => classifyHarnessEdit({ toolName: "edit", input: { path: p }, isError, cwd: r }, agent);
  const label = (c: ReturnType<typeof edit>) => (c ? (c.key.startsWith("skill:") ? c.key : c.scope) : "none");

  it.each([
    [".pi/skills/x/SKILL.md", "project"],
    ["packages/foo/AGENTS.md", "none"],
    [".pi/skills/AGENTS.md", "none"],
    ["packages/eng-disciplines/.pi/skills/review-code/SKILL.md", "project"],
    ["AGENTS.md", "project"],
    [path.join(agent, "skills/x/SKILL.md"), "skill:x@global"],
    [path.join(agent, "projects-memory/p/skills/y/SKILL.md"), "skill:y@project"],
    ["src/a.ts", "none"],
  ])("%s → %s", (p, want) => {
    expect(label(edit(p))).toBe(want);
  });

  it("skill_manage {scope:project,name:z} → skill:z@project (global store)", () => {
    const c = classifyHarnessEdit({ toolName: "skill_manage", input: { action: "create", scope: "project", name: "z" }, isError: false, cwd: r }, agent);
    expect(c?.key).toBe("skill:z@project");
    expect(c?.scope).toBe("global");
  });

  it("a failed edit is never a harness edit", () => {
    expect(label(edit(".pi/skills/x/SKILL.md", true))).toBe("none");
  });

  it("project keys are relative to the toplevel even from a subdirectory cwd", () => {
    const c = classifyHarnessEdit({ toolName: "write", input: { path: "../.pi/skills/x/SKILL.md" }, isError: false, cwd: path.join(r, "src") }, agent);
    expect(c?.key).toBe(".pi/skills/x/SKILL.md");
  });
});

describe("config glob validation (E14)", () => {
  it("project globs", () => {
    const c = checkProjectGlobs(["src/**", "**", "../x/.pi/**", "packages/*/.pi/skills/**", "README.md"]);
    expect(c.invalid.map((i) => i.glob)).toEqual(["src/**", "**", "../x/.pi/**"]);
    expect(c.valid).toEqual(["packages/*/.pi/skills/**", "README.md"]);
  });
  it("global globs", () => {
    const c = checkGlobalGlobs(["**", "skills/**"]);
    expect(c.invalid.map((i) => i.glob)).toEqual(["**"]);
    expect(c.valid).toEqual(["skills/**"]);
    expect(c.invalid[0].reason).toMatch(/literal/);
  });
});
