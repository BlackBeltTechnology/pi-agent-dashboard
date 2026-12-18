/**
 * Package queue mirror — the client's read-through view of the SERVER's
 * package queue (install / remove / update / move / reset jobs plus exclusive
 * jobs such as the pi-core update). The server owns ordering, dedupe and
 * cancel; this module owns no FIFO, no dedupe and no 409 retry.
 *
 * State comes from:
 *   - `package_queue_state`  — authoritative running + queued jobs, the open run (`run`) and the
 *     held reload question (`reloadOffer`); the strip and the run banner render from these;
 *   - `package_progress` / `pi_core_update_progress` — the running job's line;
 *   - `package_operation_complete` — terminal success / error / cancelled;
 *   - the pi-core POST response — terminal state for pi-core rows (that route
 *     stays synchronous; its `pi_core_update_complete` frame is ignored here);
 *   - `GET /api/packages/queue` on WS reconnect (`pi-ws-open`).
 *
 * Optimistic state without the race: an enqueue marks its (action, source)
 * `queued` before the POST. Every later frame wins; the 202 only records the
 * `operationId` and never downgrades a state a frame already moved on.
 *
 * Pi-core sources use the `pi-core:<scoped-npm-name>` convention. The server's
 * pi-core job carries `source: "pi-core:<a>,<b>"`; the mirror fans it out to one
 * source per package so each row keeps its own state.
 *
 * See changes: rework-addons-browse-tab (D5), addons-queue-strip-and-result-banners (D4, D7).
 */

import type { PackageQueueJob, ReloadOffer, RunSummary } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { getApiBase } from "../api/api-context.js";
import { t as i18nT } from "../i18n/i18n.js";
import { notificationStack } from "../state/notification-stack.js";

export type PackageScope = "global" | "local";
export type PackageAction = "install" | "remove" | "update" | "move" | "reset";
export type PackageOperationStatus = "idle" | "queued" | "running" | "success" | "error";
type PackageOpKind = "extension" | "pi-core";

/** Source-key prefix for pi-core ops. */
const PI_CORE_SOURCE_PREFIX = "pi-core:";

/** Build the queue source key for a pi-core package's full scoped npm name. */
export function piCoreSource(name: string): string {
  return PI_CORE_SOURCE_PREFIX + name;
}

interface EnqueueRequest {
  source: string;
  action: "install" | "remove" | "update";
  scope: PackageScope;
  cwd?: string;
}

/** The job the server is running now, as the mirror shows it. */
export interface RunningOp {
  operationId: string | null;
  source: string;
  action: PackageAction | null;
  kind: "package" | "exclusive";
  label: string;
  message: string;
}

/** One optimistic entry: enqueued here, not yet (or no longer) in a server frame. */
interface Pending {
  source: string;
  action: PackageAction;
  kind: PackageOpKind;
  operationId?: string;
  /** The POST settled (202 received). A posted entry missing from a frame is gone. */
  posted: boolean;
}

interface SourceOp {
  action: PackageAction;
  status: "queued" | "running" | "success" | "error";
}

interface QueueView {
  running: PackageQueueJob | null;
  queuedCount: number;
  /** The open package run (counts, failures, current job), or `null`. */
  run: RunSummary | null;
  /** The held "Reload all sessions?" question of an ended run, or `null`. */
  reloadOffer: ReloadOffer | null;
}

const SUCCESS_AUTOCLEAR_MS = 3000;

const pendingKey = (action: PackageAction, source: string) => `${action}\u0000${source}`;

/** Every row source a job covers (a pi-core job fans out to one per package). */
function jobSources(job: PackageQueueJob): string[] {
  if (job.kind === "exclusive" && job.source?.startsWith(PI_CORE_SOURCE_PREFIX)) {
    return job.source
      .slice(PI_CORE_SOURCE_PREFIX.length)
      .split(",")
      .filter(Boolean)
      .map(piCoreSource);
  }
  return job.source ? [job.source] : [];
}

class PackageQueue {
  private running: PackageQueueJob | null = null;
  private queued: PackageQueueJob[] = [];
  private pending = new Map<string, Pending>();
  private messageBySource = new Map<string, string>();
  private successBySource = new Map<string, string>();
  private errorBySource = new Map<string, string>();
  /** Action of the last terminal (success/error) op per source; cleared with the sticky state. */
  private lastTerminalAction = new Map<string, PackageAction>();
  private autoClearTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private listeners = new Set<() => void>();
  private completionListeners = new Set<() => void>();
  private run: RunSummary | null = null;
  private reloadOffer: ReloadOffer | null = null;
  /** Bumped on every change; the React hook's snapshot. */
  version = 0;

  constructor() {
    if (typeof window !== "undefined") {
      window.addEventListener("pi-package-event", this.onPackageEvent);
      window.addEventListener("pi-core-event", this.onPiCoreEvent);
      window.addEventListener("pi-ws-open", this.onWsOpen);
    }
  }

  // ── Public API ────────────────────────────────────────────────

  /** Queue an install / remove / update on the server. The row reads `queued` at once. */
  enqueue(req: EnqueueRequest): void {
    this.beginSource(req.source);
    const key = this.begin(req.source, req.action, "extension");
    void this.postPackage(key, req);
  }

  /**
   * Queue a pi-core update for one or more packages (full scoped npm names) as ONE
   * POST. The route is synchronous: its response is the terminal state.
   */
  coreUpdate(names: string[]): void {
    if (names.length === 0) return;
    for (const name of names) {
      this.beginSource(piCoreSource(name));
      this.begin(piCoreSource(name), "update", "pi-core");
    }
    void this.postPiCore(names);
  }

  /**
   * Mark (source, action) queued around a caller-owned POST (move / reset-to-npm).
   * `idOf` returns the job id when the POST was accepted, else nothing (the mark is dropped).
   */
  async trackPost<R>(
    source: string,
    action: PackageAction,
    post: () => Promise<R>,
    idOf: (res: R) => string | undefined,
  ): Promise<R> {
    this.beginSource(source);
    const key = this.begin(source, action, "extension");
    try {
      const res = await post();
      const id = idOf(res);
      if (id) this.markPosted(key, id);
      else this.abandon(key);
      return res;
    } catch (err) {
      this.abandon(key);
      throw err;
    }
  }

  /**
   * Cancel a queued package job by (source, action?). Resolves the job id from the mirror, so a
   * source with two queued jobs is unambiguous. A job that already started is left alone.
   */
  async cancel(source: string, action?: PackageAction): Promise<void> {
    const job = this.queued.find(
      (j) => j.kind === "package" && j.source === source && (action === undefined || j.action === action),
    );
    const id = job?.id ?? this.findPendingId(source, action);
    if (!id) return;
    try {
      const res = await fetch(`${getApiBase()}/api/packages/queue/${encodeURIComponent(id)}`, { method: "DELETE" });
      // 409 running / not_cancellable, 404 unknown: the mirror was stale. Re-read it.
      if (!res.ok) await this.resync();
    } catch {
      /* unknown outcome: the next frame settles it */
    }
  }

  getStateForSource(source: string): PackageOperationStatus {
    if (this.running && jobSources(this.running).includes(source)) return "running";
    if (this.queued.some((j) => jobSources(j).includes(source))) return "queued";
    if (this.hasPending(source)) return "queued";
    if (this.errorBySource.has(source)) return "error";
    if (this.successBySource.has(source)) return "success";
    return "idle";
  }

  getMessageForSource(source: string): string {
    const state = this.getStateForSource(source);
    if (state === "running") return this.messageBySource.get(source) ?? i18nT("status.running", undefined, "Running…");
    if (state === "error") return this.errorBySource.get(source) ?? "";
    if (state === "success") return this.successBySource.get(source) ?? "";
    return "";
  }

  /**
   * Read-only per-source operation: a pending (running/queued) op wins — an `install` over any
   * other action — else the sticky terminal state. `null` when idle.
   */
  getSourceOp(source: string): SourceOp | null {
    const pending: SourceOp[] = [];
    if (this.running && jobSources(this.running).includes(source)) {
      pending.push({ action: this.running.action ?? "update", status: "running" });
    }
    for (const j of this.queued) {
      if (jobSources(j).includes(source)) pending.push({ action: j.action ?? "update", status: "queued" });
    }
    for (const p of this.pending.values()) {
      if (p.source === source) pending.push({ action: p.action, status: "queued" });
    }
    if (pending.length > 0) return pending.find((p) => p.action === "install") ?? pending[0];
    const action = this.lastTerminalAction.get(source);
    if (!action) return null;
    if (this.errorBySource.has(source)) return { action, status: "error" };
    if (this.successBySource.has(source)) return { action, status: "success" };
    return null;
  }

  getRunning(): RunningOp | null {
    const job = this.running;
    if (!job) return null;
    const source = jobSources(job)[0] ?? "";
    return {
      operationId: job.id,
      source,
      action: job.action ?? null,
      kind: job.kind,
      label: job.label,
      message: this.messageBySource.get(source) ?? i18nT("status.running", undefined, "Running…"),
    };
  }

  /** Jobs waiting behind the running one, counting optimistic entries a frame does not list yet. */
  getQueueDepth(): number {
    let extra = 0;
    for (const p of this.pending.values()) {
      if (!this.inServerState(p)) extra++;
    }
    return this.queued.length + extra;
  }

  /** True while any server job (of any kind) holds the running slot. */
  isAnyRunning(): boolean {
    return this.running !== null;
  }

  getView(): QueueView {
    return { running: this.running, queuedCount: this.getQueueDepth(), run: this.run, reloadOffer: this.reloadOffer };
  }

  /**
   * Answer the ended run with its current `endId`: `reload: true` reloads sessions, `false` drops
   * the held reload (also the dismissal of a failure-only run). `409` = the question changed or is
   * gone: re-read state and tell the user only when the run is gone.
   */
  async answerRun(reload: boolean): Promise<void> {
    const endId = this.run?.endId;
    if (!endId) return;
    let res: Response;
    try {
      res = await fetch(`${getApiBase()}/api/packages/queue/reload`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endId, reload }),
      });
    } catch {
      return; // unknown outcome: the next frame / reconnect settles it
    }
    if (res.status !== 409) return;
    await this.resync();
    if (this.run === null) {
      notificationStack.push({
        owner: "package-queue",
        variant: "info",
        text: i18nT("packages.run.noLongerOpen", undefined, "This question is no longer open."),
        durationMs: 3000,
        onDismiss: () => {},
      });
    }
  }

  /** Subscribe to ANY state transition. Returns unsubscribe fn. */
  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  /** Subscribe to per-completion notifications (regardless of source). */
  onAnyCompletion(cb: () => void): () => void {
    this.completionListeners.add(cb);
    return () => {
      this.completionListeners.delete(cb);
    };
  }

  /** Re-read the server queue (WS reconnect). A server restart yields an empty state. */
  async resync(): Promise<void> {
    try {
      const res = await fetch(`${getApiBase()}/api/packages/queue`);
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.success || !body.data) return;
      this.applyState(body.data.running ?? null, Array.isArray(body.data.queued) ? body.data.queued : [], body.data.run ?? null, body.data.reloadOffer ?? null);
    } catch {
      /* offline: the next reconnect retries */
    }
  }

  // ── Test hook ─────────────────────────────────────────────────

  __resetForTests(): void {
    this.running = null;
    this.queued = [];
    this.pending.clear();
    this.messageBySource.clear();
    this.successBySource.clear();
    this.errorBySource.clear();
    this.lastTerminalAction.clear();
    for (const t of this.autoClearTimers.values()) clearTimeout(t);
    this.autoClearTimers.clear();
    this.run = null;
    this.reloadOffer = null;
    this.notify();
  }

  // ── Optimistic entries ────────────────────────────────────────

  /** Fresh enqueue: drop the sticky terminal state of this source. */
  private beginSource(source: string): void {
    this.errorBySource.delete(source);
    this.successBySource.delete(source);
    this.lastTerminalAction.delete(source);
    this.messageBySource.delete(source);
    const timer = this.autoClearTimers.get(source);
    if (timer) {
      clearTimeout(timer);
      this.autoClearTimers.delete(source);
    }
  }

  private begin(source: string, action: PackageAction, kind: PackageOpKind): string {
    const key = pendingKey(action, source);
    this.pending.set(key, { source, action, kind, posted: false });
    this.notify();
    return key;
  }

  /** The 202 only records the id: a frame that already moved the job on wins. */
  private markPosted(key: string, operationId: string): void {
    const p = this.pending.get(key);
    if (!p) return;
    p.operationId = operationId;
    p.posted = true;
    this.notify();
  }

  private abandon(key: string): void {
    if (this.pending.delete(key)) this.notify();
  }

  private hasPending(source: string): boolean {
    for (const p of this.pending.values()) if (p.source === source) return true;
    return false;
  }

  private findPendingId(source: string, action?: PackageAction): string | undefined {
    for (const p of this.pending.values()) {
      if (p.kind === "extension" && p.source === source && (action === undefined || p.action === action)) {
        return p.operationId;
      }
    }
    return undefined;
  }

  private inServerState(p: Pending): boolean {
    const jobs = this.running ? [this.running, ...this.queued] : this.queued;
    return jobs.some((j) => jobSources(j).includes(p.source) && (j.action === undefined || j.action === p.action));
  }

  // ── POSTs ─────────────────────────────────────────────────────

  private async postPackage(key: string, req: EnqueueRequest): Promise<void> {
    let res: Response;
    let body: any;
    try {
      res = await fetch(`${getApiBase()}/api/packages/${req.action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: req.source, scope: req.scope, cwd: req.cwd }),
      });
      body = await res.json().catch(() => ({}));
    } catch (err: any) {
      this.abandon(key);
      this.fail(req.source, req.action, err?.message ?? "Network error");
      return;
    }
    const opId: string | undefined = body?.data?.operationId;
    if (!res.ok || body?.success === false || !opId) {
      this.abandon(key);
      this.fail(req.source, req.action, body?.error ?? (res.ok ? "Server returned no operationId" : `HTTP ${res.status}`));
      return;
    }
    this.markPosted(key, opId);
  }

  /**
   * Pi-core: the POST waits for the job and carries the result. A dropped request (proxy
   * idle cut, restart) is "unknown: refreshing", never an error: versions are re-read.
   */
  private async postPiCore(names: string[]): Promise<void> {
    let res: Response;
    let body: any;
    try {
      res = await fetch(`${getApiBase()}/api/pi-core/update`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ packages: names }),
      });
      body = await res.json().catch(() => ({}));
    } catch {
      for (const name of names) this.pending.delete(pendingKey("update", piCoreSource(name)));
      this.notify();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("pi-core-event", { detail: { type: "pi_core_refresh_needed" } }));
      }
      return;
    }

    for (const name of names) this.pending.delete(pendingKey("update", piCoreSource(name)));

    if (!res.ok || body?.success === false) {
      const message = body?.error ?? `HTTP ${res.status}`;
      for (const name of names) this.fail(piCoreSource(name), "update", message, false);
      this.finish(false);
      return;
    }

    const results = body?.data?.results;
    let anySuccess = false;
    for (const name of names) {
      const source = piCoreSource(name);
      if (Array.isArray(results) && results.length === 0) {
        // Nothing updatable resolved: not a failure.
        this.succeed(source, "update", "Already up to date");
        anySuccess = true;
        continue;
      }
      const result = Array.isArray(results)
        ? (results.find((r: any) => r?.name === name) ?? (names.length === 1 ? results[0] : undefined))
        : undefined;
      if (result?.success) {
        this.succeed(source, "update", "Update complete");
        anySuccess = true;
      } else {
        // The server's message verbatim: package-manager failures arrive here as HTTP 200 + success:false.
        this.fail(source, "update", result?.error ?? `Update failed for ${name}`, false);
      }
    }
    this.finish(anySuccess);
  }

  // ── Terminal states ───────────────────────────────────────────

  private succeed(source: string, action: PackageAction, message: string): void {
    this.lastTerminalAction.set(source, action);
    this.errorBySource.delete(source);
    this.successBySource.set(source, message);
    this.messageBySource.delete(source);
    const timer = setTimeout(() => {
      this.successBySource.delete(source);
      if (!this.errorBySource.has(source)) this.lastTerminalAction.delete(source);
      this.autoClearTimers.delete(source);
      this.notify();
    }, SUCCESS_AUTOCLEAR_MS);
    const prev = this.autoClearTimers.get(source);
    if (prev) clearTimeout(prev);
    this.autoClearTimers.set(source, timer);
  }

  private fail(source: string, action: PackageAction, message: string, notify = true): void {
    this.lastTerminalAction.set(source, action);
    this.successBySource.delete(source);
    this.errorBySource.set(source, message);
    this.messageBySource.delete(source);
    if (notify) this.notify();
  }

  /** After a terminal change: tell completion listeners (installed-list refresh) and re-render. */
  private finish(success: boolean): void {
    this.notify();
    if (!success) return;
    for (const cb of this.completionListeners) {
      try {
        cb();
      } catch {
        /* ignore */
      }
    }
  }

  // ── Frames ────────────────────────────────────────────────────

  private applyState(
    running: PackageQueueJob | null,
    queued: PackageQueueJob[],
    run: RunSummary | null = null,
    reloadOffer: ReloadOffer | null = null,
  ): void {
    this.running = running;
    this.queued = queued;
    this.run = run;
    this.reloadOffer = reloadOffer;
    // A frame wins over optimistic marks. Package marks the frame lists are mirrored by the
    // frame itself; posted marks it does not list are finished or lost. Pi-core marks live
    // until their POST settles.
    for (const [key, p] of this.pending) {
      if (p.kind !== "extension") continue;
      if (this.inServerState(p) || p.posted) this.pending.delete(key);
    }
    this.notify();
  }

  private onPackageEvent = (e: Event) => {
    const msg = (e as CustomEvent).detail;
    if (!msg || typeof msg !== "object") return;
    switch (msg.type) {
      case "package_queue_state":
        this.applyState(msg.running ?? null, Array.isArray(msg.queued) ? msg.queued : [], msg.run ?? null, msg.reloadOffer ?? null);
        return;
      case "package_progress": {
        // { type, operationId, event: { source, action, type, message } }
        const source =
          this.running && msg.operationId === this.running.id
            ? (jobSources(this.running)[0] ?? msg.event?.source)
            : msg.event?.source;
        if (typeof source !== "string") return;
        this.messageBySource.set(source, msg.event?.message ?? `${msg.event?.action}: ${msg.event?.type}`);
        this.notify();
        return;
      }
      case "package_operation_complete":
        this.onComplete(msg);
        return;
    }
  };

  private onComplete(msg: any): void {
    const source: string | undefined = msg.source;
    if (typeof source !== "string") return;
    for (const [key, p] of this.pending) {
      if (p.kind === "extension" && ((p.source === source && p.action === msg.action) || p.operationId === msg.operationId)) {
        this.pending.delete(key);
      }
    }
    if (msg.cancelled) {
      this.beginSource(source);
      this.notify();
      return;
    }
    if (msg.success) {
      this.succeed(source, msg.action, `${msg.action} complete`);
      this.finish(true);
    } else {
      this.fail(source, msg.action, msg.error ?? "Operation failed", false);
      this.finish(false);
    }
  }

  /**
   * `pi-core-event` channel: only progress. `pi_core_update_complete` is ignored: the POST
   * response carries the result (the frame can arrive before it).
   */
  private onPiCoreEvent = (e: Event) => {
    const msg = (e as CustomEvent).detail;
    if (!msg || typeof msg !== "object") return;
    if (msg.type !== "pi_core_update_progress" || typeof msg.name !== "string") return;
    this.messageBySource.set(piCoreSource(msg.name), msg.message ?? `${msg.name}: ${msg.phase}`);
    this.notify();
  };

  private onWsOpen = () => {
    void this.resync();
  };

  private notify(): void {
    this.version++;
    for (const cb of this.listeners) {
      try {
        cb();
      } catch {
        /* ignore */
      }
    }
  }
}

export const packageQueue = new PackageQueue();
