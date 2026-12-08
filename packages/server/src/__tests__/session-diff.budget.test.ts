/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs, collected by the nightly `budget` job; no env
 * gate of its own). Perf budget of `GET /api/session-diff`'s core (`buildSessionDiff` + git
 * enrichment) over a REAL temp git repo with 200 changed files, which is the
 * server's `MAX_FILES` cap and so the worst case a refresh can return.
 *
 * The composer dock refetches this endpoint at turn end, on dirty-count change
 * and on expand (coalesced, ≤ 1 per 2 s), so p95 of one refresh bounds the
 * dock's cost. Budget: p95 < 300 ms over 20 sequential runs. Real git (no
 * mocks); `session-diff.test.ts` mocks `node:fs`/git at module scope, so this
 * lives in its own file.
 *
 * Split from `session-diff.perf.test.ts`, which keeps the functional outcome (200 files returned) blocking.
 * See change: add-composer-dock (task 4.3, test-plan #P1), migrate-budget-assertions (B-srv-131).
 */
import { rmSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildSessionDiff, MAX_FILES } from "../session/session-diff.js";
import { FILE_COUNT, makeChangedRepo, relPath, writeEvent } from "./helpers/session-diff-repo-kit.js";

const RUNS = 20;
const BUDGET_MS = 300;

let repo = "";

beforeAll(() => {
  repo = makeChangedRepo();
});

afterAll(() => {
  if (repo) rmSync(repo, { recursive: true, force: true });
});

describe("session-diff perf over a 200-file repo (#P1)", () => {
  it("p95 of 20 sequential runs stays under 300 ms", async () => {
    const events = Array.from({ length: FILE_COUNT }, (_, i) => writeEvent(relPath(i), 1_000 + i));

    // Warm-up run (module + fs caches); not part of the measurement.
    const warm = await buildSessionDiff(events, repo);
    expect(warm.files).toHaveLength(FILE_COUNT);
    expect(warm.files.length).toBeLessThanOrEqual(MAX_FILES);
    expect(warm.totalAdditions).toBeGreaterThan(0);

    const samples: number[] = [];
    for (let run = 0; run < RUNS; run++) {
      const start = performance.now();
      const result = await buildSessionDiff(events, repo);
      samples.push(performance.now() - start);
      expect(result.files).toHaveLength(FILE_COUNT);
    }
    expect(samples).toHaveLength(RUNS);

    const sorted = [...samples].sort((a, b) => a - b);
    const p95 = sorted[Math.ceil(0.95 * sorted.length) - 1] as number;
    const median = sorted[Math.floor(sorted.length / 2)] as number;
    console.info(
      `[session-diff.perf] ${FILE_COUNT} files, ${RUNS} runs: median ${median.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms, max ${(sorted.at(-1) as number).toFixed(1)} ms`,
    );
    expect(p95).toBeLessThan(BUDGET_MS);
  }, 60_000);
});
