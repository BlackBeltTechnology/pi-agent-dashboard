#!/usr/bin/env node
/**
 * Run a command with a deadline the job can still report
 * (change: fix-ci-hang-and-e95).
 *
 *   node scripts/test-selection/with-deadline.mjs <minutes> <command> [args…]
 *
 * A job killed by its own `timeout-minutes` can lose its log. This ends the
 * step first: it prints the running processes, kills the process tree and
 * exits 124. Output is piped, not inherited, so a leftover grandchild cannot
 * hold the step open after the command has ended.
 */
import { spawn, spawnSync } from "node:child_process";
import os from "node:os";

const WIN = process.platform === "win32";
const DRAIN_MS = 2000;
const [limit, command, ...args] = process.argv.slice(2);
const minutes = Number(limit);
if (!(minutes > 0) || !command) {
  console.error("usage: with-deadline.mjs <minutes> <command> [args…]");
  process.exit(2);
}

// POSIX: own process group, so the whole tree can be signalled.
const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], detached: !WIN });
child.stdout.pipe(process.stdout);
child.stderr.pipe(process.stderr);

function listProcesses() {
  const [cmd, a] = WIN
    ? ["powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process | Sort-Object CreationDate | ForEach-Object { \"$($_.ProcessId) $($_.ParentProcessId) $([math]::Round($_.WorkingSetSize/1MB))MB $($_.CommandLine)\" }"]]
    : ["ps", ["-eo", "pid,ppid,rss,args"]];
  const r = spawnSync(cmd, a, { encoding: "utf8", timeout: 60_000, maxBuffer: 16 * 1024 * 1024 });
  return r.stdout || `(process list failed: ${r.error?.message ?? r.stderr})`;
}

function killTree() {
  if (WIN) {
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { timeout: 60_000 });
    return;
  }
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    // Already gone.
  }
}

// Shows whether a run comes close to exhausting the machine. See change: measure-windows-ci-memory.
const startedAt = Date.now();
let lowest = { free: Number.POSITIVE_INFINITY, at: 0 };
function sampleMemory() {
  const free = os.freemem();
  if (free < lowest.free) lowest = { free, at: Date.now() - startedAt };
}
sampleMemory();
setInterval(sampleMemory, 1000).unref();
const mb = (bytes) => Math.round(bytes / 1048576);

let timedOut = false;
const timer = setTimeout(() => {
  timedOut = true;
  console.log(`\n[with-deadline] still running after ${minutes} min: ${command}\nProcesses at the deadline (pid, parent, memory, command):`);
  console.log(listProcesses());
  killTree();
  finish(124);
}, minutes * 60_000);

let finishing = false;
function finish(code) {
  if (finishing) return;
  finishing = true;
  clearTimeout(timer);
  // Pipes are asynchronous on Windows and macOS: exit only once stdout and stderr are flushed.
  const memory = `[with-deadline] lowest free memory: ${mb(lowest.free)} of ${mb(os.totalmem())} MB, ${Math.round(lowest.at / 1000)} s after the start\n`;
  let exiting = false;
  const exit = () => {
    if (exiting) return;
    exiting = true;
    process.stdout.write(memory, () => process.stderr.write("", () => process.exit(code)));
  };
  child.once("close", exit);
  setTimeout(exit, DRAIN_MS);
}

child.on("error", (err) => {
  console.error(`[with-deadline] cannot start ${command}: ${err.message}`);
  finish(1);
});
child.on("exit", (code) => {
  if (!timedOut) finish(code ?? 1);
});
