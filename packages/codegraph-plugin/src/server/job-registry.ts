/**
 * Per-cwd CodeGraph job registry — clone of the kb job-registry shape, trimmed to what the driver
 * can do (no cancel, no queue behind a cancelling job, no numeric progress: the driver exposes none).
 *
 * One job per cwd at a time: a `start` while one is running COALESCES onto it (the driver serializes
 * writers per cwd anyway). The last result is retained so `GET /status` can report `lastError`.
 *
 * See change: add-codegraph-code-plane (task 5.2).
 */
import path from "node:path";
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

interface FollowUp {
  kind: CodegraphJobKind;
  fn: () => Promise<DriverResult<void>>;
  onSettled?: (state: JobState) => void;
}

/** Registry key: same normalisation as WriterQueue / lifecycle, so `/repo/` and `/repo` are one folder. */
const key = (cwd: string): string => path.resolve(cwd);

export class CodegraphJobRegistry {
  private jobs = new Map<string, JobState>();
  private inflight = new Map<string, Promise<JobState>>();
  private ids = new Map<string, string>();
  /** At most ONE follow-up per cwd, started when the in-flight job settles (a config save during a job). */
  private followUps = new Map<string, FollowUp>();
  /** A config save arrived while a job was in flight (that job read the old config). Cleared when the job settles. */
  private configSaved = new Set<string>();

  isRunning(rawCwd: string): boolean {
    const cwd = key(rawCwd);
    return this.inflight.has(cwd);
  }

  jobId(rawCwd: string): string | undefined {
    const cwd = key(rawCwd);
    return this.ids.get(cwd);
  }

  /** True while a follow-up job is queued behind the in-flight job. */
  hasFollowUp(rawCwd: string): boolean {
    const cwd = key(rawCwd);
    return this.followUps.has(cwd);
  }

  /** Record that the folder's config was saved. Only meaningful while a job runs (it read the old config). */
  noteConfigSaved(rawCwd: string): void {
    const cwd = key(rawCwd);
    if (this.inflight.has(cwd)) this.configSaved.add(cwd);
  }

  /** True once per save during a running job: consumes the flag. */
  takeConfigSaved(rawCwd: string): boolean {
    const cwd = key(rawCwd);
    return this.configSaved.delete(cwd);
  }

  /**
   * Queue exactly ONE follow-up job behind the in-flight job for `cwd` (instead of coalescing onto it). It starts the
   * moment the in-flight job settles, whatever its outcome. `not-running` → nothing queued; the caller starts the job.
   */
  queueFollowUp(rawCwd: string, kind: CodegraphJobKind, fn: () => Promise<DriverResult<void>>, onSettled?: (state: JobState) => void): "queued" | "already-queued" | "not-running" {
    const cwd = key(rawCwd);
    if (!this.inflight.has(cwd)) return "not-running";
    if (this.followUps.has(cwd)) return "already-queued";
    this.followUps.set(cwd, { kind, fn, onSettled });
    return "queued";
  }

  /** Last/current job state for `cwd` (undefined = never run). */
  get(rawCwd: string): JobState | undefined {
    const cwd = key(rawCwd);
    return this.jobs.get(cwd);
  }

  /** A completed job → idle; a failed last job → error (until a later success clears it). */
  statusFor(rawCwd: string): CodegraphJobStatus {
    const cwd = key(rawCwd);
    if (this.inflight.has(cwd)) return "running";
    return this.jobs.get(cwd)?.status === "error" ? "error" : "idle";
  }

  /**
   * Drop a FAILED job's error when a build elsewhere succeeded after it finished (a newer `success` record entry or a
   * newer `lastIndexed`, ISO strings). A running job and a job that has not failed are untouched. Returns true when cleared.
   * See change: codegraph-project-config-wizard (task 6.1, test-plan X11).
   */
  reconcile(rawCwd: string, ...successAt: Array<string | null | undefined>): boolean {
    const cwd = key(rawCwd);
    const job = this.jobs.get(cwd);
    if (job?.status !== "error" || job.finishedAt === undefined || this.inflight.has(cwd)) return false;
    const newest = Math.max(...successAt.map((t) => (t ? Date.parse(t) : Number.NaN)).filter(Number.isFinite));
    if (!(newest > job.finishedAt)) return false;
    const { error: _error, detail: _detail, ...rest } = job;
    this.jobs.set(cwd, { ...rest, status: "done" });
    return true;
  }

  /**
   * Start `fn` for `cwd`, or join the running job. `running` is set SYNCHRONOUSLY, so a concurrent second call
   * observes it. The returned promise never rejects — a failure is recorded in the job state.
   */
  start(rawCwd: string, kind: CodegraphJobKind, fn: () => Promise<DriverResult<void>>): { coalesced: boolean; promise: Promise<JobState> } {
    const cwd = key(rawCwd);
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
      this.configSaved.delete(cwd);
      const next = this.followUps.get(cwd);
      if (next) {
        this.followUps.delete(cwd);
        // Synchronous, so a status poll never sees an idle gap between the two jobs.
        const followed = this.start(cwd, next.kind, next.fn);
        if (next.onSettled) void followed.promise.then(next.onSettled);
      }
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
