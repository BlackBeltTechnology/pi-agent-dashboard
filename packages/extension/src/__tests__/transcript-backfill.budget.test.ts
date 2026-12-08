/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Transcript backfill #P1 (task 11.5): a large (44 MB) transcript yields its first chunk in bounded time — the
 * first chunk costs a bounded read, not a whole-file one. The chunk shape (`complete === false`, entries
 * present) stays covered by the blocking cases in `transcript-backfill.test.ts`.
 *
 * Split from `transcript-backfill.test.ts`. See change: migrate-budget-assertions (B-ext-17).
 */
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { readTranscriptChunk } from "../transcript-backfill.js";
import { file, setupBackfillDir } from "./helpers/transcript-backfill-fixtures.js";

setupBackfillDir();

describe("registration is not blocked by the transfer (#P1, task 11.5)", () => {
  it("a large transcript yields its first chunk in bounded time", () => {
    // 44 MB is the observed maximum in D12's measurements. The guarantee is
    // that the FIRST chunk costs a bounded read, not a whole-file one — so the
    // session is usable before the transfer completes.
    const big = JSON.stringify({ i: 0, blob: "y".repeat(1000) });
    fs.writeFileSync(file, `${`${big}\n`.repeat(45_000)}`);
    expect(fs.statSync(file).size).toBeGreaterThan(40 * 1024 * 1024);

    const started = process.hrtime.bigint();
    const chunk = readTranscriptChunk(file, undefined, { maxBytes: 64 * 1024 });
    const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;

    expect(chunk.complete).toBe(false);
    expect(chunk.entries.length).toBeGreaterThan(0);
    // Generous bound: this asserts "did not read 44 MB", not a latency SLO.
    expect(elapsedMs).toBeLessThan(250);
  });
});
