import { execFileSync } from "node:child_process"; // ban:child_process-ok (test fixture: a repository with a two-commit history)
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { start } from "../../../../test-support/bin.js";
import { fullTree, succeeded } from "../../../../test-support/budget.js";

it("validates 6,324 tickets against a base ref in under 60 s (P5)", { timeout: 300_000 }, async () => {
  const root = fullTree();
  const home = join(root, ".home");
  mkdirSync(home);
  const env = { PATH: process.env.PATH, HOME: home, USER: "levente", GIT_CONFIG_SYSTEM: "/dev/null", GIT_CONFIG_GLOBAL: join(home, "none") };
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: root, env, stdio: ["ignore", "ignore", "inherit"] });
  git("init", "-q", "-b", "develop");
  git("add", "tickets");
  git("commit", "-q", "-m", "tickets");
  git("update-ref", "refs/remotes/origin/develop", "HEAD");
  git("switch", "-q", "-c", "work");
  succeeded(await start(["move", "JNG-6000", "in-review"], { cwd: root, env }));
  git("add", "tickets");
  git("commit", "-q", "--allow-empty", "-m", "move");
  const run = await start(["validate", "--base", "origin/develop"], { cwd: root, env });
  console.info(`validate --base: ${Math.round(run.ms)} ms`);
  succeeded(run);
  expect(run.ms).toBeLessThan(60_000);
});
