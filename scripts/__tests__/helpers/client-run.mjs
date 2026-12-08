/**
 * Shared runner for the client-isolate gate (blocking file + budget copy).
 *
 * The child `vitest` run must not inherit the nightly lane variable: with it set the child would
 * collect every `*.budget.test.*` file and its wall time would stop being comparable to
 * `ISOLATED_BASELINE_MS`. `childEnv` deletes it (never assigns it).
 *
 * See change: migrate-budget-assertions (D8, D10).
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export const REPO_ROOT = resolve(import.meta.dirname, "..", "..", "..");
export const config = readFileSync(resolve(REPO_ROOT, "packages/client/vitest.config.ts"), "utf8");
// Isolated baseline (design.md `## Measurements`): 48.4 s wall for the jsdom client project.
export const ISOLATED_BASELINE_MS = 48_400;
export const adopted = /^\s*isolate:\s*false\b/m.test(config.replace(/\/\/.*$/gm, ""));

/** Child env: the parent's env, `CI` emptied, the lane variable removed. Never mutates `parentEnv`. */
export function childEnv(parentEnv = process.env) {
  const env = { ...parentEnv, CI: "" };
  delete env.RUN_BUDGET_TESTS;
  return env;
}

export function runClient(extra) {
  const started = Date.now();
  const res = spawnSync(
    "npx",
    ["vitest", "run", "--project", "@blackbelt-technology/pi-dashboard-web", "--reporter=json", ...extra],
    { cwd: REPO_ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, env: childEnv() },
  );
  const json = JSON.parse(res.stdout.slice(res.stdout.indexOf("{")));
  return { status: res.status, passed: json.numPassedTests, failed: json.numFailedTests, wallMs: Date.now() - started };
}
