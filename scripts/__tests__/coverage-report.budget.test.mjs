/**
 * Budget lane: the scoped `npm run test:coverage` run finishes inside its declared ceiling
 * (test-plan E2 / P3). Named `*.budget.test.*`, so `BUDGET_TEST_EXCLUDE` keeps it out of every
 * blocking run; the nightly `budget` job sets RUN_BUDGET_TESTS=1. No `RUN_CI_SCENARIOS` gate: the
 * budget copy runs the live case on its own.
 *
 * Split from `coverage-report.test.mjs` (B-scripts-09), whose blocking copy keeps the status,
 * summary and 0%-file assertions under its existing gate, and the static ceiling-vs-measurement check.
 * Shared constants and runner: `helpers/coverage-report-run.mjs`.
 *
 * See change: migrate-budget-assertions.
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runCoverage, SCOPED_RUN_TIMEOUT_MS, UNLOADED_CONFIG, UNLOADED_FILE_SUFFIX } from "./helpers/coverage-report-run.mjs";

describe("test:coverage (live) budget", () => {
  it(
    "E2 reports a source file no test loads at 0% and counts its lines (scoped run)",
    () => {
      const started = Date.now();
      const { res, summaryPath } = runCoverage(["--config", UNLOADED_CONFIG]);
      const elapsedMs = Date.now() - started;
      expect(res.status, `${res.stdout}\n${res.stderr}`).toBe(0);
      expect(existsSync(summaryPath)).toBe(true);
      const summary = JSON.parse(readFileSync(summaryPath, "utf8"));
      const key = Object.keys(summary).find((k) => k.endsWith(UNLOADED_FILE_SUFFIX));
      expect(key, "the unloaded fixture file is present in the coverage summary").toBeDefined();
      expect(summary[key].lines.pct).toBe(0);
      expect(summary[key].lines.total).toBeGreaterThan(0);
      expect(summary.total.lines.total).toBeGreaterThanOrEqual(summary[key].lines.total);
      // P3 — the scoped run finishes well inside its declared ceiling.
      expect(elapsedMs, `scoped coverage run took ${elapsedMs} ms`).toBeLessThan(SCOPED_RUN_TIMEOUT_MS);
    },
    SCOPED_RUN_TIMEOUT_MS,
  );
});
