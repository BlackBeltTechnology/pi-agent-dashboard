/**
 * Observation job (design D7): runs `runObservation` in a worker thread so the
 * dashboard event loop stays responsive (test-plan P3). Hourly when
 * auto-observe is on; one run at a time; cancellable; progress + last-run
 * counts reported to the routes and the server log.
 */
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import type { SimObserverStatus } from "../shared/types.js";

export interface ObserverLogger {
  info(msg: string): void;
  warn(msg: string): void;
  error(msg: string): void;
}

export interface ObserverOptions {
  agentDir: string;
  windowN: () => number;
  logger: ObserverLogger;
  /** Test seam: worker module URL. */
  workerUrl?: URL;
}

export const HOURLY_MS = 60 * 60 * 1000;

function defaultWorkerUrl(): URL {
  return new URL("./observe-worker.mjs", import.meta.url);
}

export class SimObserver {
  private worker: Worker | null = null;
  private timer: NodeJS.Timeout | null = null;
  private status: SimObserverStatus = { running: false };
  private waiters: Array<() => void> = [];
  private readonly opts: ObserverOptions;
  constructor(opts: ObserverOptions) {
    this.opts = opts;
  }

  getStatus(): SimObserverStatus {
    return { ...this.status };
  }

  isRunning(): boolean {
    return this.worker !== null;
  }

  /** Start a run; false when one is already running. */
  start(redo = false): boolean {
    if (this.worker) return false;
    const t0 = Date.now();
    const worker = new Worker(this.opts.workerUrl ?? defaultWorkerUrl(), {
      execArgv: [],
      workerData: { agentDir: this.opts.agentDir, windowN: this.opts.windowN(), redo, env: { ...process.env } },
    });
    this.worker = worker;
    this.status = { running: true, lastRun: this.status.lastRun };
    this.opts.logger.info("[sim-plugin] observation started");
    let ended = false;
    const finish = (lastRun: NonNullable<SimObserverStatus["lastRun"]>) => {
      if (ended) return;
      ended = true;
      this.worker = null;
      this.status = { running: false, lastRun };
      for (const w of this.waiters.splice(0)) w();
    };
    worker.on("message", (m: { kind: string; progress?: SimObserverStatus["progress"]; result?: { changed: number; sessions: number; filesRead: number }; message?: string }) => {
      if (m.kind === "progress") this.status = { ...this.status, progress: m.progress };
      else if (m.kind === "result" && m.result) {
        const r = m.result;
        this.opts.logger.info(`[sim-plugin] observation done: ${r.sessions} sessions (${r.filesRead} read), ${r.changed} predictions changed in ${Date.now() - t0} ms`);
        finish({ at: new Date().toISOString(), changed: r.changed, sessions: r.sessions, filesRead: r.filesRead, durationMs: Date.now() - t0 });
      } else if (m.kind === "error" || m.kind === "load-failed" || m.kind === "cancelled") {
        const error = m.kind === "cancelled" ? "cancelled" : (m.message ?? m.kind);
        if (m.kind !== "cancelled") this.opts.logger.error(`[sim-plugin] observation failed: ${error}`);
        finish({ at: new Date().toISOString(), changed: 0, sessions: 0, filesRead: 0, durationMs: Date.now() - t0, error });
      }
    });
    worker.on("error", (err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      this.opts.logger.error(`[sim-plugin] observation worker error: ${message}`);
      finish({ at: new Date().toISOString(), changed: 0, sessions: 0, filesRead: 0, durationMs: Date.now() - t0, error: message });
    });
    worker.on("exit", () => finish({ at: new Date().toISOString(), changed: 0, sessions: 0, filesRead: 0, durationMs: Date.now() - t0, error: "worker exited" }));
    return true;
  }

  /** Resolve when the current run (if any) ends. */
  whenIdle(): Promise<void> {
    return this.worker ? new Promise((r) => this.waiters.push(r)) : Promise.resolve();
  }

  cancel(): void {
    this.worker?.postMessage({ kind: "cancel" });
  }

  schedule(enabled: () => boolean, everyMs = HOURLY_MS): void {
    this.stopSchedule();
    this.timer = setInterval(() => {
      if (enabled()) this.start();
    }, everyMs);
    this.timer.unref?.();
  }

  stopSchedule(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async shutdown(): Promise<void> {
    this.stopSchedule();
    if (this.worker) {
      const w = this.worker;
      await w.terminate();
    }
  }
}

export const workerPath = (): string => fileURLToPath(defaultWorkerUrl());
