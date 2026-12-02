/**
 * Shared constants + runner for the live `npm run test:coverage` scenarios
 * (`coverage-report.test.mjs` blocking copy, `coverage-report.budget.test.mjs` budget copy).
 *
 * See change: migrate-budget-assertions (B-scripts-09).
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const REPO_ROOT = resolve(import.meta.dirname, "..", "..", "..");

/** Scoped config for E2: one unloaded source file, one green no-op test. */
export const UNLOADED_CONFIG = "scripts/__tests__/fixtures/coverage-unloaded/vitest.config.mjs";
export const UNLOADED_FILE_SUFFIX = "scripts/__tests__/fixtures/coverage-unloaded/src/unloaded.ts";
/**
 * Measured wall clock of the scoped `npm run test:coverage` invocation (spawn to
 * exit, including the npm and vitest start-up): 814 ms on CI (PR #955, run
 * 39111480624, job `ci-scenarios`; ~1.2 s on a developer machine, vitest itself
 * reports 74 ms). The full-repo invocation it replaced measured 736 s on the
 * nightly (run 38504381607) against its 600 s ceiling.
 */
export const SCOPED_RUN_MEASURED_MS = 814;
/** Ceiling for the scoped run: at least 1.5x the measurement above (asserted below). */
export const SCOPED_RUN_TIMEOUT_MS = 120_000;
/** X1 keeps its full ceiling: its failing fixture run is unrelated to #862. */
export const RUN_TIMEOUT_MS = 600_000;

export function runCoverage(args) {
  const reportsDir = mkdtempSync(join(tmpdir(), "pi-cov-"));
  const res = spawnSync(
    "npm",
    ["run", "test:coverage", "--", `--coverage.reportsDirectory=${reportsDir}`, ...args],
    // The wrapper sets its own HOME; do not leak a parent vitest's worker env into the child.
    { cwd: REPO_ROOT, encoding: "utf8", env: { ...process.env, CI: "" }, maxBuffer: 64 * 1024 * 1024 },
  );
  const summaryPath = join(reportsDir, "coverage-summary.json");
  return { res, summaryPath };
}
