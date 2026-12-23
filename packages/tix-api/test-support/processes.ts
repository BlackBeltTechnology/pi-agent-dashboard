/** Operations in other processes and threads, for locks and crashes. Sources run through `tsx`. */
import { type ChildProcess, spawn } from "node:child_process"; // ban:child_process-ok (test fixture: writers in other processes)
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import type { Json } from "../src/format/__tests__/helpers/fixture.js";
import type { World } from "./world.js";

const RUNNER = fileURLToPath(new URL("./runner.ts", import.meta.url));

export interface RunSpec {
  root: string;
  mode?: "git" | "tree";
  lockTimeoutMs?: number;
  /** `[method, ...arguments]` of the handle. */
  call: [string, ...unknown[]];
  /** Fixed time of the run; default: the test clock's start. */
  now?: number;
  /** Stop for good at this point: `kill` ends the process, `hang` blocks until the test ends it. */
  stop?: { after: string; how: "kill" | "hang" };
}

export type Outcome = { ok: true; result: Json } | { ok: false; code: string; message: string; details: Json } | { ok: false; code: "killed"; message: string; details: undefined };

/** Run one operation in a process of its own. */
export function runProcess(world: World, spec: Omit<RunSpec, "root"> & { root?: string }): { child: ChildProcess; outcome: Promise<Outcome> } {
  const child = spawn(process.execPath, ["--import", "tsx", RUNNER, JSON.stringify({ root: world.root, ...spec })], {
    env: { ...world.env(), NODE_OPTIONS: "" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  let errors = "";
  child.stdout?.on("data", (d) => (out += d));
  child.stderr?.on("data", (d) => (errors += d));
  const outcome = new Promise<Outcome>((resolve, reject) => {
    child.on("close", (_code, signal) => {
      if (signal) return resolve({ ok: false, code: "killed", message: signal, details: undefined });
      const line = out.split("\n").find((l) => l.startsWith("{"));
      if (line) resolve(JSON.parse(line));
      else reject(new Error(`the runner printed nothing: ${errors}`));
    });
  });
  return { child, outcome };
}

/** Run one operation in a worker thread. `stopped` resolves when it reached its `hang` point. */
export function runWorker(world: World, spec: Omit<RunSpec, "root">): { worker: Worker; outcome: Promise<Outcome>; stopped: Promise<void> } {
  const env = { ...world.env() } as Record<string, string>;
  const worker = new Worker(RUNNER, { execArgv: ["--import", "tsx"], workerData: { root: world.root, ...spec }, env });
  let onStop = () => {};
  const stopped = new Promise<void>((resolve) => (onStop = resolve));
  const outcome = new Promise<Outcome>((resolve, reject) => {
    worker.on("message", (message) => (message === "stopped" ? onStop() : resolve(message)));
    worker.on("error", reject);
  });
  outcome.catch(() => {});
  return { worker, outcome, stopped };
}
