/** Shared helpers for tests that run the built CLI as a subprocess. */
import { type SpawnSyncReturns, spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
// @ts-expect-error — plain .mjs helper without a declaration file
import { ensureBuilt } from "../../../scripts/vitest-global-setup.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PKG_DIR = path.resolve(HERE, "../../..");
export const REPO_ROOT = path.resolve(PKG_DIR, "../..");
export const DIST_CLI = path.join(PKG_DIR, "dist", "cli.js");

/** Build `dist/` when stale (a no-op after the vitest globalSetup already did). */
export function ensureDist(): void {
  ensureBuilt(PKG_DIR);
}

/** Run `node dist/cli.js <args>` and return the raw spawn result (utf8). */
export function runCli(
  args: string[],
  opts: { cwd?: string; env?: NodeJS.ProcessEnv; input?: string; timeout?: number } = {},
): SpawnSyncReturns<string> {
  return spawnSync(process.execPath, [DIST_CLI, ...args], {
    cwd: opts.cwd ?? REPO_ROOT,
    env: opts.env ?? process.env,
    input: opts.input,
    timeout: opts.timeout,
    encoding: "utf8",
  });
}

export interface CliResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

/**
 * Async variant of {@link runCli}: the event loop stays free, so an in-process stub HTTP
 * server can answer the CLI it is being tested against (spawnSync would deadlock it).
 */
export function runCliAsync(
  args: string[],
  opts: { cwd?: string; env?: NodeJS.ProcessEnv; timeout?: number } = {},
): Promise<CliResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [DIST_CLI, ...args], {
      cwd: opts.cwd ?? REPO_ROOT,
      env: opts.env ?? process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (d: string) => (stdout += d));
    child.stderr.setEncoding("utf8").on("data", (d: string) => (stderr += d));
    const timer = opts.timeout ? setTimeout(() => child.kill("SIGKILL"), opts.timeout) : undefined;
    child.on("error", reject);
    child.on("close", (status) => {
      if (timer) clearTimeout(timer);
      resolve({ status, stdout, stderr });
    });
  });
}
