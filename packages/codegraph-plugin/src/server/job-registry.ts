/**
 * Per-cwd CodeGraph job registry — clone of the kb job-registry shape, trimmed to what the driver
 * can do (no cancel, no queue behind a cancelling job, no numeric progress: the driver exposes none).
 *
 * One job per cwd at a time: a `start` while one is running COALESCES onto it (the driver serializes
 * writers per cwd anyway). The last result is retained so `GET /status` can report `lastError`.
 *
 * See change: add-codegraph-code-plane (task 5.2).
 */
import type { DriverResult } from "@blackbelt-technology/pi-dashboard-codegraph-driver";
import type { CodegraphJobKind, CodegraphJobStatus } from "../shared/codegraph-plugin-types.js";

export interface JobState {
  kind: CodegraphJobKind;
  status: "running" | "done" | "error";
  startedAt: number;
  finishedAt?: number;
  /** Machine code (driver error code, `binary-unavailable` or `job-failed`). */
  error?: string;
  /** Driver detail text, truncated. */
  detail?: string;
}

const MAX_DETAIL_CHARS = 500;
let jobSeq = 0;

export class CodegraphJobRegistry {
  private jobs = new Map<string, JobState>();
  private inflight = new Map<string, Promise<JobState>>();
  private ids = new Map<string, string>();

  isRunning(cwd: string): boolean {
    return this.inflight.has(cwd);
  }

  jobId(cwd: string): string | undefined {
    return this.ids.get(cwd);
  }

  /** Last/current job state for `cwd` (undefined = never run). */
  get(cwd: string): JobState | undefined {
    return this.jobs.get(cwd);
  }

  /** A completed job → idle; a failed last job → error (until a later success clears it). */
  statusFor(cwd: string): CodegraphJobStatus {
    if (this.inflight.has(cwd)) return "running";
    return this.jobs.get(cwd)?.status === "error" ? "error" : "idle";
  }

  /**
   * Start `fn` for `cwd`, or join the running job. `running` is set SYNCHRONOUSLY, so a concurrent second call
   * observes it. The returned promise never rejects — a failure is recorded in the job state.
   */
  start(cwd: string, kind: CodegraphJobKind, fn: () => Promise<DriverResult<void>>): { coalesced: boolean; promise: Promise<JobState> } {
    const existing = this.inflight.get(cwd);
    if (existing) return { coalesced: true, promise: existing };

    const startedAt = Date.now();
    this.jobs.set(cwd, { kind, status: "running", startedAt });
    this.ids.set(cwd, `codegraph-${++jobSeq}`);
    const settle = (state: Omit<JobState, "kind" | "startedAt">): JobState => {
      const done: JobState = { kind, startedAt, finishedAt: Date.now(), ...state };
      this.jobs.set(cwd, done);
      this.inflight.delete(cwd);
      this.ids.delete(cwd);
      return done;
    };
    const promise = Promise.resolve()
      .then(fn)
      .then(
        (r): JobState => {
          if (r.kind === "ok") return settle({ status: "done" });
          if (r.kind === "unavailable") return settle({ status: "error", error: "binary-unavailable", detail: r.reason.slice(0, MAX_DETAIL_CHARS) });
          return settle({ status: "error", error: r.code, detail: r.reason.slice(0, MAX_DETAIL_CHARS) });
        },
        (e: unknown): JobState =>
          settle({ status: "error", error: "job-failed", detail: (e instanceof Error ? e.message : String(e)).slice(0, MAX_DETAIL_CHARS) }),
      );
    this.inflight.set(cwd, promise);
    return { coalesced: false, promise };
  }
}
