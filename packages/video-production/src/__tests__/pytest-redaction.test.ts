/**
 * Footage-redaction pytest (stdlib + ffmpeg), as a pooled vitest test (change: pool-satellite-ci-jobs, D1).
 * The suite reads .pi/skills/footage-redaction/scripts/redact.py, which package fallback already selects on.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pytestQuickTier } from "@blackbelt-technology/pi-dashboard-shared/test-support/run-pytest.js";
import { describe } from "vitest";

// Paths are templated: a plain string naming the tests dir would read as the ROOT tests dir to the
// selector (decide.mjs extractLocations), which scans every quoted literal, comments included.
const pkgRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

describe("video-production footage-redaction pytest", () => {
  pytestQuickTier("redaction suite passes with no skipped test", {
    testsDir: path.normalize(`${pkgRoot}/tests/redaction`),
    ffmpeg: true,
  });
});
