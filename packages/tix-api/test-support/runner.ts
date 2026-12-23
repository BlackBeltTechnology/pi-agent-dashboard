/** One operation, run by `processes.ts` in a process or a worker thread. */
import { parentPort, workerData } from "node:worker_threads";
import { TicketError } from "../src/api/errors.js";
import { openTicketsWith } from "../src/api/open.js";
import { systemClock, systemSeams } from "../src/api/seams.js";
import { NOW } from "./fakes.js";
import type { RunSpec } from "./processes.js";

const spec: RunSpec = workerData ?? JSON.parse(process.argv[2]);
const { root, mode, lockTimeoutMs = 10_000, call, now = NOW, stop } = spec;

const seams = systemSeams();
const start = Date.now();
// Files carry the test's time, waiting takes real time.
seams.clock = { ...systemClock, now: () => now + (Date.now() - start) };

if (stop) {
  const { fs } = seams;
  const halt = (path: string): void => {
    if (!path.replaceAll("\\", "/").endsWith(stop.after)) return;
    if (stop.how === "kill") process.kill(process.pid, "SIGKILL");
    parentPort?.postMessage("stopped");
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
  };
  seams.fs = {
    ...fs,
    append: (path, data) => {
      fs.append(path, data);
      halt(path);
    },
    create: (path, data) => {
      fs.create(path, data);
      halt(path);
    },
  };
}

const answer = (message: unknown): void => {
  if (parentPort) parentPort.postMessage(message);
  else console.log(JSON.stringify(message));
};

try {
  const tickets = await openTicketsWith({ root, mode, lockTimeoutMs, identity: { login: "levente" } }, {}, seams);
  const [method, ...args] = call;
  const run = (tickets as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>)[method];
  answer({ ok: true, result: await run(...args) });
} catch (error) {
  if (error instanceof TicketError) answer({ ok: false, code: error.code, message: error.message, details: error.details });
  else answer({ ok: false, code: "bug", message: String((error as Error).stack), details: undefined });
}
