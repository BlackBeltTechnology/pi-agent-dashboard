/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * test-plan #P2 — `listWorktrees` adds negligible wall-clock over the git invocation (< 2x the composite).
 * Moved from `git-worktree.test.ts`; the `listWorktrees` outcomes are covered by the sibling cases.
 * Spawns `git` via `execSync` only (outside the real-process predicate, design D10).
 * See change: migrate-budget-assertions.
 */
import { execSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { addWorktree, listWorktrees, resolveMainPath } from "../git-worktree/git-operations.js";

describe("listWorktrees — latency", () => {
  function makeRepo(): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "git-wt-exists-")));
    const git = (cmd: string, cwd = dir) =>
      execSync(`git ${cmd}`, { cwd, stdio: ["pipe", "pipe", "pipe"], encoding: "utf-8" });
    git("-c init.defaultBranch=main init");
    git("config user.email test@test.com");
    git("config user.name Test");
    writeFileSync(join(dir, "README.md"), "init\n");
    git("add .");
    git("commit -m init");
    return dir;
  }

  // test-plan #P2 — the statSync-per-entry cost stays in the noise of the
  // `git worktree list` execSync the call already pays.
  it("adds negligible wall-clock over the git invocation itself", async () => {
    const repo = makeRepo();
    try {
      for (let i = 0; i < 50; i++) {
        const add = await addWorktree({ cwd: repo, base: "main", newBranch: `feat/p${i}` });
        expect(add.ok).toBe(true);
      }
      const median = (xs: number[]) => xs.slice().sort((x, y) => x - y)[Math.floor(xs.length / 2)];
      const time = (fn: () => void) => {
        const t = performance.now();
        fn();
        return performance.now() - t;
      };
      const withStat: number[] = [];
      const gitOnly: number[] = [];
      for (let i = 0; i < 20; i++) {
        gitOnly.push(time(() => {
          execSync("git worktree list --porcelain", {
            cwd: repo, stdio: ["pipe", "pipe", "pipe"], encoding: "utf-8",
          });
        }));
        withStat.push(time(() => { listWorktrees(repo); }));
      }
      const entries = listWorktrees(repo);
      expect(entries.length).toBeGreaterThanOrEqual(51);
      // The added per-entry work must not dominate the git calls. The per-call
      // baseline is now `git worktree list` PLUS one `resolveMainPath` probe
      // round (D7 accepts the extra spawns), so the composite baseline is the
      // sum of the two measured components — listWorktrees must stay within
      // 2× of it.
      const resolveOnly: number[] = [];
      for (let i = 0; i < 20; i++) {
        resolveOnly.push(time(() => { resolveMainPath(repo); }));
      }
      const composite = median(gitOnly) + median(resolveOnly);
      expect(median(withStat)).toBeLessThan(composite * 2);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 120_000);
});
