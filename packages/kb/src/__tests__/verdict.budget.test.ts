/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Async bounded rename scan (bound-kb-search-freshness, P5): ~500 staged renames through the default async
 * runner finish under RENAME_SCAN_TIMEOUT_MS with bounded event-loop lag. The MOVED verdict stays asserted
 * in the blocking case of `verdict.test.ts`. Spawns real git.
 * See change: migrate-budget-assertions (M-kb-07, M-kb-08).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { enrichHits, RENAME_SCAN_TIMEOUT_MS } from "../verdict.js";
import { withEventLoopLag } from "./helpers/event-loop-lag.js";
import { absentHit, buildRenameRepo } from "./helpers/verdict-fixture.js";

describe("verdict: async bounded rename scan (bound-kb-search-freshness)", () => {
  const dirs: string[] = [];
  afterAll(() => {
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
  });

  it("P5: ~500 staged renames — default async runner finishes under the timeout, lag bounded, MOVED", async () => {
    const repo = mkdtempSync(join(tmpdir(), "verdict-p5-"));
    dirs.push(repo);
    buildRenameRepo(repo);
    const { result, maxDelayMs, elapsedMs } = await withEventLoopLag(() => enrichHits([absentHit("f7.ts")], { cwd: repo }));
    expect(result[0].verdict!.label).toBe("MOVED");
    expect(elapsedMs).toBeLessThan(RENAME_SCAN_TIMEOUT_MS);
    expect(maxDelayMs).toBeLessThanOrEqual(250);
  }, 30_000);
});
