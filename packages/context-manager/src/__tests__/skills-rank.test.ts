// Skill ranker (test-plan #E27, #E29, #E30): seam `rank()` plus the `bodySnippet` cache.
// See change: add-context-manager-skill-search (group 2).
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bodySnippet, rank, type Skill, tokenize } from "../skills/rank.js";

const skill = (name: string, description: string, body?: string): Skill => ({ name, description, filePath: `/skills/${name}/SKILL.md`, body });

const filler = Array.from({ length: 19 }, (_, i) => skill(`filler-${i}`, `unrelated helper number ${i} for formatting spreadsheets`));

describe("rank", () => {
  it("finds release-cut for a version-bump query among 20 skills (E27)", () => {
    const catalogue = [...filler, skill("release-cut", "cut and tag a release")];
    const hits = rank("bump version tag publish npm", catalogue, 5);
    expect(hits.map((h) => h.skill.name)).toContain("release-cut");
  });

  it("matches a non-Latin description with the Unicode tokenizer (E29)", () => {
    const catalogue = [...filler, skill("deploy-app", "Развертывание приложения")];
    expect(rank("развертывание", catalogue, 5).map((h) => h.skill.name)).toEqual(["deploy-app"]);
  });

  it("falls back to the body when every description is empty (E30)", () => {
    const catalogue = [skill("a", "", "nothing here"), skill("b", "", "how to deploy a service"), skill("c", "", "other words")];
    expect(rank("deploy", catalogue, 5).map((h) => h.skill.name)).toEqual(["b"]);
  });

  it("returns nothing for an empty or stop-word-only query and never throws", () => {
    const catalogue = [skill("a", "alpha")];
    expect(rank("", catalogue, 5)).toEqual([]);
    expect(rank("the and for", catalogue, 5)).toEqual([]);
    expect(rank("alpha", [], 5)).toEqual([]);
  });

  it("weights a name hit above the same word in a description", () => {
    const hits = rank("deploy", [skill("other", "deploy things"), skill("deploy", "x")], 5);
    expect(hits[0].skill.name).toBe("deploy");
  });

  it("clamps to limit and sorts by descending score", () => {
    const catalogue = Array.from({ length: 10 }, (_, i) => skill(`s${i}`, "deploy ".repeat(i + 1)));
    const hits = rank("deploy", catalogue, 3);
    expect(hits).toHaveLength(3);
    expect(hits[0].score).toBeGreaterThanOrEqual(hits[1].score);
  });
});

describe("tokenize", () => {
  it("keeps letters and digits of length >= 2 in any script, drops stop words", () => {
    expect(tokenize("The Развертывание a x9 ship-it 日本語")).toEqual(["развертывание", "x9", "ship", "it", "日本語"]);
  });
});

describe("bodySnippet", () => {
  it("strips front matter, caps at 700 chars and reads each path once through the injected cache", () => {
    const dir = mkdtempSync(join(tmpdir(), "cm-snip-"));
    try {
      const file = join(dir, "SKILL.md");
      writeFileSync(file, `---\nname: x\n---\n${"a".repeat(900)}`);
      const cache = new Map<string, string>();
      const first = bodySnippet(file, cache);
      expect(first).toHaveLength(700);
      expect(first.startsWith("---")).toBe(false);
      writeFileSync(file, "changed");
      expect(bodySnippet(file, cache)).toBe(first);
      expect(bodySnippet(join(dir, "missing.md"), cache)).toBe("");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
