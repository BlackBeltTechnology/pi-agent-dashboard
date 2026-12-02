/**
 * Real-git repo builders for the session-diff event-loop suites: `session-diff-eventloop.test.ts` (functional
 * outcomes) and `session-diff-eventloop.budget.test.ts` (the tick-gap bounds). Both need identical repos.
 *
 * See change: migrate-budget-assertions (fix-session-diff-eventloop-block, fix-session-diff-heap-retention).
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const MiB = 1024 * 1024;

export function git(cwd: string, ...args: string[]): void {
  execFileSync("git", args, { cwd, stdio: "ignore" });
}

/** ~80 small tracked files + one large tracked file (the heavy blob), all dirtied; `undefined` when git is unavailable. */
export function makeManyFilesRepo(): string | undefined {
  const repo = mkdtempSync(join(tmpdir(), "sd-eventloop-"));
  try {
    git(repo, "init", "-q");
    git(repo, "config", "user.email", "t@t");
    git(repo, "config", "user.name", "t");
    for (let i = 0; i < 80; i++) writeFileSync(join(repo, `f${i}.txt`), `v1-${i}\n`);
    writeFileSync(join(repo, "big.txt"), `${"x".repeat(4 * 1024 * 1024)}\n`);
    git(repo, "add", "-A");
    git(repo, "commit", "-qm", "init");
    // Dirty every file so the diff has real work to do.
    for (let i = 0; i < 80; i++) writeFileSync(join(repo, `f${i}.txt`), `v2-${i}\nmore\n`);
    writeFileSync(join(repo, "big.txt"), `${"y".repeat(4 * 1024 * 1024)}\nchanged\n`);
    return repo;
  } catch {
    rmSync(repo, { recursive: true, force: true });
    return undefined;
  }
}

/** Temp repo with one tracked single-line `bigBytes` JSON + `small` small files, all modified. */
export function makeBigRepo(prefix: string, bigBytes: number, small: number): string | undefined {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  try {
    git(dir, "init", "-q");
    git(dir, "config", "user.email", "t@t");
    git(dir, "config", "user.name", "t");
    writeFileSync(join(dir, "big.json"), `"${"a".repeat(bigBytes)}"\n`);
    for (let i = 0; i < small; i++) writeFileSync(join(dir, `s${i}.txt`), `v1-${i}\n`);
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", "init");
    writeFileSync(join(dir, "big.json"), `"${"b".repeat(bigBytes)}"\n`);
    for (let i = 0; i < small; i++) writeFileSync(join(dir, `s${i}.txt`), `v2-${i}\n`);
    return dir;
  } catch {
    rmSync(dir, { recursive: true, force: true });
    return undefined;
  }
}
