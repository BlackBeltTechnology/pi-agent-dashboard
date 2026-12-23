/** Read-only git recipes of the ticket board header. See change: add-ticket-boardui (design D8). */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  GIT_READONLY_BRANCH,
  GIT_READONLY_CHANGED_PATHS,
  GIT_READONLY_NEWER_COMMITS,
  GIT_READONLY_PREFIX,
  GIT_READONLY_SHORT_HEAD,
} from "../platform/git.js";
import { runAsync } from "../platform/runner.js";

let cwd: string;
const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd, encoding: "utf8" }).trim();

beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), "git-readonly-"));
  git("init", "-q", "-b", "main");
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

describe("read-only git recipes", () => {
  it("every recipe passes --no-optional-locks", () => {
    const input = { cwd, path: "tickets/", ref: "origin/HEAD" };
    for (const recipe of [GIT_READONLY_BRANCH, GIT_READONLY_SHORT_HEAD, GIT_READONLY_PREFIX, GIT_READONLY_CHANGED_PATHS, GIT_READONLY_NEWER_COMMITS]) {
      expect(recipe.argv(input).slice(0, 2)).toEqual(["git", "--no-optional-locks"]);
    }
  });

  it("names an unborn branch and nothing for a detached HEAD", async () => {
    expect(await runAsync(GIT_READONLY_BRANCH, { cwd }, { cwd })).toEqual({ ok: true, value: "main" });
    git("commit", "-q", "--allow-empty", "-m", "x");
    git("checkout", "-q", "--detach");
    expect(await runAsync(GIT_READONLY_BRANCH, { cwd }, { cwd })).toEqual({ ok: true, value: undefined });
    expect(await runAsync(GIT_READONLY_SHORT_HEAD, { cwd }, { cwd })).toEqual({ ok: true, value: git("rev-parse", "--short", "HEAD") });
  });

  it("lists unquoted paths, both sides of a rename included", async () => {
    mkdirSync(join(cwd, "tickets/T-1"), { recursive: true });
    writeFileSync(join(cwd, "tickets/T-1/a.md"), "some text\nmore text\n");
    git("add", ".");
    git("commit", "-q", "-m", "x");
    git("mv", "tickets/T-1", "tickets/T-2");
    mkdirSync(join(cwd, "tickets/T-7/attachments"), { recursive: true });
    writeFileSync(join(cwd, "tickets/T-7/attachments/é x.png"), "x");
    const result = await runAsync(GIT_READONLY_CHANGED_PATHS, { cwd, path: "tickets/" }, { cwd });
    expect(result.ok && result.value.map((p) => p.normalize("NFC")).sort()).toEqual(["tickets/T-1/a.md", "tickets/T-2/a.md", "tickets/T-7/attachments/é x.png"]);
  });

  it("counts newer commits of a ref and fails for a missing one", async () => {
    git("commit", "-q", "--allow-empty", "-m", "x");
    expect((await runAsync(GIT_READONLY_NEWER_COMMITS, { cwd, ref: "origin/HEAD", path: "tickets/" }, { cwd })).ok).toBe(false);
    git("branch", "newer");
    git("checkout", "-q", "newer");
    mkdirSync(join(cwd, "tickets"));
    writeFileSync(join(cwd, "tickets/a"), "x");
    git("add", ".");
    git("commit", "-q", "-m", "y");
    git("checkout", "-q", "main");
    expect(await runAsync(GIT_READONLY_NEWER_COMMITS, { cwd, ref: "newer", path: "tickets/" }, { cwd })).toEqual({ ok: true, value: 1 });
  });
});
