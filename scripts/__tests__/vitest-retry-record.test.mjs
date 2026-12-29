/**
 * A test that passes only on retry stays attributable in the JSON report: `status: passed` plus the failed
 * attempt's `failureMessages`. The triage recipe in docs/code-quality.md reads exactly that record
 * (change: upgrade-build-toolchain, test-plan E6).
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { cleanEnv, script, tempDir } from "./helpers/test-runs.mjs";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const VITEST = path.join(ROOT, "node_modules", "vitest", "vitest.mjs");
const hasJq = spawnSync("jq", ["--version"]).status === 0;

const FIXTURE = `
let attempts = 0;
test("fails once", () => { attempts += 1; if (attempts === 1) throw new Error("first attempt"); });
test("passes", () => {});
`;

/** Run the fixture with one retry in a vitest of its own. */
async function runFixture() {
  const dir = tempDir();
  const report = path.join(dir, "report.json");
  script(dir, "fixture.test.mjs", FIXTURE);
  script(dir, "vitest.config.mjs", `export default { test: { include: ["fixture.test.mjs"], globals: true, reporters: ["json"], outputFile: ${JSON.stringify(report)} } };`);
  const child = spawn(process.execPath, [VITEST, "run", "--root", dir, "--retry=1"], { cwd: dir, env: cleanEnv(), stdio: "ignore" });
  const [code] = await once(child, "close");
  return { code, report };
}

it("E6: a retried pass keeps the failed attempt's message", async () => {
  const { code, report } = await runFixture();
  const [retried, clean] = JSON.parse(fs.readFileSync(report, "utf8")).testResults[0].assertionResults;
  expect(code).toBe(0);
  expect(retried).toMatchObject({ fullName: "fails once", status: "passed" });
  expect(retried.failureMessages).toHaveLength(1);
  expect(retried.failureMessages[0]).toContain("first attempt");
  expect(clean).toMatchObject({ fullName: "passes", status: "passed", failureMessages: [] });
});

it.skipIf(!hasJq)("E6: the documented jq filter selects only the retried test", async () => {
  const { report } = await runFixture();
  const filter = /^jq -r '([^']+)' test-results\/vitest\*\.json$/m.exec(fs.readFileSync(path.join(ROOT, "docs", "code-quality.md"), "utf8"))?.[1];
  expect(filter).toBeTruthy();
  expect(execFileSync("jq", ["-r", filter, report], { encoding: "utf8" }).trim()).toBe("fails once");
});
