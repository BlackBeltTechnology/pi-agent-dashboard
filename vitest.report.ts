import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * Test reports on disk (change: prevent-flaky-tests). On in CI, and with `PI_TEST_REPORT`, which
 * `scripts/test-run.mjs` sets for `npm test`. `PI_TEST_REPORT_DIR` moves them (default `test-results`), so a
 * rerun or a stress round does not overwrite the first report. Retries depend on `CI` only, never on these.
 *
 * Setting `reporters` replaces the console reporter Vitest picks by itself. In CI that has always been
 * "default". Locally it must stay Vitest's own choice: "agent" in an agent session, where the default one would
 * flood the output. Vitest decides that with its copy of `std-env`, so ask the same copy.
 */
const here = dirname(fileURLToPath(import.meta.url));

function consoleReporter(): string {
  if (process.env.CI) return "default";
  const vitest = createRequire(import.meta.url).resolve("vitest/package.json");
  const { isAgent } = createRequire(pathToFileURL(vitest))("std-env") as { isAgent: boolean };
  return isAgent ? "agent" : "default";
}

/** `reporters` and `outputFile` for a config whose JSON report is `name`; empty when reports are off. */
export function reportOptions(name: string, { outsideErrors = false } = {}) {
  if (!process.env.CI && !process.env.PI_TEST_REPORT) return {};
  const dir = resolve(here, process.env.PI_TEST_REPORT_DIR || "test-results");
  const errors: [string, { outputFile: string }] = [
    resolve(here, "scripts/vitest-outside-errors.mjs"),
    { outputFile: resolve(dir, "outside-errors.json") },
  ];
  return {
    reporters: [consoleReporter(), "json", ...(outsideErrors ? [errors] : [])],
    outputFile: { json: resolve(dir, name) },
  };
}
