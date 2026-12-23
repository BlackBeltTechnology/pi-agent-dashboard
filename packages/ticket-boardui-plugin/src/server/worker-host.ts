/**
 * One worker thread behind numbered calls, started by the first call and again after it ended. Plugin server code is
 * TypeScript loaded by jiti, so the entries are plain `.mjs` with `execArgv: []` (as in kb-plugin's reindex worker).
 */
import { Worker } from "node:worker_threads";

/** The slice of a worker this file uses (tests inject a stand-in). */
export interface WorkerLike {
  on(event: "message", cb: (msg: unknown) => void): unknown;
  on(event: "error", cb: (error: Error) => void): unknown;
  on(event: "exit", cb: (code: number) => void): unknown;
  postMessage(msg: unknown): void;
  terminate(): Promise<unknown>;
  unref?(): void;
}

/** The worker ended while the call ran, or could not take it. */
export class WorkerGone extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkerGone";
  }
}

/** An error the worker reported. `code` is the ticket API's, when it was one. */
export class WorkerCallError extends Error {
  readonly code: string | undefined;
  constructor(message: string, code?: string) {
    super(message);
    this.name = "WorkerCallError";
    this.code = code;
  }
}

interface Reply {
  id?: number;
  value?: unknown;
  error?: { message?: string; code?: string };
  event?: unknown;
}

export interface WorkerHostOptions {
  start: () => WorkerLike;
  /** Messages that answer no call. */
  onEvent?: (event: unknown) => void;
  /** The worker ended without {@link WorkerHost.end}. */
  onLost?: (reason: string) => void;
}

export class WorkerHost {
  private readonly options: WorkerHostOptions;
  private worker: WorkerLike | undefined;
  private nextId = 1;
  private readonly calls = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();

  constructor(options: WorkerHostOptions) {
    this.options = options;
  }

  call<T>(message: Record<string, unknown>): { id: number; result: Promise<T> } {
    const id = this.nextId++;
    const result = new Promise<T>((resolve, reject) => {
      this.calls.set(id, { resolve: resolve as (value: unknown) => void, reject });
      try {
        this.running().postMessage({ ...message, id });
      } catch (error) {
        this.calls.delete(id);
        reject(new WorkerGone(error instanceof Error ? error.message : String(error)));
      }
    });
    return { id, result };
  }

  /** A message without an answer; dropped when no worker runs. */
  tell(message: Record<string, unknown>): void {
    this.worker?.postMessage(message);
  }

  /** End the worker. Its running calls fail; the next call starts a new one. */
  end(reason: string): void {
    const worker = this.worker;
    if (!worker) return;
    this.drop(reason);
    worker.terminate().catch(() => {});
  }

  private drop(reason: string): void {
    this.worker = undefined;
    const calls = [...this.calls.values()];
    this.calls.clear();
    for (const { reject } of calls) reject(new WorkerGone(reason));
  }

  private running(): WorkerLike {
    if (this.worker) return this.worker;
    const worker = this.options.start();
    this.worker = worker;
    const lost = (reason: string) => {
      if (this.worker !== worker) return;
      this.drop(reason);
      this.options.onLost?.(reason);
    };
    worker.on("message", (msg) => {
      if (this.worker === worker) this.receive(msg as Reply);
    });
    worker.on("error", (error) => lost(error.message));
    worker.on("exit", (code) => lost(`the worker exited with code ${code}`));
    worker.unref?.();
    return worker;
  }

  private receive(reply: Reply): void {
    if (reply.id === undefined) {
      this.options.onEvent?.(reply.event);
      return;
    }
    const call = this.calls.get(reply.id);
    this.calls.delete(reply.id);
    if (reply.error) call?.reject(new WorkerCallError(reply.error.message ?? "the call failed", reply.error.code));
    else call?.resolve(reply.value);
  }
}

/** `apiUrl`: the ticket API module; only tests replace it. */
export function startWorker(entry: "index-worker.mjs" | "detail-worker.mjs", apiUrl?: string): WorkerLike {
  return new Worker(new URL(`./${entry}`, import.meta.url), { execArgv: [], workerData: apiUrl ? { apiUrl } : {} });
}
