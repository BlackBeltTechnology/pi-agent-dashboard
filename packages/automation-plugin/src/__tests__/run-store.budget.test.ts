/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Run-store listing latency: 400 records under 1 s and no event-loop block >= 50 ms (fix-automation-run-store-eventloop-block
 * test-plan #P1). The blocking `run-store.test.ts` keeps the functional outcome (every child run is read back).
 * See change: migrate-budget-assertions (B-automation-03, M-automation-01).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { drainRunStore, listRuns, readChildRuns } from "../server/run-store.js";
import { seedFamilies } from "./helpers/run-store-fixtures.js";

let base: string;
beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), "auto-runs-"));
});
afterEach(async () => {
  await drainRunStore();
  fs.rmSync(base, { recursive: true, force: true });
});

describe("run-store budget", () => {
  it("P1: listing 400 records stays under 1 s and never blocks the event loop >= 50 ms", async () => {
    seedFamilies(base, 200);
    const h = monitorEventLoopDelay({ resolution: 5 });
    h.enable();
    const t0 = performance.now();
    let kids = 0;
    for (const rec of await listRuns(base)) kids += (await readChildRuns(base, rec)).length;
    const elapsed = performance.now() - t0;
    h.disable();
    expect(kids).toBe(200);
    expect(elapsed).toBeLessThan(1000);
    expect(h.max / 1e6).toBeLessThan(50);
  });
});
