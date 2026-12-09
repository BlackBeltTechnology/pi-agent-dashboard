/**
 * Host of the stale-row triage worker thread (change: redesign-kb-folder-page-and-stale-resolver, design D5).
 * Triage is synchronous `execFileSync` git work, so it NEVER runs on the server's main thread: `run()` starts one
 * worker per call and enforces a 10 s deadline. On the deadline the worker is terminated and `run()` rejects with
 * {@link TriageTimeoutError}; the worker's own per-call git timeouts (5 s) bound how long its thread lingers.
 * A worker that cannot load, crashes or exits early rejects too (no in-process fallback: that would block the loop).
 * Host shape follows `reindex-runner.ts` (injectable `workerFactory`). Single-flight per folder is the caller's
 * concern (`stale-summary.ts`).
 */
import { Worker } from "node:worker_threads";
import type { TriageCounts } from "./triage-core.js";

/** The whole-computation budget. */
const TRIAGE_DEADLINE_MS = 10_000;

/** The deadline passed; the worker was terminated. The route answers `504`. */
export class TriageTimeoutError extends Error {
  constructor(deadlineMs: number) {
    super(`stale triage exceeded ${deadlineMs} ms`);
    this.name = "TriageTimeoutError";
  }
}

/** The slice of `worker_threads.Worker` the runner uses (tests inject an EventEmitter stand-in). */
export interface TriageWorkerLike {
  on(event: "message", cb: (msg: unknown) => void): unknown;
  on(event: "error", cb: (err: Error) => void): unknown;
  on(event: "exit", cb: (code: number) => void): unknown;
  off(event: "message", cb: (msg: unknown) => void): unknown;
  off(event: "error", cb: (err: Error) => void): unknown;
  off(event: "exit", cb: (code: number) => void): unknown;
  terminate(): Promise<number | undefined>;
}

export interface TriageRunnerOptions {
  /** Worker entry; default `./triage-worker.mjs` beside this module. */
  workerUrl?: URL | string;
  /** Spawns the worker for `workerData` (default: a real `worker_threads` Worker with `execArgv: []`). */
  workerFactory?: (workerData: { cwd: string }) => TriageWorkerLike;
  /** Override of {@link TRIAGE_DEADLINE_MS}. */
  deadlineMs?: number;
}

export interface TriageRunner {
  /** Count the stale rows of `cwd` on a worker thread; rejects with {@link TriageTimeoutError} on the deadline. */
  run(cwd: string): Promise<TriageCounts>;
  /** Terminate every live worker at once (server shutdown). */
  shutdown(): Promise<void>;
  /** Live workers (diagnostics / tests). */
  liveCount(): number;
}

type WorkerMessage = { kind?: string; value?: unknown; message?: unknown };

export function createTriageRunner(o: TriageRunnerOptions = {}): TriageRunner {
  const workerUrl = o.workerUrl ?? new URL("./triage-worker.mjs", import.meta.url);
  const factory = o.workerFactory ?? ((workerData) => new Worker(workerUrl, { execArgv: [], workerData }) as unknown as TriageWorkerLike);
  const deadlineMs = o.deadlineMs ?? TRIAGE_DEADLINE_MS;
  const live = new Set<TriageWorkerLike>();

  const stop = (worker: TriageWorkerLike): void => {
    worker.terminate().catch(() => {});
  };

  function run(cwd: string): Promise<TriageCounts> {
    return new Promise<TriageCounts>((resolve, reject) => {
      let worker: TriageWorkerLike;
      try {
        worker = factory({ cwd });
      } catch (e) {
        reject(new Error(`triage worker start failed: ${e instanceof Error ? e.message : String(e)}`));
        return;
      }
      live.add(worker);
      let settled = false;
      const onMessage = (msg: unknown): void => {
        const m = msg as WorkerMessage | null;
        if (m?.kind === "result") finish(() => resolve(m.value as TriageCounts));
        else if (m?.kind === "error") finish(() => reject(new Error(String(m.message ?? "triage worker failed"))));
      };
      const onError = (err: Error): void => finish(() => reject(new Error(`triage worker crashed: ${err.message}`)));
      const onExit = (code: number): void => finish(() => reject(new Error(`triage worker exited early (code ${code})`)));
      const timer = setTimeout(() => {
        finish(() => reject(new TriageTimeoutError(deadlineMs)));
        stop(worker);
      }, deadlineMs);
      timer.unref?.();
      function finish(fn: () => void): void {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        worker.off("message", onMessage);
        worker.off("error", onError);
        worker.off("exit", onExit);
        live.delete(worker);
        fn();
      }
      worker.on("message", onMessage);
      worker.on("error", onError);
      worker.on("exit", onExit);
    });
  }

  return {
    run,
    liveCount: () => live.size,
    async shutdown(): Promise<void> {
      await Promise.all([...live].map((w) => w.terminate().catch(() => undefined)));
      live.clear();
    },
  };
}

let shared: TriageRunner | undefined;
/** The process-wide runner the plugin entry uses. */
export function defaultTriageRunner(): TriageRunner {
  return (shared ??= createTriageRunner());
}
