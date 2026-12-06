/**
 * Skill-text contract for the package skills (SEAM-K): S119 (frontmatter of ALL four skills) and
 * S130 (`setup-openspec-pipeline` step order). Lives beside `skill-contract.test.ts` (the three
 * orchestrator skills' portability contract).
 * See change: add-portable-openspec-pipeline (test-plan #S119, #S130).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { PKG_DIR, REPO_ROOT } from "./helpers/dist.ts";

// The repo-level script is a plain .mjs without a declaration file, loaded by absolute path (src/** must not climb out of the package).
const { analyzeSkillFile, collectSkillManifests } = (await import(
  pathToFileURL(path.join(REPO_ROOT, "scripts", "check-skill-frontmatter.mjs")).href
)) as {
  analyzeSkillFile: (file: string, text: string) => unknown[];
  collectSkillManifests: (root: string) => string[];
};

const SKILL_DIR = path.join(PKG_DIR, ".pi", "skills", "setup-openspec-pipeline");
const SKILL = fs.readFileSync(path.join(SKILL_DIR, "SKILL.md"), "utf8");
const pkg = JSON.parse(fs.readFileSync(path.join(PKG_DIR, "package.json"), "utf8")) as { pi: { skills: string[] } };

/** @structural-pin SKILL.md is prose an agent executes; ordering and literals are pinned in its text. */
describe("S119 package skills have valid frontmatter", () => {
  it("package.json declares the 4 skills", () => {
    expect(pkg.pi.skills.map((s) => path.basename(s)).sort()).toEqual(["plan-proposal", "setup-openspec-pipeline", "ship-change", "ship-it"]);
  });

  it("the package holds exactly the 4 skills and each passes check-skill-frontmatter (no error, no warning)", () => {
    const files = collectSkillManifests(path.join(PKG_DIR, ".pi", "skills"));
    expect(files.map((f) => path.basename(path.dirname(f))).sort()).toEqual(["plan-proposal", "setup-openspec-pipeline", "ship-change", "ship-it"]);
    for (const f of files) {
      const findings = analyzeSkillFile(path.relative(REPO_ROOT, f), fs.readFileSync(f, "utf8"));
      expect(findings, f).toEqual([]);
    }
  });

  it("the repo-level frontmatter script exits 0", () => {
    const r = spawnSync(process.execPath, [path.join(REPO_ROOT, "scripts", "check-skill-frontmatter.mjs")], { cwd: REPO_ROOT, encoding: "utf8" });
    expect(r.status, r.stdout.slice(-400)).toBe(0);
  });
});

describe("S130 wizard skill step order", () => {
  const flat = SKILL.replace(/\s+/g, " ");
  const at = (needle: string | RegExp): number => {
    const i = typeof needle === "string" ? SKILL.indexOf(needle) : SKILL.search(needle);
    expect(i, String(needle)).toBeGreaterThanOrEqual(0);
    return i;
  };

  it("steps run detect → recommend → one ask_user batch → write → config --json → Enable offer → workflow file → dependency report", () => {
    const order = [
      at("## Step 1 — Detect"),
      at("## Step 2 — Recommend a mode"),
      at("## Step 3 — Ask once"),
      at("## Step 4 — Write the config"),
      at("## Step 5 — Validate"),
      at("## Step 6 — Offer the `pi-spec-driven` Enable"),
      at("## Step 7 — Optional `.pi/workflows/openspec.yaml`"),
      at("## Step 8 — Missing-dependency report"),
    ];
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("states the recommendation rule literally", () => {
    expect(flat).toContain("Recommend `worktree` if a valid trusted `worktreeInit` hook exists, else `branch` if a GitHub or GitLab remote exists, else `in-place`");
    expect(flat).toMatch(/Remote kind `other`[^.]*do \*\*not\*\* guess `forge\.kind`/);
  });

  it("asks everything in ONE ask_user batch with a chat fallback", () => {
    expect(flat).toContain("**ONE** `ask_user` batch");
    expect(flat).toMatch(/When `ask_user` is unavailable, use the chat fallback/);
  });

  it("invokes the CLI by path (never npx) for detect and config", () => {
    expect(SKILL).toContain('node "<skill directory>/../../../dist/cli.js" detect --json');
    expect(SKILL).toContain('node "<skill directory>/../../../dist/cli.js" config --json');
    expect(SKILL).not.toMatch(/\bnpx\b[^`\n]*openspec-pipeline/);
    expect(flat).toMatch(/Never run it through a package runner/);
  });

  it("requires config --json to exit 0; existing config → diff + confirm", () => {
    expect(flat).toContain("`config --json` must exit 0");
    expect(flat).toMatch(/show a \*\*diff\*\*[^.]*confirmation[^.]*leave the file unchanged unless the user confirms/);
  });

  it("writes .pi/workflows/openspec.yaml only with dashboard workflow support and a passing project-workflows schema", () => {
    expect(flat).toMatch(/only when the dashboard reports workflow support[^.]*\*\*and\*\* the file passes the `project-workflows` schema/);
    expect(flat).toMatch(/never edits the `pi-spec-driven` schema files itself/);
  });

  it("missing-dependency report names eng-disciplines, the OpenSpec CLI and the forge CLI", () => {
    const report = SKILL.slice(at("## Step 8"));
    expect(report).toContain("eng-disciplines");
    expect(report).toContain("OpenSpec CLI");
    expect(report).toContain("forge CLI");
  });

  it("states it never runs test/harness commands and detection is read-only", () => {
    expect(flat).toMatch(/Detection is \*\*read-only\*\*/);
    expect(flat).toMatch(/never runs the project's test, build, harness or `worktreeInit` commands/);
  });

  it("ships a reference config per mode", () => {
    for (const m of ["worktree", "branch", "in-place"]) expect(fs.existsSync(path.join(SKILL_DIR, "references", `${m}.json`))).toBe(true);
  });
});
