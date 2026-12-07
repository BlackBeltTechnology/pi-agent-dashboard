/**
 * Regression pin for the script unit tests moved out of `.pi/skills/ship-it/scripts/__tests__`
 * and `scripts/__tests__` (SEAM-C, S8): they all still run and pass from the package, and
 * there are at least as many as before the move.
 *
 * PRE_MOVE_COUNT is a literal captured before `git mv`: 110 tests in `.pi/skills/ship-it`
 * (fix-ledger 8, openspec-deps-gate 13, review-cli 6, review-gate 53, review-prompt 15,
 * review-state 10, stale-change-dirs 5) + 16 (manifest) + 9 (no-weakening) from `scripts/__tests__`.
 * See change: add-portable-openspec-pipeline (test-plan #S8).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PKG_DIR, REPO_ROOT } from "./helpers/dist.ts";

const PRE_MOVE_COUNT = 135;
const MOVED = [
  "manifest",
  "no-weakening",
  "fix-ledger",
  "review-state",
  "review-gate",
  "review-prompt",
  "stale-change-dirs",
  "openspec-deps-gate",
  "review-cli",
].map((n) => `packages/openspec-pipeline/src/__tests__/${n}.test.ts`);

describe("S8 moved script tests keep passing", () => {
  it("every moved test file is present in the package", () => {
    for (const f of MOVED) expect(fs.existsSync(path.join(REPO_ROOT, f)), f).toBe(true);
    expect(fs.existsSync(path.join(PKG_DIR, "src/__tests__/manifest.test.ts"))).toBe(true);
  });

  it("a vitest run over them is all green with count ≥ the pre-move count", () => {
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "moved-tests-")), "report.json");
    const r = spawnSync(
      process.execPath,
      [path.join(REPO_ROOT, "node_modules/vitest/vitest.mjs"), "run", "--reporter=json", `--outputFile=${out}`, ...MOVED],
      { cwd: REPO_ROOT, encoding: "utf8", timeout: 120_000 },
    );
    const report = JSON.parse(fs.readFileSync(out, "utf8")) as { numPassedTests: number; numFailedTests: number; numTotalTests: number };
    expect(report.numFailedTests, r.stderr).toBe(0);
    expect(report.numPassedTests).toBe(report.numTotalTests);
    expect(report.numPassedTests).toBeGreaterThanOrEqual(PRE_MOVE_COUNT);
  });
});
