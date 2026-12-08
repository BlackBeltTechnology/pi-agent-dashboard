/**
 * Real temp git repo with 200 changed files (the server's `MAX_FILES` cap) for `session-diff.perf.test.ts`
 * (blocking functional outcome) and its `session-diff.budget.test.ts` sibling (the p95 bound).
 * `makeChangedRepo()` returns the repo path; each file owns its `repo` variable and removes it in `afterAll`.
 *
 * See change: migrate-budget-assertions (B-srv-131; design D3).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";

export const FILE_COUNT = 200;

const body = (rev: number) => Array.from({ length: 40 }, (_, i) => `line ${i} rev ${rev}`).join("\n");
export const relPath = (i: number) => `src/pkg${i % 10}/file-${i}.ts`;

export function writeEvent(path: string, timestamp: number): DashboardEvent {
  return {
    eventType: "tool_execution_start",
    timestamp,
    data: { type: "tool_execution_start", toolName: "Write", toolCallId: `tc-${timestamp}`, args: { path, content: body(2) } },
  };
}

/** Build the repo: 200 tracked files committed at rev 1, then every one modified to rev 2. */
export function makeChangedRepo(): string {
  const repo = mkdtempSync(join(tmpdir(), "session-diff-perf-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: repo, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "perf@example.test");
  git("config", "user.name", "perf");
  git("config", "commit.gpgsign", "false");
  for (let i = 0; i < 10; i++) mkdirSync(join(repo, `src/pkg${i}`), { recursive: true });
  for (let i = 0; i < FILE_COUNT; i++) writeFileSync(join(repo, relPath(i)), body(1));
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  // 200 changed files: modify every tracked file the session "wrote".
  for (let i = 0; i < FILE_COUNT; i++) writeFileSync(join(repo, relPath(i)), body(2));
  return repo;
}
