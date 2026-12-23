/**
 * Ticket details, one at a time in a worker of their own. The limit is kept here, in the main thread: a timer there
 * also ends a call that blocks its thread, by ending the thread. See change: add-ticket-boardui (design D10, D11).
 */
import type { DetailError, PartialDetail } from "../shared/types.js";
import type { IndexLogger } from "./board-index.js";
import { startWorker, WorkerCallError, WorkerHost, type WorkerLike } from "./worker-host.js";

const RUN_LIMIT_MS = 10_000;
const WAIT_LIMIT_MS = 10_000;
const MAX_WAITING = 16;
export const MAX_DETAIL_BYTES = 16 * 1024 * 1024;

export type DetailOutcome =
  | { kind: "done"; show: Record<string, unknown> }
  | { kind: "error"; error: DetailError; code?: string; show?: Record<string, unknown>; partial?: PartialDetail }
  | { kind: "busy" }
  | { kind: "unknown-key" }
  | { kind: "not-a-ticket-repo" }
  | { kind: "cancelled" };

interface Request {
  root: string;
  key: string;
  signal: AbortSignal;
  settle: (outcome: DetailOutcome) => void;
  waitTimer?: NodeJS.Timeout;
}

interface WorkerAnswer {
  show?: Record<string, unknown>;
  partial?: PartialDetail;
  tooLarge?: boolean;
}

export interface DetailRunnerOptions {
  log: IndexLogger;
  start?: () => WorkerLike;
  maxBytes?: number;
}

export class DetailRunner {
  private readonly log: IndexLogger;
  private readonly maxBytes: number;
  private readonly host: WorkerHost;
  private running = false;
  private closed = false;
  private readonly waiting: Request[] = [];

  constructor({ log, start = () => startWorker("detail-worker.mjs"), maxBytes = MAX_DETAIL_BYTES }: DetailRunnerOptions) {
    this.log = log;
    this.maxBytes = maxBytes;
    let started = 0;
    this.host = new WorkerHost({
      start: () => {
        if (started++ > 0) log.info("detail worker restarted");
        return start();
      },
      onLost: (reason) => log.warn(`detail worker ended: ${reason}`),
    });
  }

  detail(root: string, key: string, signal: AbortSignal): Promise<DetailOutcome> {
    return new Promise((resolve) => {
      if (signal.aborted || this.closed) return resolve({ kind: "cancelled" });
      const request: Request = { root, key, signal, settle: resolve };
      if (!this.running) return void this.run(request);
      if (this.waiting.length >= MAX_WAITING) return this.refuse(request, "the queue is full");
      this.waiting.push(request);
      request.waitTimer = setTimeout(() => this.leave(request) && this.refuse(request, "it waited too long"), WAIT_LIMIT_MS);
      signal.addEventListener("abort", () => this.leave(request) && resolve({ kind: "cancelled" }), { once: true });
    });
  }

  close(): void {
    this.closed = true;
    for (const request of [...this.waiting]) if (this.leave(request)) request.settle({ kind: "cancelled" });
    this.host.end("the server is shutting down");
  }

  private refuse(request: Request, why: string): void {
    this.log.warn(`detail busy folder=${request.root} key=${request.key}: ${why}`);
    request.settle({ kind: "busy" });
  }

  /** Take a request out of the queue; `false` when it is not in it any more. */
  private leave(request: Request): boolean {
    const at = this.waiting.indexOf(request);
    if (at < 0) return false;
    this.waiting.splice(at, 1);
    clearTimeout(request.waitTimer);
    return true;
  }

  private async run(request: Request): Promise<void> {
    this.running = true;
    const outcome = await this.call(request);
    request.settle(request.signal.aborted ? { kind: "cancelled" } : outcome);
    this.running = false;
    const next = this.waiting[0];
    if (next && this.leave(next)) void this.run(next);
  }

  private async call({ root, key, signal }: Request): Promise<DetailOutcome> {
    const { id, result } = this.host.call<WorkerAnswer>({ root, key, maxBytes: this.maxBytes });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      this.log.warn(`detail timeout folder=${root} key=${key} ms=${RUN_LIMIT_MS}; its worker is ended`);
      this.host.end("the time limit was reached");
    }, RUN_LIMIT_MS);
    const cancel = () => this.host.tell({ cancel: id });
    signal.addEventListener("abort", cancel, { once: true });
    try {
      const { show, partial, tooLarge } = await result;
      if (!tooLarge) return { kind: "done", show: show ?? {} };
      this.log.warn(`detail too large folder=${root} key=${key} limit=${this.maxBytes} partial=${partial !== undefined}`);
      return { kind: "error", error: "detail_too_large", ...(show && partial ? { show, partial } : {}) };
    } catch (error) {
      if (timedOut) return { kind: "error", error: "detail_timeout" };
      const code = error instanceof WorkerCallError ? error.code : undefined;
      if (code === "unknown-key" || code === "not-a-ticket-repo") return { kind: code };
      return { kind: "error", error: "detail_failed", ...(code ? { code } : {}) };
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
    }
  }
}
