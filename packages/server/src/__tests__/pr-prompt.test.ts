/**
 * `buildPrPromptAsync` — bounded commit-log + diffstat prompt for AI PR text.
 * Real tmpdir git repos. See change: add-ai-pr-description.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as platformExec from "@blackbelt-technology/pi-dashboard-shared/platform/exec.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildPrPromptAsync, PR_PROMPT_MAX_COMMITS, PR_PROMPT_MAX_STAT_LINES } from "../git-worktree/pr-prompt.js";

const git = (args: string[], cwd: string) => execFileSync("git", args, { cwd, encoding: "utf-8", stdio: ["pipe", "pipe", "pipe"] }).trim();

function commit(repo: string, file: string, content: string, msg: string): void {
  writeFileSync(join(repo, file), content);
  git(["add", "."], repo);
  git(["commit", "-m", msg], repo);
}

describe("buildPrPromptAsync", () => {
  let repo: string;
  beforeEach(() => {
    repo = realpathSync(mkdtempSync(join(tmpdir(), "pr-prompt-")));
    git(["-c", "init.defaultBranch=main", "init"], repo);
    git(["config", "user.email", "t@t.com"], repo);
    git(["config", "user.name", "T"], repo);
    commit(repo, "README.md", "init\n", "init");
  });
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(repo, { recursive: true, force: true });
  });

  it("never labels one branch with another branch's commits when HEAD moves between probes (review: one snapshot)", async () => {
    git(["checkout", "-b", "feat/a"], repo);
    commit(repo, "a.ts", "a\n", "A commit");
    git(["checkout", "main"], repo);
    git(["checkout", "-b", "feat/b"], repo);
    commit(repo, "b.ts", "b\n", "B commit");
    git(["checkout", "feat/a"], repo);
    // The async builder yields between probes, so a concurrent checkout can land mid-build: switch
    // branch right after the first branch probe returns.
    const real = platformExec.execFileAsync;
    let switched = false;
    vi.spyOn(platformExec, "execFileAsync").mockImplementation((async (file: any, args: any, opts: any) => {
      const out = await (real as any)(file, args, opts);
      if (!switched && file === "git" && args?.[0] === "rev-parse" && args?.includes("--abbrev-ref")) {
        switched = true;
        git(["checkout", "feat/b"], repo);
      }
      return out;
    }) as any);
    const r = await buildPrPromptAsync({ cwd: repo });
    expect(switched).toBe(true);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const prompt = r.data?.prompt ?? "";
    const onA = prompt.includes("Branch: feat/a ");
    expect(onA ? !prompt.includes("B commit") && !prompt.includes("b.ts") : !prompt.includes("A commit") && !prompt.includes("a.ts")).toBe(true);
    expect(prompt).toMatch(/Branch: feat\/[ab] /);
  });

  it("includes commit subjects, bodies and the diffstat — never file contents", async () => {
    git(["checkout", "-b", "feat/x"], repo);
    commit(repo, "alpha.ts", "SECRET_FILE_CONTENT_ALPHA\n", "add alpha\n\nexplains why alpha exists");
    commit(repo, "beta.ts", "SECRET_FILE_CONTENT_BETA\n", "add beta");
    const r = await buildPrPromptAsync({ cwd: repo });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data?.prompt).toContain("add alpha");
    expect(r.data?.prompt).toContain("explains why alpha exists");
    expect(r.data?.prompt).toContain("add beta");
    expect(r.data?.prompt).toContain("alpha.ts");
    expect(r.data?.prompt).toContain("beta.ts");
    expect(r.data?.prompt).not.toContain("SECRET_FILE_CONTENT");
    expect(r.data?.branch).toBe("feat/x");
    expect(r.data?.base).toBe("main");
  });

  it("caps commits and diffstat lines", async () => {
    git(["checkout", "-b", "feat/big"], repo);
    const n = PR_PROMPT_MAX_COMMITS + 5;
    for (let i = 0; i < n; i++) commit(repo, `f${i}.txt`, `${i}\n`, `commit number ${i}`);
    const r = await buildPrPromptAsync({ cwd: repo });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const subjects = (r.data?.prompt.match(/commit number \d+/g) ?? []).length;
    expect(subjects).toBe(PR_PROMPT_MAX_COMMITS);
    const statLines = (r.data?.prompt.match(/f\d+\.txt\s+\|/g) ?? []).length;
    expect(statLines).toBeLessThanOrEqual(PR_PROMPT_MAX_STAT_LINES);
    expect(r.data?.commitCount).toBe(n);
  });

  it("returns nothing_to_summarize when the branch is level with base", async () => {
    git(["checkout", "-b", "feat/empty"], repo);
    const r = await buildPrPromptAsync({ cwd: repo });
    expect(r).toEqual({ ok: false, code: "nothing_to_summarize" });
  });

  it("returns base_not_found when no base branch exists", async () => {
    git(["checkout", "-b", "solo"], repo);
    git(["branch", "-D", "main"], repo);
    const r = await buildPrPromptAsync({ cwd: repo });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("base_not_found");
  });
});
