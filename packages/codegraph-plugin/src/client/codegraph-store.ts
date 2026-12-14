/**
 * Module-level stores backing the codegraph surfaces, one per SCOPE (design D9):
 *
 *   - the BINARY store (singleton, host-global): the ladder outcome, Re-probe and the Install action;
 *   - a per-cwd STATUS store (folder-scoped): index facts, the 1s poll while a job runs, and the job triggers.
 *
 * Every consumer of the same scope — settings section, dialog, sidebar row, worktree-card row — observes ONE
 * snapshot and ONE poll loop. After an install the folder stores refetch on their own (they watch the binary
 * store), so every surface converges without a manual reload.
 *
 * See change: add-codegraph-code-plane (tasks 5.3, 6.5); codegraph-project-config-wizard (task 3.2: busy/owned polling).
 */
import type { CodegraphBinaryState, CodegraphJobKind, CodegraphStatus } from "../shared/codegraph-plugin-types.js";
import { CodegraphApiError, fetchCodegraphBinary, fetchCodegraphStatus, installCodegraph, startCodegraphJob } from "./codegraph-api.js";

export const POLL_MS = 1000;
/** A LONG-lived CodeGraph process owns the index: it will not finish soon, so the folder is polled slowly. */
export const LONG_LIVED_POLL_MS = 60_000;
/** Consecutive failed polls tolerated before the error surfaces (a lone transient miss is invisible). */
export const MAX_POLL_MISSES = 3;

type Listener = () => void;

abstract class Store<S> {
  protected snap: S;
  private listeners = new Set<Listener>();
  protected constructor(initial: S) {
    this.snap = initial;
  }
  getSnapshot = (): S => this.snap;
  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    if (this.listeners.size === 1) this.onFirstSubscriber();
    return () => {
      this.listeners.delete(l);
      if (this.listeners.size === 0) this.onLastUnsubscribed();
    };
  };
  protected set(patch: Partial<S>): void {
    this.snap = { ...this.snap, ...patch };
    for (const l of [...this.listeners]) l();
  }
  protected abstract onFirstSubscriber(): void;
  protected abstract onLastUnsubscribed(): void;
}

const errCode = (e: unknown): string => (e instanceof CodegraphApiError ? e.code : e instanceof Error ? e.message : String(e));

// ── GLOBAL: the binary ────────────────────────────────────────────
export interface BinarySnapshot {
  /** `null` until the first probe settles. */
  binary: CodegraphBinaryState | null;
  loading: boolean;
  /** The probe itself failed (transport / server), as a machine code — distinct from `available:false`. */
  error: string | null;
  /** A user-initiated Re-probe is running. */
  probing: boolean;
  installing: boolean;
  installError: { code: string; detail?: string } | null;
  /** The last install succeeded (drives the polite "installed" announcement until the next action). */
  installed: boolean;
}

const EMPTY_BINARY: BinarySnapshot = { binary: null, loading: true, error: null, probing: false, installing: false, installError: null, installed: false };

export class BinaryStore extends Store<BinarySnapshot> {
  private started = false;
  constructor() {
    super(EMPTY_BINARY);
  }
  protected onFirstSubscriber(): void {
    if (!this.started) {
      this.started = true;
      void this.probe(false);
    }
  }
  protected onLastUnsubscribed(): void {}

  private async probe(refresh: boolean): Promise<void> {
    try {
      const binary = await fetchCodegraphBinary({ refresh });
      this.set({ binary, error: null, loading: false, probing: false });
    } catch (e) {
      this.set({ error: errCode(e), loading: false, probing: false });
    }
  }

  /** Re-probe the ladder (the server forgets its cached result first). */
  reprobe = async (): Promise<void> => {
    if (this.snap.probing || this.snap.installing) return;
    this.set({ probing: true, installed: false });
    await this.probe(true);
  };

  /** Run the rung-3 install; on success the re-probed state replaces the snapshot (both surfaces converge). */
  install = async (): Promise<void> => {
    if (this.snap.installing) return;
    this.set({ installing: true, installError: null, installed: false });
    try {
      const { binary } = await installCodegraph();
      this.set({ binary, error: null, installing: false, installed: binary.available });
    } catch (e) {
      this.set({ installing: false, installError: { code: errCode(e), ...(e instanceof CodegraphApiError && e.detail ? { detail: e.detail } : {}) } });
    }
  };
}

let binaryStore: BinaryStore | undefined;
export function getBinaryStore(): BinaryStore {
  binaryStore ??= new BinaryStore();
  return binaryStore;
}

// ── FOLDER: per-worktree status ───────────────────────────────────
export interface StatusSnapshot {
  status: CodegraphStatus | null;
  loading: boolean;
  /** Poll outage, surfaced only after MAX_POLL_MISSES consecutive misses. */
  error: string | null;
  /** `403 cwd-not-allowed` — a refusal, not an error. */
  denied: boolean;
  /** A job-trigger POST is in flight (double-submit window). */
  acting: boolean;
  /** The trigger POST was rejected (no job started), as a machine code. */
  actionError: string | null;
}

export const EMPTY_STATUS_SNAPSHOT: StatusSnapshot = { status: null, loading: true, error: null, denied: false, acting: false, actionError: null };

const isIndexing = (s: CodegraphStatus | null): boolean => s?.indexing === true || s?.index?.rebuildInProgress === true;

/** Next poll delay for a snapshot, or null when nothing is in flight: working/short-lived busy → 1 s, long-lived owner → 60 s. */
function pollDelay(s: CodegraphStatus | null): number | null {
  if (isIndexing(s) || s?.lockHolder?.kind === "short-lived") return POLL_MS;
  return s?.lockHolder?.kind === "long-lived" ? LONG_LIVED_POLL_MS : null;
}

export class StatusStore extends Store<StatusSnapshot> {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private ac: AbortController | null = null;
  private epoch = 0;
  private misses = 0;
  private unwatchBinary: (() => void) | null = null;
  private lastAvailable: boolean | undefined;

  private readonly cwd: string;
  constructor(cwd: string) {
    super(EMPTY_STATUS_SNAPSHOT);
    this.cwd = cwd;
  }

  protected onFirstSubscriber(): void {
    // Converge on a binary change (e.g. an install from the global section) without a reload.
    const bin = getBinaryStore();
    this.lastAvailable = bin.getSnapshot().binary?.available;
    this.unwatchBinary = bin.subscribe(() => {
      const available = bin.getSnapshot().binary?.available;
      if (available === this.lastAvailable) return;
      const first = this.lastAvailable === undefined;
      this.lastAvailable = available;
      if (!first) this.refetch();
    });
    this.refetch();
  }

  protected onLastUnsubscribed(): void {
    this.unwatchBinary?.();
    this.unwatchBinary = null;
    this.stop();
  }

  private stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.ac?.abort();
    this.ac = null;
    this.epoch += 1;
  }

  refetch = (): void => {
    this.stop();
    const epoch = this.epoch;
    const ac = new AbortController();
    this.ac = ac;
    fetchCodegraphStatus(this.cwd, ac.signal).then(
      (status) => {
        if (epoch !== this.epoch) return;
        this.misses = 0;
        this.set({ status, loading: false, error: null, denied: false });
        this.schedule();
      },
      (e: unknown) => {
        if (epoch !== this.epoch || ac.signal.aborted) return;
        if (e instanceof CodegraphApiError && e.code === "cwd-not-allowed") {
          this.set({ denied: true, loading: false, error: null });
          return;
        }
        this.misses += 1;
        if (this.misses >= MAX_POLL_MISSES) {
          this.misses = 0;
          this.set({ error: errCode(e), loading: false });
          return;
        }
        this.schedule(true);
      },
    );
  };

  private schedule(force = false): void {
    const delay = force ? POLL_MS : pollDelay(this.snap.status);
    if (delay === null) return;
    this.timer = setTimeout(this.refetch, delay);
  }

  /**
   * Start init / sync / index. The server answers 202 at once; the poll then follows the running job.
   * Dropped only for our own in-flight job or a rebuild nobody is attributed to: a short-/long-lived holder's rebuild is the
   * `busy`/`owned` state, whose Retry must stay usable (see `deriveRowState`).
   */
  run = async (kind: CodegraphJobKind): Promise<void> => {
    const s = this.snap.status;
    if (this.snap.acting || s?.indexing === true || (!s?.lockHolder && s?.index?.rebuildInProgress === true)) return;
    this.set({ acting: true, actionError: null });
    try {
      await startCodegraphJob(this.cwd, kind);
      this.set({ acting: false });
    } catch (e) {
      this.set({ acting: false, actionError: errCode(e) });
      // A vanished binary is a host fact: re-probe so every surface shows the blocker.
      if (e instanceof CodegraphApiError && e.code === "binary-unavailable") void getBinaryStore().reprobe();
    }
    this.refetch();
  };
}

const statusStores = new Map<string, StatusStore>();
export function getStatusStore(cwd: string): StatusStore {
  let s = statusStores.get(cwd);
  if (!s) {
    s = new StatusStore(cwd);
    statusStores.set(cwd, s);
  }
  return s;
}

/** Test helper: drop every singleton so no snapshot, poll or watcher leaks between tests. */
export function resetCodegraphStores(): void {
  binaryStore = undefined;
  statusStores.clear();
}
