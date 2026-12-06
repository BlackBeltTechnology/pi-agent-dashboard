/**
 * argv-only spawn helper for the CodeGraph CLI.
 *
 * - Never a shell string: `spawn(command, args, { shell: false })`.
 * - Every spawn carries `CODEGRAPH_NO_DAEMON=1` and `CODEGRAPH_TELEMETRY=0`
 *   (both confirmed by the 6.1 spike) — one place covers every rung and caller.
 * - A wall-clock `timeoutMs` for short commands; a LIVENESS watch (`idle`) for
 *   `init`/`index`, so a slow-but-progressing build is never killed while a hung
 *   one still is.
 * - Never throws: every outcome is a typed value.
 *
 * See change: add-codegraph-code-plane (tasks 2.2, 2.10).
 */
import { spawn } from "node:child_process";

export const DEFAULT_QUERY_TIMEOUT_MS = 10_000;
export const DEFAULT_SYNC_TIMEOUT_MS = 120_000;
/** init/index: killed only after this long with no output AND no index-file activity. */
export const DEFAULT_INIT_IDLE_MS = 180_000;
const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
const KILL_GRACE_MS = 2_000;

export interface Runnable {
  command: string;
  prefixArgs: string[];
}

export interface RunOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** Wall-clock bound. Ignored when `idle` is set. */
  timeoutMs?: number;
  /** Liveness watch: kill when nothing happens for `timeoutMs`. `activity` returns an epoch-ms mtime of index files. */
  idle?: { timeoutMs: number; activity?: () => number | undefined };
}

export type RawOutcome =
  | { kind: "done"; exitCode: number | null; stdout: string; stderr: string; truncated: boolean }
  | { kind: "timeout" }
  | { kind: "stalled" }
  | { kind: "spawn-error"; message: string };

/** The environment every CodeGraph spawn gets. The two pinned vars always win. */
export function spawnEnv(extra?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return { ...process.env, ...extra, CODEGRAPH_NO_DAEMON: "1", CODEGRAPH_TELEMETRY: "0" };
}

export function run(bin: Runnable, args: readonly string[], opts: RunOptions = {}): Promise<RawOutcome> {
  return new Promise((resolve) => {
    let settled = false;
    let wallTimer: ReturnType<typeof setTimeout> | undefined;
    let idleTimer: ReturnType<typeof setInterval> | undefined;
    const finish = (o: RawOutcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(wallTimer);
      clearInterval(idleTimer);
      resolve(o);
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(bin.command, [...bin.prefixArgs, ...args], {
        cwd: opts.cwd,
        env: spawnEnv(opts.env),
        shell: false,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (e) {
      resolve({ kind: "spawn-error", message: e instanceof Error ? e.message : String(e) });
      return;
    }
    let stdout = "";
    let stderr = "";
    let truncated = false;
    let lastOutputAt = Date.now();
    const take = (acc: string, chunk: Buffer): string => {
      lastOutputAt = Date.now();
      if (acc.length >= MAX_OUTPUT_BYTES) {
        truncated = true;
        return acc;
      }
      return acc + chunk.toString("utf8");
    };
    child.stdout?.on("data", (c: Buffer) => {
      stdout = take(stdout, c);
    });
    child.stderr?.on("data", (c: Buffer) => {
      stderr = take(stderr, c);
    });
    const kill = () => {
      child.kill("SIGTERM");
      const hard = setTimeout(() => child.kill("SIGKILL"), KILL_GRACE_MS);
      hard.unref();
      child.once("close", () => clearTimeout(hard));
    };
    if (opts.idle) {
      const { timeoutMs, activity } = opts.idle;
      const tick = Math.max(50, Math.min(5_000, Math.floor(timeoutMs / 4)));
      idleTimer = setInterval(() => {
        const last = Math.max(lastOutputAt, activity?.() ?? 0);
        if (Date.now() - last > timeoutMs) {
          kill();
          finish({ kind: "stalled" });
        }
      }, tick);
    } else {
      wallTimer = setTimeout(() => {
        kill();
        finish({ kind: "timeout" });
      }, opts.timeoutMs ?? DEFAULT_QUERY_TIMEOUT_MS);
    }
    child.once("error", (e) => finish({ kind: "spawn-error", message: e.message }));
    child.once("close", (exitCode) => finish({ kind: "done", exitCode, stdout, stderr, truncated }));
  });
}
