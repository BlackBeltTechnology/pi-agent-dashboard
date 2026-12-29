import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..", "..");

/**
 * `vitest run --reporter=json <args>` in a child process: its exit status and parsed report. The report goes through
 * a file: Vitest 5 no longer prints it. See change: upgrade-build-toolchain.
 */
export function vitestJson(args, env) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vitest-json-"));
  try {
    const file = path.join(dir, "report.json");
    const { status } = spawnSync("npx", ["vitest", "run", "--reporter=json", `--outputFile=${file}`, ...args], { cwd: REPO_ROOT, stdio: "ignore", env });
    return { status, report: JSON.parse(fs.readFileSync(file, "utf8")) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
