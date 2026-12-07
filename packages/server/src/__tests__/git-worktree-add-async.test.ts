/**
 * Bounded async `git worktree add` (`addWorktree` / `addWorktreeFromPr` /
 * `runGitBounded`): budget verdict, process-group kill, own-residue cleanup.
 *
 * Slow git is `slow-git.mjs` (design Decision 5) injected through the internal
 * `{ budgetMs, gitCommand }` seam. `SLOW_GIT_AFTER=1` makes it run the real git
 * FIRST and linger afterwards, so a finished-but-still-running checkout leaves
 * real residue (registration, directory, branch) for the cleanup to undo.
 *
 * test-plan: E1–E16 (change: make-worktree-add-async). The Windows twin (X10)
 * runs this same file on `windows-latest` via `ci-windows-worktree-add.yml`.
 */
import { execSync } from "node:child_process";
import { EventEmitter } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addWorktree, addWorktreeFromPr, runGitBounded } from "../git-worktree/git-operations.js";

const SLOW_GIT = fileURLToPath(new URL("./fixtures/slow-git.mjs", import.meta.url));
const slowGit = [process.execPath, SLOW_GIT] as [string, ...string[]];
const isWin = process.platform === "win32";

function git(cmd: string, cwd: string): string {
  return execSync(`git ${cmd}`, { cwd, stdio: ["pipe", "pipe", "pipe"], encoding: "utf-8" }).trim();
}
function gitOk(cmd: string, cwd: string): boolean {
  try {
    git(cmd, cwd);
    return true;
  } catch {
    return false;
  }
}
function makeRepo(): string {
  // `.native`: expand a Windows 8.3 temp dir (`RUNNER~1`) to the long path git prints.
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "git-wt-async-")));
  git("-c init.defaultBranch=main init", dir);
  git("config user.email test@test.com", dir);
  git("config user.name Test", dir);
  writeFileSync(join(dir, "README.md"), "init");
  git("add .", dir);
  git("commit -m init", dir);
  return dir;
}
const adminDirs = (repo: string): string[] => {
  try {
    return readdirSync(join(repo, ".git", "worktrees")).sort();
  } catch {
    return [];
  }
};
/** Git for Windows prints forward slashes; `join()` writes backslashes there. Compare in one form. */
const norm = (p: string): string => p.replace(/\\/g, "/");
const listed = (repo: string): string => norm(git("worktree list --porcelain", repo));
const branchExists = (repo: string, b: string): boolean => gitOk(`show-ref --verify --quiet refs/heads/${b}`, repo);
const TIMEOUT_RE = /^git worktree add timed out after \d+(\.\d+)?s/;

describe("addWorktree — bounded async git", () => {
  let repo: string;
  let tmp: string;
  const made: string[] = [];
  const setSlow = (env: Record<string, string>) => {
    for (const [k, v] of Object.entries(env)) process.env[k] = v;
  };
  /** Real git runs FIRST (real residue), then lingers; the DONE file proves git finished. */
  const setAfter = () => setSlow({ SLOW_MS: "10000", SLOW_GIT_AFTER: "1", SLOW_GIT_DONE_FILE: join(tmp, "git.done") });
  const expectGitFinished = () => expect(readFileSync(join(tmp, "git.done"), "utf-8")).toBe("0");
  const expectTimeout = (res: { ok: boolean; message?: string }) => {
    expect(res.ok).toBe(false);
    expect(res.message).toMatch(TIMEOUT_RE);
  };
  beforeEach(() => {
    repo = makeRepo();
    tmp = realpathSync.native(mkdtempSync(join(tmpdir(), "slow-git-aux-")));
    made.push(repo, tmp);
  });
  afterEach(() => {
    for (const k of ["SLOW_MS", "SLOW_GIT_PID_FILE", "SLOW_GIT_AFTER", "SLOW_GIT_DONE_FILE"]) delete process.env[k];
    for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it("E16: both entry points return a Promise (callers must await)", async () => {
    const a = addWorktree({ cwd: repo, base: "--bad" });
    const b = addWorktreeFromPr({ cwd: repo, prNumber: -1 });
    expect(a).toBeInstanceOf(Promise);
    expect(b).toBeInstanceOf(Promise);
    expect(await a).toMatchObject({ ok: false, error: "invalid_ref" });
    expect(await b).toMatchObject({ ok: false });
  });

  it("E1: a slow add inside the budget succeeds", async () => {
    setSlow({ SLOW_MS: "300" });
    const res = await addWorktree({ cwd: repo, base: "main", newBranch: "f1" }, { budgetMs: 10_000, gitCommand: slowGit });
    expect(res.ok, JSON.stringify(res)).toBe(true);
    expect(existsSync(join(repo, ".worktrees", "f1"))).toBe(true);
    expect(listed(repo)).toContain(norm(join(repo, ".worktrees", "f1")));
  });

  it("E2: over budget → timeout message, own residue removed, nothing else touched", async () => {
    setAfter();
    const before = adminDirs(repo);
    const res = await addWorktree({ cwd: repo, base: "main", newBranch: "f2" }, { budgetMs: 1500, gitCommand: slowGit });
    expectGitFinished();
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toBe("git_failed");
    expect(res.message).toMatch(TIMEOUT_RE);
    expect(res.message).not.toContain("cleanup incomplete");
    const target = join(repo, ".worktrees", "f2");
    expect(existsSync(target)).toBe(false);
    expect(listed(repo)).not.toContain(norm(target));
    expect(branchExists(repo, "f2")).toBe(false);
    expect(adminDirs(repo)).toEqual(before);
  });

  it.skipIf(isWin)("E3: the whole process group is terminated (git's child dies too)", async () => {
    const pidFile = join(tmp, "child.pid");
    setSlow({ SLOW_MS: "10000", SLOW_GIT_PID_FILE: pidFile });
    const res = await addWorktree({ cwd: repo, base: "main", newBranch: "f3" }, { budgetMs: 800, gitCommand: slowGit });
    expect(res.ok).toBe(false);
    const childPid = Number(readFileSync(pidFile, "utf-8"));
    expect(childPid).toBeGreaterThan(1);
    expect(() => process.kill(childPid, 0)).toThrow(/ESRCH/);
  });

  // test-plan X10: the Windows twin of E3 — `taskkill /F /T` reaches git's child.
  it.skipIf(!isWin)("X10: the child of a timed-out add is gone (taskkill /T) and the target is absent", async () => {
    const pidFile = join(tmp, "child.pid");
    setSlow({ SLOW_MS: "10000", SLOW_GIT_PID_FILE: pidFile });
    const res = await addWorktree({ cwd: repo, base: "main", newBranch: "x10" }, { budgetMs: 800, gitCommand: slowGit });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toBe("git_failed");
      expect(res.message).toMatch(TIMEOUT_RE);
    }
    const childPid = Number(readFileSync(pidFile, "utf-8"));
    const out = execSync(`tasklist /FI "PID eq ${childPid}"`, { encoding: "utf-8" });
    expect(out).not.toContain(String(childPid));
    expect(existsSync(join(repo, ".worktrees", "x10"))).toBe(false);
  });

  describe("E4: exit 0 at the budget boundary wins (runner verdict)", () => {
    const fakeChild = () => {
      const child: any = new EventEmitter();
      child.pid = 4242;
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      return child;
    };
    it("kill sent, then a clean exit 0 → not killedByBudget", async () => {
      const child = fakeChild();
      const killGroup = vi.fn(async () => {
        child.emit("exit", 0, null);
        child.emit("close", 0, null);
      });
      const res = await runGitBounded(["status"], {
        cwd: repo,
        budgetMs: 20,
        spawnFn: (() => child) as any,
        killGroup,
      });
      expect(killGroup).toHaveBeenCalledOnce();
      expect(res).toMatchObject({ code: 0, signal: null, killedByBudget: false });
    });
    it("kill sent, then the child dies by the signal → killedByBudget", async () => {
      const child = fakeChild();
      const res = await runGitBounded(["status"], {
        cwd: repo,
        budgetMs: 20,
        spawnFn: (() => child) as any,
        killGroup: async () => {
          child.emit("exit", null, "SIGTERM");
          child.emit("close", null, "SIGTERM");
        },
      });
      expect(res).toMatchObject({ code: null, signal: "SIGTERM", killedByBudget: true });
    });
    it("the child ends by itself before the timer → never killedByBudget, no kill", async () => {
      const child = fakeChild();
      const killGroup = vi.fn(async () => undefined);
      const p = runGitBounded(["status"], {
        cwd: repo,
        budgetMs: 5_000,
        spawnFn: (() => child) as any,
        killGroup,
      });
      child.stderr.emit("data", "fatal: boom");
      child.emit("exit", 128, null);
      child.emit("close", 128, null);
      expect(await p).toMatchObject({ code: 128, stderr: "fatal: boom", killedByBudget: false });
      expect(killGroup).not.toHaveBeenCalled();
    });
  });

  it.skipIf(isWin)("E5: an external SIGTERM is not called a timeout", async () => {
    const pidFile = join(tmp, "child.pid");
    setSlow({ SLOW_MS: "10000", SLOW_GIT_PID_FILE: pidFile });
    const pending = addWorktree({ cwd: repo, base: "main", newBranch: "f5" }, { budgetMs: 30_000, gitCommand: slowGit });
    const selfFile = `${pidFile}.self`;
    for (let i = 0; i < 100 && !existsSync(selfFile); i++) await new Promise((r) => setTimeout(r, 50));
    process.kill(Number(readFileSync(selfFile, "utf-8")), "SIGTERM");
    const res = await pending;
    // An external SIGTERM to the wrapper does not take its sleeper down: don't leak it past the test.
    try {
      process.kill(Number(readFileSync(pidFile, "utf-8")), "SIGKILL");
    } catch {
      /* already gone */
    }
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toBe("git_failed");
    expect(res.message).not.toContain("timed out");
  });

  it("E6: a genuine git error keeps its code", async () => {
    git("branch taken", repo);
    const res = await addWorktree({ cwd: repo, base: "main", newBranch: "taken" }, { budgetMs: 20_000 });
    expect(res).toMatchObject({ ok: false, error: "branch_exists" });
  });

  it("E7: cleanup leaves another (prunable) registration alone", async () => {
    const otherPath = join(repo, ".worktrees", "other");
    git(`worktree add -b other "${otherPath}" main`, repo);
    rmSync(otherPath, { recursive: true, force: true });
    setAfter();
    const res = await addWorktree({ cwd: repo, base: "main", newBranch: "f7" }, { budgetMs: 1500, gitCommand: slowGit });
    expectGitFinished();
    expectTimeout(res);
    expect(listed(repo)).toContain(norm(otherPath));
    expect(branchExists(repo, "other")).toBe(true);
  });

  it("E8: an explicit pre-existing EMPTY real dir target is removed and unregistered", async () => {
    const target = join(tmp, "explicit-empty");
    mkdirSync(target);
    setAfter();
    const res = await addWorktree({ cwd: repo, base: "main", newBranch: "f8", path: target }, { budgetMs: 1500, gitCommand: slowGit });
    expectGitFinished();
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.message).toMatch(TIMEOUT_RE);
    expect(existsSync(target)).toBe(false);
    expect(listed(repo)).not.toContain(norm(target));
    expect(branchExists(repo, "f8")).toBe(false);
  });

  it.skipIf(isWin)("E9: a symlinked target is never cleaned automatically", async () => {
    const real = join(tmp, "D");
    mkdirSync(real);
    const link = join(tmp, "link");
    symlinkSync(real, link);
    setSlow({ SLOW_MS: "10000" });
    const res = await addWorktree({ cwd: repo, base: "main", newBranch: "f9", path: link }, { budgetMs: 600, gitCommand: slowGit });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.message).toContain("cleanup incomplete");
    expect(existsSync(link)).toBe(true);
    expect(existsSync(real)).toBe(true);
  });

  it("E10: a pre-existing branch checked out by the add is never deleted", async () => {
    git("branch keep", repo);
    const tip = git("rev-parse keep", repo);
    setAfter();
    const res = await addWorktree({ cwd: repo, base: "keep" }, { budgetMs: 1500, gitCommand: slowGit });
    expectGitFinished();
    expectTimeout(res);
    expect(branchExists(repo, "keep")).toBe(true);
    expect(git("rev-parse keep", repo)).toBe(tip);
    expect(existsSync(join(repo, ".worktrees", "keep"))).toBe(false);
    expect(listed(repo)).not.toContain(norm(join(repo, ".worktrees", "keep")));
  });

  it("E11: a DWIM-created tracking branch is removed", async () => {
    const remote = join(tmp, "remote.git");
    git(`init --bare "${remote}"`, tmp);
    git(`remote add origin "${remote}"`, repo);
    git("push origin main:foo", repo);
    git("fetch origin", repo);
    expect(branchExists(repo, "foo")).toBe(false);
    setAfter();
    const res = await addWorktree({ cwd: repo, base: "origin/foo" }, { budgetMs: 1500, gitCommand: slowGit });
    expectGitFinished();
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.message).toMatch(TIMEOUT_RE);
    expect(branchExists(repo, "foo")).toBe(false);
    expect(existsSync(join(repo, ".worktrees", "foo"))).toBe(false);
  });

  it("E12: a missing git binary reports git_not_found", async () => {
    const res = await addWorktree({ cwd: repo, base: "main", newBranch: "f12" }, { gitCommand: ["/nonexistent/git"] });
    expect(res).toMatchObject({ ok: false, error: "git_not_found" });
  });

  describe("addWorktreeFromPr", () => {
    beforeEach(() => {
      const remote = join(tmp, "origin.git");
      git(`init --bare "${remote}"`, tmp);
      git(`remote add origin "${remote}"`, repo);
      git("push origin main:refs/pull/7/head", repo);
    });
    const prRefExists = () => gitOk("show-ref --verify --quiet refs/pr/7", repo);

    it("E13: timeout removes the ref this request fetched, the branch and the target", async () => {
      setAfter();
      const res = await addWorktreeFromPr({ cwd: repo, prNumber: 7 }, { budgetMs: 1500, gitCommand: slowGit });
      expectGitFinished();
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toBe("git_failed");
        expect(res.message).toMatch(TIMEOUT_RE);
      }
      expect(prRefExists()).toBe(false);
      expect(branchExists(repo, "pr-7")).toBe(false);
      expect(existsSync(join(repo, ".worktrees", "pr-7"))).toBe(false);
    });

    it("E14: a pre-existing refs/pr/<N> is kept (it is a cache)", async () => {
      git("update-ref refs/pr/7 main", repo);
      setAfter();
      const res = await addWorktreeFromPr({ cwd: repo, prNumber: 7 }, { budgetMs: 1500, gitCommand: slowGit });
      expectGitFinished();
      expectTimeout(res);
      expect(prRefExists()).toBe(true);
      expect(branchExists(repo, "pr-7")).toBe(false);
    });

    it("E15: a slow add inside the budget succeeds", async () => {
      setSlow({ SLOW_MS: "300" });
      const res = await addWorktreeFromPr({ cwd: repo, prNumber: 7 }, { budgetMs: 10_000, gitCommand: slowGit });
      expect(res.ok, JSON.stringify(res)).toBe(true);
      expect(existsSync(join(repo, ".worktrees", "pr-7"))).toBe(true);
    });
  });
});
