/**
 * document-converter engine pytest (python-docx + the cli import chain; no docling/torch), as a pooled vitest
 * test (change: pool-satellite-ci-jobs, D1). Dependencies are inline: no requirements file.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PYTEST_TIMEOUT_MS, pytestCase } from "@blackbelt-technology/pi-dashboard-shared/test-support/run-pytest.js";
import { describe, it } from "vitest";

// Paths are templated: a plain string naming the tests dir would read as the ROOT tests dir to the
// selector (decide.mjs extractLocations), which scans every quoted literal, comments included.
const pkgRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

describe("document-converter engine pytest", () => {
  it("engine suite passes with no skipped test", (ctx) =>
    pytestCase(ctx, {
      testsDir: path.normalize(`${pkgRoot}/engine/tests`),
      with: ["python-docx", "pypandoc", "Pillow", "PyYAML"],
    }),
  PYTEST_TIMEOUT_MS);
});
