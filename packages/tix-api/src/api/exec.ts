/**
 * The package's only process starter: `git` (and `git lfs`), with argument arrays and never a shell
 * (`ticket-handler-cli` D2, design A6).
 */
import { type ChildProcess, spawn as nodeSpawn } from "node:child_process"; // ban:child_process-ok (tix-api is self-contained: argv-only git, windowsHide, no pi-dashboard-shared dependency)

export interface ExecOptions {
  cwd?: string;
  /** Kill the process, with its tree on Windows, after this many milliseconds. Set only under the write lock. */
  timeout?: number;
  signal?: AbortSignal;
  input?: string;
}

export interface ExecResult {
  /** Exit code; `null` when the process was killed. */
  code: number | null;
  stdout: Buffer;
  stderr: string;
  timedOut: boolean;
  aborted: boolean;
  /** The program could not be started. */
  missing: boolean;
}

export type Exec = (args: readonly string[], options?: ExecOptions) => Promise<ExecResult>;

/**
 * What selects a repository or its objects: `git rev-parse --local-env-vars` without the `GIT_CONFIG*` ones and
 * `GIT_NO_REPLACE_OBJECTS`, plus `GIT_NAMESPACE`. `GIT_CONFIG*` stays: CI passes credentials and safe directories in it.
 */
export const REMOVED_VARIABLES = [
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_OBJECT_DIRECTORY",
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_IMPLICIT_WORK_TREE",
  "GIT_GRAFT_FILE",
  "GIT_INDEX_FILE",
  "GIT_REPLACE_REF_BASE",
  "GIT_PREFIX",
  "GIT_SHALLOW_FILE",
  "GIT_COMMON_DIR",
  "GIT_INTERNAL_SUPER_PREFIX",
  "GIT_NAMESPACE",
] as const;

export function childEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const removed = new Set<string>(REMOVED_VARIABLES);
  // Windows matches names in any case.
  return Object.fromEntries(Object.entries(env).filter(([name]) => !removed.has(name.toUpperCase())));
}

type Spawn = (file: string, args: readonly string[], options: object) => ChildProcess;

export interface ExecSeams {
  platform?: NodeJS.Platform;
  spawn?: Spawn;
  /** Default: the process environment, read at each call. */
  env?: () => NodeJS.ProcessEnv;
}

const MAX_STDERR = 64 * 1024;

export function createExec({ platform = process.platform, spawn = nodeSpawn as Spawn, env = () => process.env }: ExecSeams = {}): Exec {
  const kill = (child: ChildProcess): void => {
    // On Windows a kill ends the child only; `git-lfs`, its child, would go on.
    if (platform === "win32" && child.pid !== undefined) {
      spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () => {});
    } else child.kill();
  };
  return (args, { cwd, timeout, signal, input } = {}) =>
    new Promise((resolve) => {
      const stdout: Buffer[] = [];
      let stderr = "";
      let timedOut = false;
      let aborted = signal?.aborted ?? false;
      const result = (code: number | null, missing = false): ExecResult => ({ code, stdout: Buffer.concat(stdout), stderr, timedOut, aborted, missing });
      if (aborted) return resolve(result(null));
      const stdin = input === undefined ? "ignore" : "pipe";
      const child = spawn("git", args, { cwd, env: childEnvironment(env()), windowsHide: true, stdio: [stdin, "pipe", "pipe"] });
      const timer = timeout === undefined ? undefined : setTimeout(() => {
        timedOut = true;
        kill(child);
      }, timeout);
      const onAbort = () => {
        aborted = true;
        kill(child);
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      const settle = (value: ExecResult): void => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        resolve(value);
      };
      child.stdout?.on("data", (chunk: Buffer) => stdout.push(chunk));
      child.stderr?.on("data", (chunk: Buffer) => {
        if (stderr.length < MAX_STDERR) stderr += chunk.toString("utf8");
      });
      child.on("error", (error: NodeJS.ErrnoException) => {
        stderr ||= error.message;
        settle(result(null, true));
      });
      // A killed git may leave a grandchild that holds the pipes open; do not wait for it.
      child.on("exit", (code) => {
        if (!timedOut && !aborted) return;
        settle(result(code));
        child.stdout?.destroy();
        child.stderr?.destroy();
      });
      child.on("close", (code) => settle(result(code)));
      child.stdin?.on("error", () => {});
      if (input !== undefined) child.stdin?.end(input);
    });
}
