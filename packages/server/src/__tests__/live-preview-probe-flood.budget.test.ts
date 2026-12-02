/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * T.P3 — the `/api/health` p95 during and after a 10k-label probe flood stays under max(idle p95 x 20, 1000 ms).
 * Timed half of `live-preview-probe-flood.test.ts`, which keeps every non-timing flood outcome.
 * See change: migrate-budget-assertions.
 */
import { afterEach, describe, expect, it } from "vitest";
import { p95, runProbeFlood } from "./helpers/preview-probe-flood-harness.js";

let stop: (() => Promise<void>) | undefined;
afterEach(async () => {
  await stop?.();
  stop = undefined;
});

describe("T.P3 / #P3 — probe flood on unknown labels (latency)", () => {
  it("dashboard /api/health stays responsive during and after a 10k-label flood", async () => {
    const r = await runProbeFlood((s) => {
      stop = s;
    });
    expect(r.during.length).toBeGreaterThan(0);
    const bound = Math.max(r.idleP95 * 20, 1_000);
    expect(p95(r.during)).toBeLessThan(bound);
    expect(p95(r.after)).toBeLessThan(bound);
    console.info(r.summary);
  }, 180_000);
});
