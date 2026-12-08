/**
 * Functional outcome of `GET /api/session-diff`'s core (`buildSessionDiff` + git
 * enrichment) over a REAL temp git repo with 200 changed files, which is the
 * server's `MAX_FILES` cap and so the worst case a refresh can return.
 *
 * The composer dock refetches this endpoint at turn end, on dirty-count change
 * and on expand (coalesced, ≤ 1 per 2 s), so p95 of one refresh bounds the
 * dock's cost. Real git (no mocks); `session-diff.test.ts` mocks `node:fs`/git at
 * module scope, so this lives in its own file. The p95 < 300 ms bound over 20 runs is
 * timed by `session-diff.budget.test.ts`.
 *
 * See change: add-composer-dock (task 4.3, test-plan #P1), migrate-budget-assertions (B-srv-131).
 */
import { rmSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildSessionDiff, MAX_FILES } from "../session/session-diff.js";
import { FILE_COUNT, makeChangedRepo, relPath, writeEvent } from "./helpers/session-diff-repo-kit.js";

const RUNS = 20;

let repo = "";

beforeAll(() => {
  repo = makeChangedRepo();
});

afterAll(() => {
  if (repo) rmSync(repo, { recursive: true, force: true });
});

describe("session-diff over a 200-file repo (#P1)", () => {
  it("every one of 20 sequential runs returns all 200 changed files", async () => {
    const events = Array.from({ length: FILE_COUNT }, (_, i) => writeEvent(relPath(i), 1_000 + i));

    const warm = await buildSessionDiff(events, repo);
    expect(warm.files).toHaveLength(FILE_COUNT);
    expect(warm.files.length).toBeLessThanOrEqual(MAX_FILES);
    expect(warm.totalAdditions).toBeGreaterThan(0);

    for (let run = 0; run < RUNS; run++) {
      const result = await buildSessionDiff(events, repo);
      expect(result.files).toHaveLength(FILE_COUNT);
    }
  }, 60_000);
});
