/**
 * Helpers for the skill-text contract tests (SEAM-K): locate the four package skills,
 * read their files, and scan their prose for repo-specific literals outside
 * `example` fences.
 * See change: add-portable-openspec-pipeline (test-plan #S103, #S104, #S105).
 */
import fs from "node:fs";
import path from "node:path";
import { PKG_DIR, REPO_ROOT } from "./dist.ts";

export { PKG_DIR, REPO_ROOT };

export const SKILLS_DIR = path.join(PKG_DIR, ".pi", "skills");
export const PIPELINE_SKILLS = ["plan-proposal", "ship-it", "ship-change", "setup-openspec-pipeline"] as const;
export const ORCHESTRATOR_SKILLS = ["plan-proposal", "ship-it", "ship-change"] as const;
export type SkillName = (typeof PIPELINE_SKILLS)[number];

export const skillDir = (name: SkillName): string => path.join(SKILLS_DIR, name);
export const readSkill = (name: SkillName, file = "SKILL.md"): string => fs.readFileSync(path.join(skillDir(name), file), "utf8");
/** Collapse whitespace so assertions survive prose line wrapping. */
export const flat = (s: string): string => s.replace(/\s+/g, " ");

/** Every file of a skill (SKILL.md, SKILL.agent.md, references/**), repo-relative-agnostic absolute paths. */
export function skillFiles(name: SkillName): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name === "SKILL.md" || e.name === "SKILL.agent.md" || p.includes(`${path.sep}references${path.sep}`)) out.push(p);
    }
  };
  walk(skillDir(name));
  return out.sort();
}

/**
 * The text with every fenced block whose info string starts with `example` removed.
 * Other fences (` ```sh `, ` ```bash `, bare ` ``` `) stay in: only an explicit
 * `example` fence is allowed to show a repo literal or a forbidden command.
 */
export function stripExampleFences(text: string): string {
  const out: string[] = [];
  let fence: { marker: string; example: boolean } | null = null;
  for (const line of text.split("\n")) {
    const m = /^(\s*)(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence === null) {
      if (m) {
        fence = { marker: m[2], example: /^\s*example/.test(m[3]) };
        if (!fence.example) out.push(line);
        continue;
      }
      out.push(line);
    } else {
      if (m && m[2].startsWith(fence.marker[0]) && m[2].length >= fence.marker.length && m[3].trim() === "") {
        if (!fence.example) out.push(line);
        fence = null;
        continue;
      }
      if (!fence.example) out.push(line);
    }
  }
  return out.join("\n");
}

/** The five repo literals of S103/S104: `develop` only as a whole word (case-sensitive), the rest as plain substrings. */
export const REPO_LITERALS: ReadonlyArray<{ name: string; re: RegExp }> = [
  { name: "develop", re: /\bdevelop\b/ },
  { name: ".worktrees", re: /\.worktrees/ },
  { name: "npm test", re: /npm test/ },
  { name: "docker/test-up.sh", re: /docker\/test-up\.sh/ },
  { name: "coderabbitai", re: /coderabbitai/ },
];

/** Names of the repo literals present in `text` once `example` fences are removed. */
export function scanRepoLiterals(text: string): string[] {
  const visible = stripExampleFences(text);
  return REPO_LITERALS.filter((l) => l.re.test(visible)).map((l) => l.name);
}

/** 1-based line numbers (in the fence-stripped text) matching `re`, for readable failures. */
export function matchLines(text: string, re: RegExp): string[] {
  return stripExampleFences(text)
    .split("\n")
    .filter((l) => re.test(l))
    .map((l) => l.trim());
}

/** Body of the `### <id> ` section (heading prefix `### <id>`), up to the next `##`/`###` heading. */
export function stepSection(text: string, id: string): string {
  const esc = id.replace(/\./g, "\\.");
  const start = text.search(new RegExp(`^### ${esc}\\.? `, "m"));
  if (start < 0) throw new Error(`missing step heading ### ${id}`);
  const rest = text.slice(text.indexOf("\n", start) + 1);
  const end = rest.search(/^##+ /m);
  return text.slice(start, text.indexOf("\n", start) + 1) + (end < 0 ? rest : rest.slice(0, end));
}
