/**
 * One started program of a sign-in: its own process group, its output in memory and
 * a stop that is awaited. See change: add-mid-turn-tool-oauth (D5, D7).
 */
import { buildSafeArgv, spawn } from "@blackbelt-technology/pi-dashboard-shared/platform/exec.js";
import { killProcessGroup } from "@blackbelt-technology/pi-dashboard-shared/platform/process.js";

const MAX_OUTPUT = 256 * 1024;
/** A grandchild can keep the pipes open after the program itself ended. */
const PIPES_AFTER_EXIT_MS = 300;

export interface ToolProcess {
  /** 0 when the program could not be started. */
  pid: number;
  write(text: string): void;
  /** Output so far without colour codes. Never logged, shown or returned to the agent. */
  output(): { stdout: string; stderr: string };
  /** Exit code once the program ended and its output was read; null when it was killed or never started. */
  exited: Promise<number | null>;
  /** Resolves when more output came since the last call. */
  more(): Promise<void>;
  stop(graceMs: number): Promise<void>;
}

export interface StartOptions {
  argv: string[];
  env: NodeJS.ProcessEnv;
  cwd: string;
  /** Close stdin at once: the program must not wait for input. */
  noInput?: boolean;
}

export interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}
export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** A time limit that can be taken back. */
export function after(ms: number): { done: Promise<"time">; clear: () => void } {
  const { promise, resolve } = deferred<"time">();
  const timer = setTimeout(() => resolve("time"), Math.max(0, ms));
  return { done: promise, clear: () => clearTimeout(timer) };
}

const plain = (text: string): string => text.replace(/\u001b\[[0-9;]*[A-Za-z]/g, "");

export function startTool({ argv, env, cwd, noInput }: StartOptions): ToolProcess {
  const safe = buildSafeArgv(argv[0] as string, argv.slice(1));
  const child = spawn(safe.argv[0] as string, safe.argv.slice(1), {
    ...safe.spawnOptions,
    cwd,
    env,
    stdio: ["pipe", "pipe", "pipe"],
    detached: process.platform !== "win32", // platform-branch-ok: process groups are POSIX; Windows stops the tree by pid
  });
  const text = { stdout: "", stderr: "" };
  let grown = deferred<void>();
  const collect = (from: "stdout" | "stderr"): void => {
    child[from]?.setEncoding("utf8").on("data", (chunk: string) => {
      text[from] = (text[from] + chunk).slice(0, MAX_OUTPUT);
      grown.resolve();
      grown = deferred();
    });
  };
  collect("stdout");
  collect("stderr");
  child.stdin?.on("error", () => {}); // the program may end before it reads
  if (noInput) child.stdin?.end();

  const exited = deferred<number | null>();
  child.once("error", () => exited.resolve(null));
  child.once("close", (code) => exited.resolve(code));
  child.once("exit", (code) => setTimeout(() => exited.resolve(code), PIPES_AFTER_EXIT_MS));
  const pid = child.pid ?? 0;
  return {
    pid,
    write: (line) => void child.stdin?.write(line),
    output: () => ({ stdout: plain(text.stdout), stderr: plain(text.stderr) }),
    exited: exited.promise,
    more: () => grown.promise,
    async stop(graceMs) {
      if (pid > 1) await killProcessGroup(pid, { timeoutMs: graceMs, pollMs: 25 });
    },
  };
}
