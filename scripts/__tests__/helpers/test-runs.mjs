/**
 * Helpers for tests that start the test runner or the stress check (change: prevent-flaky-tests).
 * They wait for events, never for a fixed time.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach } from "vitest";

export const RUNNER = path.resolve(import.meta.dirname, "..", "..", "test-run.mjs");

const cleanups = [];
afterEach(async () => {
  for (const clean of cleanups.splice(0).reverse()) await clean();
});

export function tempDir() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "test-runs-")));
  cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  return dir;
}

/** This suite runs inside the runner, maybe in CI: start from an environment that says neither. */
export function cleanEnv(extra = {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== "CI" && !/^(PI_TEST_|PI_STRESS_|GITHUB_)/.test(k)));
  return { ...env, ...extra };
}

/** A port nothing listens on. */
export async function freePort() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/** A program on a port of its own; `onConnection(socket, n)` gets the number of the connection. */
export async function listenOn(port, onConnection) {
  let n = 0;
  const sockets = new Set();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on("error", () => {});
    onConnection(socket, ++n);
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  const close = () => {
    for (const s of sockets) s.destroy();
    return new Promise((resolve) => server.close(resolve));
  };
  cleanups.push(close);
  return { close, connections: () => n };
}

/** Start `node <script> <args>`; collects the output, `done` gives code and signal after all output has arrived. */
export function start(script, args, { cwd, env = cleanEnv() } = {}) {
  const child = spawn(process.execPath, [script, ...args], { cwd, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8");
    stream.on("data", (chunk) => {
      output += chunk;
    });
  }
  const done = new Promise((resolve) => child.once("close", (code, signal) => resolve({ code, signal, output })));
  cleanups.push(() => {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    return done;
  });
  return { pid: child.pid, child, output: () => output, done };
}

/** Poll until `check()` is truthy and return its value. */
export async function until(check, what, limitMs = 20_000) {
  const deadline = Date.now() + limitMs;
  for (;;) {
    const value = check();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`gave up after ${limitMs} ms waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

export function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export const readLines = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean) : []);

/** A script file in `dir`. */
export function script(dir, name, source) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, source);
  return file;
}

/**
 * A command with a child in its own group and a detached grandchild. All ignore SIGTERM and SIGINT, and append
 * their pid to `<dir>/pids` once they do.
 */
export function stubbornTree(dir) {
  return script(
    dir,
    "tree.mjs",
    `import { spawn } from "node:child_process";
import fs from "node:fs";
const depth = Number(process.argv[2] ?? 0);
for (const s of ["SIGTERM", "SIGINT"]) process.on(s, () => {});
fs.appendFileSync(${JSON.stringify(path.join(dir, "pids"))}, process.pid + "\\n");
if (depth < 2) spawn(process.execPath, [process.argv[1], String(depth + 1)], { stdio: "ignore", detached: depth === 1 });
setInterval(() => {}, 1000);
`,
  );
}

export const treePids = (dir) =>
  until(() => {
    const pids = readLines(path.join(dir, "pids")).map(Number);
    return pids.length === 3 && pids;
  }, "the three processes of the command");
