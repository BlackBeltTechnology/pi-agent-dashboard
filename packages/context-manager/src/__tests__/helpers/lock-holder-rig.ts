// Parent side of helpers/lock-holder.mjs: `startLockHolder(dir)` forks a holder of `<dir>/lessons.lock`; `childLock(dir)` asks a
// short-lived child whether `BEGIN IMMEDIATE` succeeds right now. Events, never clocks: `outcome` resolves with the child's first
// report, `release()` with its `released` reply, `kill()` with its `exit` event. See change: context-manager-kernel (tasks 13.1–13.7).
import { type ChildProcess, fork } from "node:child_process";

const HOLDER = new URL("./lock-holder.mjs", import.meta.url).pathname;
const live = new Set<ChildProcess>();

export interface LockHolder {
  pid: number;
  /** The child's first report: it holds the lock (`held`) or got `SQLITE_BUSY` (`busy`). */
  outcome: Promise<"held" | "busy">;
  /** Start the attempt of a `--gate` child. */
  go(): void;
  /** `ROLLBACK` + `close` in the child; resolves when it replied (a no-op after the child's exit). */
  release(): Promise<void>;
  /** `SIGKILL`; resolves on the `exit` event. */
  kill(): Promise<void>;
  exited: Promise<void>;
}

/** Fork a holder of `<dir>/lessons.lock`. `gate`: wait for `go()` before the attempt. */
export function startLockHolder(dir: string, opts: { gate?: boolean } = {}): LockHolder {
  const child = fork(HOLDER, [dir, ...(opts.gate ? ["--gate"] : [])], { execArgv: [], stdio: ["ignore", "ignore", "pipe", "ipc"] });
  live.add(child);
  child.on("error", () => {}); // a `send` to a child that is exiting (a `busy` one) must not surface as an uncaught error
  let stderr = "";
  child.stderr?.on("data", (d) => (stderr += d));
  const exited = new Promise<void>((r) => child.once("exit", () => (live.delete(child), r())));
  const outcome = new Promise<"held" | "busy">((resolve, reject) => {
    child.on("message", (m: { type: string; message?: string }) => {
      if (m.type === "held" || m.type === "busy") resolve(m.type);
      else if (m.type === "error") reject(new Error(`lock holder: ${m.message}`));
    });
    child.once("exit", (code) => reject(new Error(`lock holder exited (${code}) before it reported: ${stderr}`)));
  });
  outcome.catch(() => {}); // a test that never awaits `outcome` must not leave an unhandled rejection
  return {
    pid: child.pid as number,
    outcome,
    go: () => void child.send("go"),
    release: () =>
      new Promise<void>((resolve) => {
        if (child.exitCode !== null || !child.connected) return resolve();
        child.once("exit", () => resolve());
        child.send("release", (err) => err && resolve()); // a child that is already gone has nothing to release
      }),
    kill: () => {
      child.kill("SIGKILL");
      return exited;
    },
    exited,
  };
}

/** Whether a child process can take `BEGIN IMMEDIATE` on `<dir>/lessons.lock` right now (it releases at once). */
export async function childLock(dir: string): Promise<"held" | "busy"> {
  const h = startLockHolder(dir);
  const r = await h.outcome;
  await h.release();
  await h.exited;
  return r;
}

/** Kill every holder a test left behind (call from `afterEach`). */
export async function killLockHolders(): Promise<void> {
  await Promise.all([...live].map((c) => new Promise<void>((r) => (c.exitCode !== null ? r() : (c.once("exit", () => r()), c.kill("SIGKILL"))))));
}
