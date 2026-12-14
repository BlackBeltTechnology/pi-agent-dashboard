/**
 * Per-cwd writer serialization. With CodeGraph's daemon disabled only ONE writer per
 * project is permitted (a second exits on the writer lock), and `init`, the debounced
 * `sync` and the freshness reconcile are ALL writers — so every write path for a cwd
 * goes through one queue. Writers for DIFFERENT cwds run concurrently (the lock is
 * `<cwd>/.codegraph/codegraph.lock`, per project dir — spike 6.1).
 *
 * `sync` requests COALESCE: while one is queued-but-not-started, further requests share
 * its promise. A `sync` requested during a running `init` waits for it.
 *
 * See change: add-codegraph-code-plane (task 2.10).
 */
import path from "node:path";

export type WriterKind = "init" | "sync" | "index" | "unlock" | "heal";

interface Lane {
  tail: Promise<unknown>;
  pendingSync?: Promise<unknown>;
  /** Jobs queued or running. The lane is dropped when it reaches zero. */
  outstanding: number;
}

export class WriterQueue {
  private readonly lanes = new Map<string, Lane>();

  /** Run `fn` after every earlier writer for `cwd` has finished. */
  run<T>(cwd: string, kind: WriterKind, fn: () => Promise<T>): Promise<T> {
    const key = path.resolve(cwd);
    const lane = this.lanes.get(key) ?? { tail: Promise.resolve(), outstanding: 0 };
    this.lanes.set(key, lane);
    if (kind === "sync" && lane.pendingSync) return lane.pendingSync as Promise<T>;
    lane.outstanding++;
    const job: Promise<T> = lane.tail.then(() => {
      if (kind === "sync") lane.pendingSync = undefined;
      return fn();
    });
    const settled = job.then(
      () => undefined,
      () => undefined,
    );
    lane.tail = settled;
    if (kind === "sync") lane.pendingSync = job;
    void settled.then(() => {
      if (--lane.outstanding === 0 && this.lanes.get(key) === lane) this.lanes.delete(key);
    });
    return job;
  }

  /** True while a writer is running or queued for `cwd`. */
  busy(cwd: string): boolean {
    return (this.lanes.get(path.resolve(cwd))?.outstanding ?? 0) > 0;
  }
}
