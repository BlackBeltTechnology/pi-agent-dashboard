// Controlled interleavings of the lessons pass for in-process tests (task group 13): a gate, an event counter fed by the pass hooks
// (`onLocked`, `onWalked`, `onBusy` of `setPassHooksForTest`) and a look at the `Symbol.for` job map. Tests wait on these events and gates,
// never on clocks or tick counts. See change: context-manager-kernel (tasks 13.2, 13.5, 13.7).
import { type PassHooks, setPassHooksForTest } from "../../lessons-lock.js";

const SHARED_KEY = Symbol.for("pi-dashboard.context-manager.lessons-builds.v1");
export interface JobView {
  promise: Promise<{ kind: string; error?: Error }>;
  controller: AbortController;
  interested: Set<object>;
}
interface SharedView {
  job?: JobView;
  seq: number;
  covered: number;
  /** The debounced reindex of a write: set while its timer is pending. */
  pending?: unknown;
}
/** The shared lessons state of a db path, from the process-global map. */
export const sharedOf = (db: string): SharedView | undefined => (globalThis as Record<symbol, Map<string, SharedView> | undefined>)[SHARED_KEY]?.get(db);
/** The job running for `db` right now, if any. */
export const jobOf = (db: string): JobView | undefined => sharedOf(db)?.job;

export interface Gate {
  /** Resolves when `open()` was called. */
  promise: Promise<void>;
  open(): void;
}
export function gate(): Gate {
  let open!: () => void;
  const promise = new Promise<void>((r) => (open = r));
  return { promise, open };
}

type PassEvent = "locked" | "walked" | "busy";
export interface PassEvents {
  count(e: PassEvent): number;
  /** Resolves once `n` events of the kind happened (at once when they did). */
  until(e: PassEvent, n?: number): Promise<void>;
  /** Every job promise seen at a hook (the job of the pass that called it), in order of first sight. */
  jobs: JobView["promise"][];
  /** Stop the hooks of this instance. */
  stop(): void;
}

/**
 * Install pass hooks on the lessons-lock instance that `setPass` belongs to (default: this test's own). `lockedGate` / `walkedGate`
 * park the pass at that hook until the gate opens; the gate is read at every call, so a test may swap it by passing an object.
 */
export function watchPasses(db: string, gates: { lockedGate?: Gate; walkedGate?: Gate } = {}, setPass: (h?: PassHooks) => void = setPassHooksForTest): PassEvents {
  const counts: Record<PassEvent, number> = { locked: 0, walked: 0, busy: 0 };
  const waiters: { e: PassEvent; n: number; resolve: () => void }[] = [];
  const jobs: JobView["promise"][] = [];
  const note = (e: PassEvent): void => {
    counts[e]++;
    const job = jobOf(db);
    if (job && !jobs.includes(job.promise)) jobs.push(job.promise);
    for (const w of waiters.filter((x) => x.e === e && counts[e] >= x.n)) {
      waiters.splice(waiters.indexOf(w), 1);
      w.resolve();
    }
  };
  setPass({
    onLocked: async () => {
      note("locked");
      await gates.lockedGate?.promise;
    },
    onWalked: async () => {
      note("walked");
      await gates.walkedGate?.promise;
    },
    onBusy: () => note("busy"),
  });
  return {
    count: (e) => counts[e],
    until: (e, n = 1) => (counts[e] >= n ? Promise.resolve() : new Promise<void>((resolve) => waiters.push({ e, n, resolve }))),
    jobs,
    stop: () => setPass(undefined),
  };
}

/**
 * End of a test: stop every pass job still registered (a caller that left at its expiry leaves its job running in the background) and wait
 * until it settled, so a leftover job cannot call the next test's hooks. Open the gates first: a pass parked at a gate cannot settle.
 */
export async function drainPassJobs(): Promise<void> {
  const map = (globalThis as Record<symbol, Map<string, SharedView> | undefined>)[SHARED_KEY];
  const jobs = [...(map?.values() ?? [])].flatMap((s) => (s.job ? [s.job] : []));
  for (const j of jobs) j.controller.abort();
  await Promise.race([Promise.all(jobs.map((j) => j.promise)), new Promise((r) => setTimeout(r, 5000).unref())]);
}
