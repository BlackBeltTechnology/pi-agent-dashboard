/**
 * Run a command so that its whole process tree ends with the caller
 * (change: prevent-flaky-tests, design decision 1).
 *
 * The command gets its own process group. `stop()` ends that group and every
 * process still descended from it, detached ones included. If the caller dies
 * without calling `stop()` (SIGKILL), a watchdog in a group of its own sees its
 * pipe close and kills the tree at once.
 */
import { spawn, spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const POLL_MS = 100;
const KILL_WAIT_MS = 5000;
const WIN = process.platform === "win32";

/** All pids descended from `rootPid`; `rows` hold `pid` and `ppid`. */
export function descendantsOf(rows, rootPid) {
  const children = Map.groupBy(rows, (r) => r.ppid);
  const found = new Set();
  const queue = [rootPid];
  while (queue.length) {
    for (const { pid } of children.get(queue.pop()) ?? []) {
      if (pid === rootPid || found.has(pid)) continue;
      found.add(pid);
      queue.push(pid);
    }
  }
  return [...found];
}

/** Live processes; an empty list when `ps` is unavailable. Zombies have ended already. */
function processList() {
  const r = spawnSync("ps", ["-Ao", "pid=,ppid=,pgid=,stat="], { encoding: "utf8", timeout: 5000, maxBuffer: 16 * 1024 * 1024 });
  return [...(r.stdout ?? "").matchAll(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)/gm)]
    .filter((m) => !m[4].startsWith("Z"))
    .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), pgid: Number(m[3]) }));
}

export function groupAlive(pgid) {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

function signal(pid, name) {
  try {
    process.kill(pid, name);
  } catch {
    // Already gone.
  }
}

/**
 * Tracks the tree of `root`, a process group leader. A process stays known after
 * its parent has ended; pid plus group guards against a reused pid.
 */
function trackTree(root) {
  const known = new Map();
  return function live(rows) {
    const groupOf = new Map(rows.map((r) => [r.pid, r.pgid]));
    for (const { pid, pgid } of rows) if (pid === root || pgid === root) known.set(pid, pgid);
    for (const from of [root, ...known.keys()]) {
      if (from !== root && groupOf.get(from) !== known.get(from)) continue;
      for (const pid of descendantsOf(rows, from)) known.set(pid, groupOf.get(pid));
    }
    return [...known].filter(([pid, pgid]) => groupOf.get(pid) === pgid).map(([pid]) => pid);
  };
}

/** Send `name` to the tree, wait up to `graceMs`, then SIGKILL what is left. */
async function endTree(root, name, graceMs) {
  const live = trackTree(root);
  const signalled = new Set();
  const deadline = Date.now() + graceMs;
  for (;;) {
    const rows = processList();
    // Without `ps` only the group is known: signal it as a whole.
    const pids = rows.length > 0 ? live(rows) : [-root].filter(() => groupAlive(root));
    const kill = Date.now() >= deadline;
    if (pids.length === 0 || Date.now() >= deadline + KILL_WAIT_MS) break;
    for (const pid of pids) {
      if (!kill && signalled.has(pid)) continue;
      signalled.add(pid);
      signal(pid, kill ? "SIGKILL" : name);
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

/** 128 + signal number, as a shell reports it. */
export const signalExitCode = (name) => 128 + (os.constants.signals[name] ?? 1);

/**
 * @returns {{ pid: number | undefined, done: Promise<number>, stop(name: string, graceMs: number): Promise<void> }}
 *   `done` gives the exit code, 128 + n after a signal, 127 when the command cannot start.
 */
export function startCommand(command, args, { env = process.env, stdio = ["ignore", "inherit", "inherit"] } = {}) {
  const watchdog = WIN
    ? null
    : spawn(process.execPath, [fileURLToPath(import.meta.url), "--watchdog"], { stdio: ["pipe", "ignore", "ignore"], detached: true });
  watchdog?.on("error", () => {});
  watchdog?.stdin.on("error", () => {});
  watchdog?.unref();
  const child = spawn(command, args, { env, stdio, detached: !WIN });
  if (child.pid) watchdog?.stdin.write(`${child.pid}\n`);
  const release = () => watchdog?.stdin.end("done\n");
  let stopping = null;
  const done = new Promise((resolve) => {
    child.on("error", (error) => {
      console.error(`cannot start ${command}: ${error.message}`);
      release();
      resolve(127);
    });
    child.on("exit", (code, name) => {
      if (!stopping) release();
      resolve(code ?? signalExitCode(name));
    });
  });
  return {
    pid: child.pid,
    done,
    stop(name, graceMs) {
      if (!child.pid) return Promise.resolve();
      if (WIN) child.kill();
      stopping ??= (WIN ? Promise.resolve() : endTree(child.pid, name, graceMs)).then(release);
      return stopping;
    },
  };
}

/** Child mode: lines on stdin are the pid to watch, then `done`. EOF without `done` = the caller died. */
async function watch() {
  let text = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) text += chunk;
  const [root, end] = text.split("\n");
  if (Number(root) > 1 && end !== "done") await endTree(Number(root), "SIGKILL", 0);
}

if (process.argv[2] === "--watchdog" && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await watch();
