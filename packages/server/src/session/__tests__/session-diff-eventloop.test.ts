/**
 * Event-loop responsiveness regression guard (6.1 / 6.3) for
 * fix-session-diff-eventloop-block. Uses REAL git (no mock) against a temp
 * repo with many changed files plus one large tracked file — the field-repro
 * shape (issue #353). Asserts the loop keeps servicing timers WHILE the diff
 * computes (the old per-file `spawnSync` loop starved it) and that the diff
 * still resolves correctly. Skips when git is unavailable. The tick-gap
 * (`maxGap < 500`) bounds live in `session-diff-eventloop.budget.test.ts`.
 */
import { rmSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildSessionDiff } from "../session-diff.js";
import { MiB, makeBigRepo, makeManyFilesRepo } from "./helpers/session-diff-git-repo.js";

let repo: string | undefined;

beforeAll(() => {
  repo = makeManyFilesRepo();
});

afterAll(() => {
  if (repo) rmSync(repo, { recursive: true, force: true });
});

describe("session-diff event-loop responsiveness", () => {
  it("services timers while a many-file + large-file diff computes", async () => {
    if (!repo) return; // git unavailable — skip

    let ticks = 0;
    const interval = setInterval(() => {
      ticks++;
    }, 10);

    let result: Awaited<ReturnType<typeof buildSessionDiff>>;
    try {
      result = await buildSessionDiff([], repo);
    } finally {
      clearInterval(interval);
    }

    // The diff resolved with the expected shape (git repo, files listed).
    expect(result.isGitRepo).toBe(true);
    expect(result.otherChanges.length).toBeGreaterThan(0);
    // The oversized tracked file is surfaced without a text gitDiff.
    const big = result.otherChanges.find((f) => f.path === "big.txt");
    expect(big).toBeDefined();
    expect(big?.gitDiff).toBeUndefined();
    // The loop kept ticking during the computation (not wedged by spawnSync).
    expect(ticks).toBeGreaterThan(0);
  });
});

// ── fix-session-diff-heap-retention: batched-diff output limit (32 MiB) ──────

describe("session-diff batched-diff output limit (real git)", () => {
  const dirs: string[] = [];
  afterAll(() => {
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
  });

  it("X8: an oversized (~34 MiB) worktree diff degrades to counts only with one warning", async () => {
    const dir = makeBigRepo("sd-oversize-", 17 * MiB, 1);
    if (!dir) return; // git unavailable — skip
    dirs.push(dir);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const result = await buildSessionDiff([], dir);
      expect(result.isGitRepo).toBe(true);
      for (const path of ["big.json", "s0.txt"]) {
        const entry = result.otherChanges.find((f) => f.path === path);
        expect(entry, path).toBeDefined();
        expect(entry?.additions).toBe(1);
        expect(entry?.deletions).toBe(1);
        expect(entry?.gitDiff).toBeUndefined();
      }
      expect(warn.mock.calls.filter((c) => String(c[0]).includes("[session-diff]"))).toHaveLength(1);
    } finally {
      warn.mockRestore();
    }
  }, 60_000);

  it("P1: a ~24 MiB (under-limit) diff + 50 small files keeps the loop responsive", async () => {
    const dir = makeBigRepo("sd-underlimit-", 12 * MiB, 50);
    if (!dir) return; // git unavailable — skip
    dirs.push(dir);

    let ticks = 0;
    const interval = setInterval(() => {
      ticks++;
    }, 10);
    let result: Awaited<ReturnType<typeof buildSessionDiff>>;
    try {
      result = await buildSessionDiff([], dir);
    } finally {
      clearInterval(interval);
    }
    expect(result.isGitRepo).toBe(true);
    // Under the limit: small files still carry text diffs (flattened copies).
    expect(result.otherChanges.find((f) => f.path === "s0.txt")?.gitDiff).toContain("+v2-0");
    expect(ticks).toBeGreaterThan(0);
  }, 60_000);
});
