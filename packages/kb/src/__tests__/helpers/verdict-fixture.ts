// Shared fixtures for the verdict tests (blocking + budget). See change: migrate-budget-assertions (M-kb-07, M-kb-08).
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { KbHit } from "../../types.js";

export const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" });

export function hit(partial: Partial<KbHit> & { body?: string }): KbHit {
  return {
    root: ".",
    path: "AGENTS.md",
    headingPath: "DOX — src",
    chunkId: "t:1",
    docType: "agents",
    score: 1,
    snippet: "",
    ...partial,
  };
}

/** A DOX table row whose subject file is `f`. */
export const row = (f: string) => `| File | Purpose |\n|------|---------|\n| \`${f}\` | X. |\n`;

/** A hit whose DOX row names the (absent) subject `f`. */
export const absentHit = (f: string) => hit({ body: row(f) });

/** Git repo at `repo` with 500 files committed, then `git mv`-staged into `moved/` (the P5 rename scan input). */
export function buildRenameRepo(repo: string): void {
  git(repo, "init", "-q");
  git(repo, "config", "user.email", "t@t.t");
  git(repo, "config", "user.name", "t");
  for (let i = 0; i < 500; i++) writeFileSync(join(repo, `f${i}.ts`), `export const v${i} = ${i}; // padding so rename similarity is stable\n`);
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", "v1");
  mkdirSync(join(repo, "moved"));
  for (let i = 0; i < 500; i++) git(repo, "mv", `f${i}.ts`, `moved/f${i}.ts`);
}
