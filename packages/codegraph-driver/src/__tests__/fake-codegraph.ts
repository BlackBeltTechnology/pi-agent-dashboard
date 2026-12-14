/**
 * Test helper: writes a fake `codegraph` executable (a node script) whose behaviour is driven by a
 * sidecar JSON config, so every test owns an independent fake. POSIX only (shebang script).
 */
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export interface FakeConfig {
  /** Printed by `version` (default 1.6.7). Use "not-a-version" to make an impostor. */
  version?: string;
  /** Exit code of `version` (default 0). */
  versionExit?: number;
  /** Contents printed by `status ... --json`. */
  status?: unknown;
  /** Exit code + stderr for writer commands (init/sync/index/unlock). */
  writerExit?: number;
  writerStderr?: string;
  /** Milliseconds each writer command sleeps while printing a progress line every `progressEveryMs`. */
  /** Writers fail with a lock error until `unlock` has been invoked once. */
  failUntilUnlocked?: boolean;
  /** Writers (not `unlock`) fail with a lock error while any lock file exists in `<cwd>/.codegraph/`. */
  failWhileLockFile?: boolean;
  writerSleepMs?: number;
  progressEveryMs?: number;
  /** Milliseconds `explore` sleeps before answering. */
  exploreSleepMs?: number;
  exploreExit?: number;
  /** A JSONL log of invocations (argv + env snapshot) is appended here. */
  logFile?: string;
}

const SCRIPT = `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, "fake.config.json"), "utf8"));
const args = process.argv.slice(2);
if (cfg.logFile) {
  fs.appendFileSync(cfg.logFile, JSON.stringify({ args, t: Date.now(), env: { NO_DAEMON: process.env.CODEGRAPH_NO_DAEMON, TELEMETRY: process.env.CODEGRAPH_TELEMETRY }, cwd: process.cwd() }) + "\\n");
}
const cmd = args[0];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  if (cmd === "version") {
    console.log(cfg.version ?? "1.6.7");
    process.exit(cfg.versionExit ?? 0);
  }
  if (cmd === "status") {
    console.log(JSON.stringify(cfg.status ?? { initialized: false }));
    return;
  }
  if (cmd === "explore") {
    if (cfg.exploreSleepMs) await sleep(cfg.exploreSleepMs);
    console.log("EXPLORE:" + JSON.stringify(args));
    process.exit(cfg.exploreExit ?? 0);
  }
  if (["init", "sync", "index", "unlock"].includes(cmd)) {
    const flag = path.join(__dirname, "unlocked");
    const lockFiles = ["codegraph.lock", "writer.pid", "rebuild.pid"].map((f) => path.join(process.cwd(), ".codegraph", f));
    if (cmd !== "unlock" && cfg.failWhileLockFile && lockFiles.some((f) => fs.existsSync(f))) {
      console.error("CodeGraph database is locked by another process (PID 99999999).");
      process.exit(1);
    }
    if (cmd === "unlock") fs.writeFileSync(flag, "1");
    else if (cfg.failUntilUnlocked && !fs.existsSync(flag)) {
      console.error("CodeGraph database is locked by another process (PID 99999999).");
      process.exit(1);
    }
    const total = cfg.writerSleepMs ?? 0;
    const every = cfg.progressEveryMs ?? 0;
    let elapsed = 0;
    while (elapsed < total) {
      const step = every || total;
      await sleep(step);
      elapsed += step;
      if (every) console.log("progress " + elapsed);
    }
    if (cfg.writerStderr) console.error(cfg.writerStderr);
    process.exit(cfg.writerExit ?? 0);
  }
  console.error("unknown command " + cmd);
  process.exit(2);
})();
`;

/** Create `<dir>/<name>` as a fake codegraph. Returns its absolute path. */
export function makeFake(dir: string, config: FakeConfig = {}, name = "codegraph"): string {
  mkdirSync(dir, { recursive: true });
  const bin = path.join(dir, name);
  writeFileSync(bin, SCRIPT);
  chmodSync(bin, 0o755);
  writeFileSync(path.join(dir, "fake.config.json"), JSON.stringify(config));
  return bin;
}

export function tmp(prefix = "cg-driver-"): string {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

/** A status JSON shaped like the real CLI's (spike 6.1). */
export function statusJson(over: { state?: string; rebuildInProgress?: boolean; initialized?: boolean } = {}) {
  return {
    initialized: over.initialized ?? true,
    version: "1.6.7",
    fileCount: 3,
    nodeCount: 30,
    edgeCount: 40,
    lastIndexed: "2026-12-06T16:13:37.112Z",
    dbSizeBytes: 1000,
    rebuildInProgress: over.rebuildInProgress ?? false,
    pendingChanges: { added: 1, modified: 2, removed: 0 },
    languages: ["typescript"],
    worktreeMismatch: null,
    index: { state: over.state ?? "complete" },
  };
}
