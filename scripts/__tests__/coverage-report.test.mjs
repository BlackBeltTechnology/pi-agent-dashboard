/**
 * Live `npm run test:coverage` scenarios (test-plan E2, X1).
 *
 * E2 proves the property the audit cared about — a source file in scope that no
 * test loads is reported at 0% with its lines counted — on a SCOPED run: the
 * `coverage-unloaded` fixture owns one source file nothing imports, and pins
 * `coverage.include` to it. The previous E2 re-instrumented the whole repository
 * suite (measured 736 s on the nightly against a 600 s ceiling, #862) to assert
 * something a single-file scope asserts equally well. The full-repo guarantee
 * stays where it belongs: the pinned `include` in coverage-config.test.mjs.
 *
 * `ci`-level, behind RUN_CI_SCENARIOS=1 and run by `npm run test:ci-scenarios`.
 * The E2 wall-clock ceiling (P3) lives in `coverage-report.budget.test.mjs` (nightly lane).
 *
 * See changes: test-trust-audit (design D1), triage-browser-e2e-offbox-poison (design D5).
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  REPO_ROOT,
  RUN_TIMEOUT_MS,
  runCoverage,
  SCOPED_RUN_MEASURED_MS,
  SCOPED_RUN_TIMEOUT_MS,
  UNLOADED_CONFIG,
  UNLOADED_FILE_SUFFIX,
} from "./helpers/coverage-report-run.mjs";

const CI_SCENARIOS = process.env.RUN_CI_SCENARIOS === "1";

describe.skipIf(!CI_SCENARIOS)("test:coverage (live)", () => {
  it(
    "E2 reports a source file no test loads at 0% and counts its lines (scoped run)",
    () => {
      const { res, summaryPath } = runCoverage(["--config", UNLOADED_CONFIG]);
      expect(res.status, `${res.stdout}\n${res.stderr}`).toBe(0);
      expect(existsSync(summaryPath)).toBe(true);
      const summary = JSON.parse(readFileSync(summaryPath, "utf8"));
      const key = Object.keys(summary).find((k) => k.endsWith(UNLOADED_FILE_SUFFIX));
      expect(key, "the unloaded fixture file is present in the coverage summary").toBeDefined();
      expect(summary[key].lines.pct).toBe(0);
      expect(summary[key].lines.total).toBeGreaterThan(0);
      expect(summary.total.lines.total).toBeGreaterThanOrEqual(summary[key].lines.total);
    },
    SCOPED_RUN_TIMEOUT_MS,
  );

  it(
    "X1 still writes the report when a test fails",
    () => {
      const { res, summaryPath } = runCoverage(["--config", "scripts/__tests__/fixtures/coverage-failing/vitest.config.mjs"]);
      expect(res.status).not.toBe(0);
      expect(existsSync(summaryPath)).toBe(true);
      expect(statSync(summaryPath).size).toBeGreaterThan(0);
    },
    RUN_TIMEOUT_MS,
  );
});

// P3/P4 — static: the declared ceiling derives from the recorded measurement, and
// the scoped invocation cannot grow with the repository.
describe("scoped coverage scenario budget (P3, P4)", () => {
  it("P3 the ceiling is at least 1.5x the recorded measurement", () => {
    expect(SCOPED_RUN_TIMEOUT_MS).toBeGreaterThanOrEqual(1.5 * SCOPED_RUN_MEASURED_MS);
  });

  it("P4 the spawned config's include resolves to the fixture only and loads no project", () => {
    const config = readFileSync(join(REPO_ROOT, UNLOADED_CONFIG), "utf8");
    expect(config).toMatch(/include:\s*\["src\/unloaded\.ts"\]/);
    expect(config).toMatch(/projects:\s*undefined/);
    expect(config).toMatch(/include:\s*\["passes\.fixture\.mjs"\]/);
    // The only repo config it reads is the root one (for the coverage provider/reporters).
    expect([...config.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1])).toEqual([
      "vitest/config",
      "../../../../vitest.config.ts",
    ]);
  });
});
