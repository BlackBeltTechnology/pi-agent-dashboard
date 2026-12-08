/**
 * Client isolate gate, P2 wall-clock budget (test-plan P2, L-21).
 *
 * Budget lane: named `*.budget.test.*`, so `BUDGET_TEST_EXCLUDE` keeps it out of every blocking run;
 * the nightly `budget` job sets RUN_BUDGET_TESTS=1. No `RUN_CI_SCENARIOS` gate and no `skipIf`:
 * `adopted` (the client config says `isolate:false`) selects which case registers, and every
 * registered case executes. Today `adopted` is false, so only the vacuous case registers.
 *
 * The child run goes through `helpers/client-run.mjs`, whose env drops the lane variable so the
 * child collects no budget file and its wall time stays comparable to `ISOLATED_BASELINE_MS`.
 *
 * Split from `client-isolate-gate.test.mjs`, which keeps `three consecutive runs are green`.
 *
 * See change: migrate-budget-assertions (B-scripts-04; D8, D10).
 */
import { describe, expect, it } from "vitest";
import { adopted, ISOLATED_BASELINE_MS, runClient } from "./helpers/client-run.mjs";

describe("client isolate gate budget", () => {
  if (adopted) {
    it("P2: three consecutive runs are green and the median wall time is not above the isolated baseline", () => {
      const walls = [];
      for (let i = 0; i < 3; i++) {
        const r = runClient([]);
        expect(r.status, `run ${i + 1}`).toBe(0);
        walls.push(r.wallMs);
      }
      const median = walls.sort((a, b) => a - b)[1];
      expect(median, `median wall ${median} ms vs isolated baseline ${ISOLATED_BASELINE_MS} ms`).toBeLessThanOrEqual(ISOLATED_BASELINE_MS);
    }, 3_600_000);
  } else {
    it("isolate not adopted, P2 vacuous", () => {
      expect(adopted).toBe(false);
    });
  }
});
