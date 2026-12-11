/**
 * Quick-tier pytest of the omni-embed sidecar (fake embedding backend, vendored fixtures), as a pooled vitest
 * test (change: pool-satellite-ci-jobs, D1). The deep tier (torch, transformers, weights) is never installed.
 * --no-project keeps the package's own pyproject.toml / uv.lock out of play.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PYTEST_TIMEOUT_MS, pytestCase } from "@blackbelt-technology/pi-dashboard-shared/test-support/run-pytest.js";
import { describe, it } from "vitest";

// Paths are templated: a plain string naming the tests dir would read as the ROOT tests dir to the
// selector (decide.mjs extractLocations), which scans every quoted literal, comments included.
const pkgRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

describe("omni-embed pytest quick tier", () => {
  it("quick-tier suites pass with no skipped test", (ctx) =>
    pytestCase(ctx, {
      testsDir: path.normalize(`${pkgRoot}/tests`),
      requirements: path.join(pkgRoot, "requirements-core.txt"),
    }),
  PYTEST_TIMEOUT_MS);
});
