import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { CreateContext } from "../../core/attempt.js";

export function tmp(prefix = "sim-"): string {
  return realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
}

export function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" },
  }).trim();
}

/** A tmp git repo named `name` with one commit and the given files. */
export function repo(name = "p", files: Record<string, string> = { ".pi/skills/x/SKILL.md": "hello\n" }): string {
  const root = path.join(tmp("sim-repo-"), name);
  mkdirSync(root, { recursive: true });
  git(root, "init", "-q", "-b", "main");
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), body);
  }
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "init");
  return root;
}

export function ctxFor(cwd: string, agentDir: string, over: Partial<CreateContext> = {}): CreateContext {
  return {
    cwd,
    agentDir,
    homeDir: path.dirname(agentDir),
    trust: "agent",
    provenance: { model: "faux-1", provider: "faux", sessionId: "s-1", piVersion: "1.6.0" },
    ...over,
  };
}

export const baseRecord = (over: Record<string, unknown> = {}) => ({
  problem: { name: "Premature completion", description: "agent says done before tests pass" },
  what: "Added a verify-before-done rule to the skill",
  files: [".pi/skills/x/SKILL.md"],
  rationale: "Root cause: no rule requires a passing test run before claiming completion",
  predicted: [{ kind: "signature", value: "err:bash:enoent" }],
  ...over,
});
