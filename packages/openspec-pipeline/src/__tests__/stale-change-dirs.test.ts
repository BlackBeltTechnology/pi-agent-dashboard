/**
 * Resurrected change-dir guard: a branch that carries another change's stale
 * active folder (archived on origin/develop meanwhile) must not re-add it via
 * its squash merge. Real git repos with a bare origin.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { findResurrected, scanResurrected } from "../stale-change-dirs.ts";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "stale-dirs-"));
afterAll(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

function write(root: string, rel: string): void {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, `# ${rel}\n`);
}

function commit(repo: string, msg: string, ...files: string[]): void {
  for (const f of files) write(repo, f);
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", msg);
}

/** origin/develop archived `old`; branch os/mine carries a stale `old` plan plus its own and a fresh plan. */
function fixture(name: string): string {
  const root = path.join(tmpRoot, name);
  const origin = path.join(root, "origin.git");
  const repo = path.join(root, "repo");
  fs.mkdirSync(root, { recursive: true });
  git(root, "init", "-q", "--bare", "-b", "develop", origin);
  git(root, "init", "-q", "-b", "develop", repo);
  git(repo, "config", "user.email", "t@example.com");
  git(repo, "config", "user.name", "t");
  commit(repo, "base", "README.md");
  git(repo, "remote", "add", "origin", origin);
  git(repo, "push", "-q", "-u", "origin", "develop");
  git(repo, "checkout", "-q", "-b", "os/mine");
  commit(repo, "plan old (stale local copy)", "openspec/changes/old/proposal.md", "openspec/changes/old/tasks.md");
  commit(repo, "plan fresh", "openspec/changes/fresh/proposal.md");
  commit(repo, "mine", "openspec/changes/archive/2026-01-02-mine/proposal.md", "src/mine.ts");
  git(repo, "checkout", "-q", "develop");
  commit(repo, "old shipped", "openspec/changes/archive/2026-01-01-old/proposal.md");
  git(repo, "push", "-q", "origin", "develop");
  git(repo, "checkout", "-q", "os/mine");
  return repo;
}

describe("findResurrected (pure)", () => {
  it("flags only added top-level change dirs that are archived on base and not the own change", () => {
    const added = [
      "openspec/changes/old/proposal.md",
      "openspec/changes/old/specs/x/spec.md",
      "openspec/changes/fresh/proposal.md",
      "openspec/changes/mine/proposal.md",
      "openspec/changes/archive/2026-01-02-mine/proposal.md",
    ];
    const archive = ["openspec/changes/archive/2026-01-01-old", "openspec/changes/archive/2025-12-01-mine"];
    expect(findResurrected(added, archive, "mine")).toEqual(["old"]);
  });

  it("returns nothing when no added dir has an archived twin", () => {
    expect(findResurrected(["openspec/changes/fresh/proposal.md"], ["openspec/changes/archive/2026-01-01-old"], "mine")).toEqual([]);
  });
});

describe("scanResurrected (git)", () => {
  it("finds the stale dir against origin/develop's merge-base", () => {
    const repo = fixture("scan");
    expect(scanResurrected({ cwd: repo, change: "mine" }).dirs).toEqual(["old"]);
  });

  it("--fix removes and commits only the stale dir; a rescan is clean", () => {
    const repo = fixture("fix");
    const r = scanResurrected({ cwd: repo, change: "mine", fix: true });
    expect(r.dirs).toEqual(["old"]);
    expect(r.committed).toBe(true);
    expect(fs.existsSync(path.join(repo, "openspec/changes/old"))).toBe(false);
    expect(fs.existsSync(path.join(repo, "openspec/changes/fresh/proposal.md"))).toBe(true);
    expect(git(repo, "status", "--porcelain")).toBe("");
    expect(scanResurrected({ cwd: repo, change: "mine" }).dirs).toEqual([]);
  });

  it("clean branch: nothing found, nothing committed", () => {
    const repo = fixture("clean");
    git(repo, "rm", "-r", "-q", "openspec/changes/old");
    git(repo, "commit", "-q", "-m", "drop");
    const head = git(repo, "rev-parse", "HEAD");
    const r = scanResurrected({ cwd: repo, change: "mine", fix: true });
    expect(r).toEqual({ dirs: [], committed: false });
    expect(git(repo, "rev-parse", "HEAD")).toBe(head);
  });
});
