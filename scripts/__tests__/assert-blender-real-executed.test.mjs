/**
 * `assert-blender-real-executed.mjs` (change: rehearse-runtime-asset-matrix,
 * D3b; test-plan #E43–#E45). Runs the script as a child process on tmp reports.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "assert-blender-real-executed.mjs");

let dir;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "blender-assert-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const results = (statuses) => statuses.map((status) => ({ status }));

function run(testResults) {
  const report = path.join(dir, "vitest.json");
  fs.writeFileSync(report, JSON.stringify({ testResults }));
  const r = spawnSync(process.execPath, [SCRIPT, report], { encoding: "utf8" });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

const binary = (statuses = ["passed"]) => ({ name: "/w/packages/blender/test/real-binary.test.ts", assertionResults: results(statuses) });
const lifecycle = (statuses = ["passed"]) => ({ name: "C:\\w\\packages\\blender\\test\\real-lifecycle.test.ts", assertionResults: results(statuses) });

describe("assert-blender-real-executed", () => {
  it("#E43: both suites all passed (posix + backslash paths) → exit 0", () => {
    const r = run([binary(), lifecycle(["passed", "passed"])]);
    expect(r.code).toBe(0);
    expect(r.stdout.trim()).toBe("real-runtime suites executed");
  });

  it("#E44: real-lifecycle with 0 passed, or any non-passed → exit 1 naming counts", () => {
    const zero = run([binary(), lifecycle([])]);
    expect(zero.code).toBe(1);
    expect(zero.stderr).toContain("real-lifecycle.test.ts: passed=0 notPassed=0");

    const skipped = run([binary(), lifecycle(["passed", "passed", "passed", "skipped"])]);
    expect(skipped.code).toBe(1);
    expect(skipped.stderr).toContain("real-lifecycle.test.ts: passed=3 notPassed=1");

    const allSkipped = run([binary(), lifecycle(["skipped", "skipped"])]);
    expect(allSkipped.stderr).toContain("real-lifecycle.test.ts: passed=0 notPassed=2");
  });

  it("#E45: missing real-binary entry → exit 1", () => {
    const r = run([lifecycle()]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("real-binary.test.ts: passed=0 notPassed=0");
  });
});
