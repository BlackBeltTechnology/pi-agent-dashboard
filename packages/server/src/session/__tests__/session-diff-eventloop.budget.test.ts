/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Event-loop tick-gap bounds of `buildSessionDiff` over real git (`maxGap < 500`): a many-file + large-file
 * diff (6.1) and a ~24 MiB under-limit diff + 50 small files (P1). The functional outcomes of both cases stay
 * in `session-diff-eventloop.test.ts`. Spawns git only through `execFileSync` in the shared repo builders.
 *
 * Split from `session-diff-eventloop.test.ts`. See change: migrate-budget-assertions
 * (fix-session-diff-eventloop-block, fix-session-diff-heap-retention).
 */
import { rmSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { buildSessionDiff } from "../session-diff.js";
import { MiB, makeBigRepo, makeManyFilesRepo } from "./helpers/session-diff-git-repo.js";

const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

/** Run `buildSessionDiff` while a 10 ms interval measures the largest gap between ticks. */
async function diffWithTickGap(dir: string) {
  let ticks = 0;
  let lastTick = Date.now();
  let maxGap = 0;
  const interval = setInterval(() => {
    const now = Date.now();
    maxGap = Math.max(maxGap, now - lastTick);
    lastTick = now;
    ticks++;
  }, 10);
  try {
    await buildSessionDiff([], dir);
  } finally {
    clearInterval(interval);
  }
  return { ticks, maxGap };
}

describe("session-diff event-loop responsiveness", () => {
  it("services timers while a many-file + large-file diff computes", async () => {
    const repo = makeManyFilesRepo();
    if (!repo) return; // git unavailable — skip
    dirs.push(repo);

    const { ticks, maxGap } = await diffWithTickGap(repo);
    // The loop kept ticking during the computation (not wedged by spawnSync).
    expect(ticks).toBeGreaterThan(0);
    // No single tick gap blew a generous responsiveness budget.
    expect(maxGap).toBeLessThan(500);
  });

  it("P1: a ~24 MiB (under-limit) diff + 50 small files keeps the loop responsive", async () => {
    const dir = makeBigRepo("sd-underlimit-", 12 * MiB, 50);
    if (!dir) return; // git unavailable — skip
    dirs.push(dir);

    const { ticks, maxGap } = await diffWithTickGap(dir);
    expect(ticks).toBeGreaterThan(0);
    expect(maxGap).toBeLessThan(500);
  }, 60_000);
});
