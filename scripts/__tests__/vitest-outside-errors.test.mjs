/**
 * The reporter that counts errors raised outside tests, run by the installed vitest
 * (change: prevent-flaky-tests, test-plan X12).
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { cleanEnv, script, tempDir } from "./helpers/test-runs.mjs";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const VITEST = path.join(ROOT, "node_modules", "vitest", "vitest.mjs");

/** Run one fixture test file; the parsed count file, or null when there is none. */
async function countFor(body) {
  const dir = tempDir();
  const output = path.join(dir, "out", "outside-errors.json");
  script(dir, "fixture.test.mjs", body);
  script(
    dir,
    "vitest.config.mjs",
    `export default { test: { include: ["fixture.test.mjs"], globals: true, reporters: [[${JSON.stringify(path.join(ROOT, "scripts", "vitest-outside-errors.mjs"))}, { outputFile: ${JSON.stringify(output)} }]] } };`,
  );
  const child = spawn(process.execPath, [VITEST, "run", "--root", dir], { cwd: dir, env: cleanEnv({ VITEST_MAIN: "" }), stdio: "ignore" });
  await once(child, "close");
  return fs.existsSync(output) ? JSON.parse(fs.readFileSync(output, "utf8")) : null;
}

it("X12: counts an unhandled rejection", async () => {
  expect(await countFor(`test("passes", async () => { Promise.reject(new Error("outside")); await new Promise((r) => setImmediate(r)); });`)).toEqual({ count: 1 });
});

it("X12: a clean run gives 0", async () => {
  expect(await countFor(`test("passes", () => {});`)).toEqual({ count: 0 });
});

it("X12: a killed vitest leaves no count", async () => {
  expect(await countFor(`test("kills vitest", async () => { process.kill(process.ppid, "SIGKILL"); await new Promise(() => {}); });`)).toBeNull();
});
