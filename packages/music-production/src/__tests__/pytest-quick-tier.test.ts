/**
 * Quick-tier pytest of the music-production skills, as a pooled vitest test (change: pool-satellite-ci-jobs, D1).
 * Deep tier (essentia, beat_this, demucs, torch) is never installed: tests/test_analysis_deep.py is deselected
 * explicitly, and any other skip fails the wrapper. tests/test_edit.py needs ffmpeg.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PYTEST_TIMEOUT_MS, pytestCase } from "@blackbelt-technology/pi-dashboard-shared/test-support/run-pytest.js";
import { describe, it } from "vitest";

const pkgRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
// Paths are templated: a plain string naming the tests dir would read as the ROOT tests dir to the
// selector (decide.mjs extractLocations), which scans every quoted literal, comments included.
const testsDir = path.normalize(`${pkgRoot}/tests`);

describe("music-production pytest quick tier", () => {
  it("quick-tier suites pass with no skipped test", (ctx) =>
    pytestCase(ctx, {
      testsDir,
      requirements: path.join(pkgRoot, "requirements-core.txt"),
      ignore: [path.join(testsDir, "test_analysis_deep.py")],
      ffmpeg: true,
    }),
  PYTEST_TIMEOUT_MS);
});
