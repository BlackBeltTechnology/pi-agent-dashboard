/**
 * Thin adapter around pi's DefaultPackageManager.
 * Serializes operations through a FIFO `PackageJobQueue` (one at a time,
 * package jobs + exclusive jobs), forwards progress events, and fires ONE
 * session reload per drained queue (see change: rework-addons-browse-tab).
 *
 * Pi module resolution is delegated to the shared `ToolRegistry`
 * (`resolveModule("pi-coding-agent")`). All strategy chains, caching,
 * and diagnostic trails live there — see change: consolidate-tool-resolution.
 */

import * as crypto from "node:crypto";
import * as os from "node:os";
import * as path from "node:path";
import { normalizeEnvPathKey } from "@blackbelt-technology/pi-dashboard-shared/platform/env-path-key.js";
import {
  type ResolvedRuntime,
  resolvedFamilyEntries,
} from "@blackbelt-technology/pi-dashboard-shared/platform/spawn-runtime.js";
import {
  getDefaultSubprocessAdapter,
  type SubprocessAdapter,
} from "@blackbelt-technology/pi-dashboard-shared/platform/subprocess-adapter.js";
import {
  getDefaultRegistry,
  ModuleResolutionError,
  type Resolution,
  type ToolRegistry,
} from "@blackbelt-technology/pi-dashboard-shared/tool-registry/index.js";
import type {
  FailedJob,
  ReloadOffer,
  RunJobAction,
  RunSummary,
} from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { currentSpawnRuntime, resolveLiveSpawnRuntime } from "../runtime-resolution.js";
import { computeIdentity, parseSourceKind } from "./package-source-helpers.js";

/**
 * Shared-tree family routing — install/load coherence (change
 * unify-pi-runtime-identity, task 3.3): extension-tree mutations the
 * dashboard performs through this package manager (recommended-extension
 * installs and their npm queries, e.g. `npm install -g` / `npm root -g`)
 * SHALL use the SAME node/npm family the ladder resolved for pi spawns, so
 * `~/.pi/agent/npm/node_modules` is always built by the runtime that will
 * load it (spec managed-node-runtime scenario "Extension install uses the
 * resolved family"). Dashboard-tooling resolution chains are deliberately
 * untouched — this routing applies only at this subprocess seam.
 *
 * Returns the family argv for `npm`/`npx` commands (a `.js` entry spawns as
 * `[<nodeEntry>, <entry>]`; a shim fallback spawns directly), or null when
 * the command is not a family member — the caller then falls back to the
 * registry executor chain. Exported for unit tests.
 * See change: unify-pi-runtime-identity (design D3, test-plan E13).
 */
export function resolvedSharedTreeFamilyArgv(
  command: string,
  args: readonly string[],
  rt?: ResolvedRuntime | null,
): string[] | null {
  if (command !== "npm" && command !== "npx") return null;
  const resolved =
    rt !== undefined ? rt : (currentSpawnRuntime() ?? resolveLiveSpawnRuntime());
  if (!resolved) return null;
  const entries = resolvedFamilyEntries(resolved);
  const entry = command === "npm" ? entries.npmEntry : entries.npxEntry;
  if (!entry) return null;
  return /\.js$/i.test(entry) ? [entries.nodeEntry, entry, ...args] : [entry, ...args];
}

/**
 * Resolve a command name through the tool registry's executor API.
 * If the name is registered (e.g. "npm", "openspec", "pi"), returns
 * the full executor argv — on Windows this is `[node.exe, <script>.js]`
 * bypassing .cmd shims. Otherwise returns `[command, ...args]` verbatim
 * so callers fall through to buildSafeArgv's generic handling.
 *
 * npm/npx go through the ladder-resolved family first (see
 * `resolvedSharedTreeFamilyArgv`); the registry chain remains the
 * fallback for every other command.
 *
 * See change: consolidate-windows-spawn-and-platform-handlers,
 *             unify-pi-runtime-identity (task 3.3).
 */
function resolveViaRegistry(
  registry: ToolRegistry,
  command: string,
  args: readonly string[],
): string[] {
  const family = resolvedSharedTreeFamilyArgv(command, args);
  if (family) return family;
  if (registry.has(command)) {
    const exec = registry.resolveExecutor(command);
    if (exec.ok && exec.argv.length > 0) {
      return [...exec.argv, ...args];
    }
  }
  return [command, ...args];
}

/**
 * Subclass of pi's `DefaultPackageManager` that routes every subprocess
 * through our OS-aware `SubprocessAdapter`. Pi's upstream implementation
 * spawns with `shell: process.platform === "win32"` and no `windowsHide`,
 * which on Windows triggers Node issue #21825 — flashing cmd console
 * every time pi shells out to npm / git / etc.
 *
 * This class overrides the three spawn methods pi exposes on its own
 * class (`spawnCommand`, `spawnCaptureCommand`, `runCommandSync`) and
 * delegates them to the adapter. Other methods inherit unchanged;
 * pi's internal `runCommand` / `runCommandCapture` call the overridden
 * methods via `this.spawnCommand(...)` so they pick up the safe
 * behaviour automatically.
 *
 * Constructor factory takes the base `DefaultPackageManager` class as
 * input so we can extend it dynamically at runtime (pi is loaded via
 * the tool registry's `resolveModule`, not a static import).
 *
 * See change: consolidate-windows-spawn-and-platform-handlers.
 * Exported for unit tests (env overlay; see change:
 * fix-windows-path-env-key-casing).
 */
export function createSafePackageManagerClass(
  BaseClass: new (...args: any[]) => any,
  adapter: SubprocessAdapter,
  registry: ToolRegistry,
): new (...args: any[]) => any {
  return class SafePackageManager extends BaseClass {
    // `spawnCommand` — used by pi for fire-and-forget installs where
    // stdout/stderr are inherited (or piped for capture). Returns the
    // live ChildProcess.
    //
    // Registry resolution: `command` arrives as "npm" / "git" etc.
    // For registered executor tools this becomes `[node.exe, cli.js]`
    // on Windows, bypassing .cmd entirely.
    spawnCommand(command: string, args: readonly string[], options?: { cwd?: string; env?: NodeJS.ProcessEnv }) {
      const [cmd, ...finalArgs] = resolveViaRegistry(registry, command, args);
      return adapter.spawn(cmd, finalArgs, {
        cwd: options?.cwd,
        stdio: "inherit",
      });
    }

    // `spawnCaptureCommand` — used by pi when it wants to read stdout /
    // stderr programmatically (e.g. `npm root -g`, `npm view <pkg>`).
    spawnCaptureCommand(command: string, args: readonly string[], options?: { cwd?: string; env?: NodeJS.ProcessEnv }) {
      const [cmd, ...finalArgs] = resolveViaRegistry(registry, command, args);
      return adapter.spawn(cmd, finalArgs, {
        cwd: options?.cwd,
        stdio: ["ignore", "pipe", "pipe"],
        // Normalize both sides' PATH key (win32) so a caller PATH in any
        // casing replaces the inherited one. See change:
        // fix-windows-path-env-key-casing.
        env: options?.env
          ? { ...normalizeEnvPathKey({ ...process.env }), ...normalizeEnvPathKey(options.env) }
          : process.env,
      });
    }

    // `runCommandSync` — used for quick synchronous checks.
    runCommandSync(command: string, args: readonly string[]) {
      const [cmd, ...finalArgs] = resolveViaRegistry(registry, command, args);
      const result = adapter.spawnSync<string>(cmd, finalArgs, {
        stdio: ["ignore", "pipe", "pipe"],
        encoding: "utf-8",
      });
      if (result.status !== 0) {
        const stderr = typeof result.stderr === "string" ? result.stderr : String(result.stderr ?? "");
        const stdout = typeof result.stdout === "string" ? result.stdout : String(result.stdout ?? "");
        throw new Error(`Failed to run ${command} ${args.join(" ")}: ${stderr || stdout}`);
      }
      const stdout = typeof result.stdout === "string" ? result.stdout : String(result.stdout ?? "");
      return stdout.trim();
    }
  };
}

interface ProgressEvent {
  type: "start" | "progress" | "complete" | "error";
  action: "install" | "remove" | "update" | "clone" | "pull";
  source: string;
  message?: string;
}

/** Pi-coding-agent's public surface, as consumed by this wrapper. */
interface PiModule {
  DefaultPackageManager: any;
  SettingsManager: any;
}

/**
 * Resolve pi's package-manager API via the ToolRegistry. Surface the
 * diagnostic trail on failure so callers (routes) can show the real
 * reason instead of a generic "not installed" message.
 */
async function loadPiPackageManager(registry: ToolRegistry = getDefaultRegistry()): Promise<PiModule> {
  let module: PiModule;
  try {
    ({ module } = await registry.resolveModule<PiModule>("pi-coding-agent"));
  } catch (err) {
    // Keep the ModuleResolutionError (instanceof + .resolution trail) but
    // lead with the install hint. See change: drop-mariozechner-pi-fork.
    if (err instanceof ModuleResolutionError) {
      err.message =
        "pi-coding-agent is not installed. Install it with `npm i -g @earendil-works/pi-coding-agent`.\n" +
        err.message;
    }
    throw err;
  }
  if (!module.DefaultPackageManager) {
    throw new Error(
      "pi-coding-agent resolved but does not export DefaultPackageManager (unexpected package version)",
    );
  }
  return module;
}

/** Re-export so route handlers can `instanceof`-check for the rich error. */

export type PackageScope = "global" | "local";
type PackageAction = "install" | "remove" | "update" | "move" | "reset";

export interface OperationRequest {
  action: "install" | "remove" | "update";
  source: string;
  scope: PackageScope;
  cwd?: string;
}

/**
 * Pi `packages[]` entry. Either a bare source string or an object with
 * filter keys (`extensions`/`skills`/`prompts`/`themes`). See pi's
 * `docs/packages.md` “Package Filtering” section.
 */
export type PackageEntry = string | { source: string; [k: string]: unknown };

/**
 * Reset-to-npm operation request. Install `publishedSource` (`npm:<name>`)
 * FIRST, then remove the local/git `source` entry — both in the same scope.
 * See change: reset-override-to-npm.
 */
export interface ResetRequest {
	/** The local/git `packages[]` entry to drop after a successful install. */
	source: string;
	/** The canonical published spec to install (`npm:<name>` or git URL). */
	publishedSource: string;
	scope: PackageScope;
	/** Required when scope is local. */
	cwd?: string;
}

/** Move operation request. See change: unify-package-management-ui. */
export interface MoveRequest {
  /** Full origin entry (string or filter object) — passed verbatim from the route. */
  entry: PackageEntry;
  fromScope: PackageScope;
  fromCwd?: string;
  toScope: PackageScope;
  toCwd?: string;
}

export interface OperationResult {
  operationId: string;
  /** `move` for composite move ops; `install`/`remove`/`update` otherwise. */
  action: PackageAction;
  /** When `action === "move"`, this is the destination scope. */
  scope: PackageScope;
  source: string;
  success: boolean;
  error?: string;
  /** Set on `action === "move"` only; ties together emitted events. */
  moveId?: string;
  /** Set on `action === "move"` when install succeeded but remove failed. */
  partialSuccess?: {
    installed: boolean;
    removed: boolean;
    removeError?: string;
  };
  /** On failure: full resolution trail if pi couldn't be loaded. */
  diagnostics?: Resolution;
  /** Machine-readable failure code (e.g. `already_at_destination`). */
  code?: string;
  /** Set when a queued package job was cancelled before it ran. */
  cancelled?: boolean;
}

/** Returned by `run` / `move` / `reset`: the job id and its place in the queue. */
export interface EnqueueResult {
  operationId: string;
  /** Jobs ahead of this one (running job included). 0 = starts at once. */
  position: number;
  /** Set when an identical queued/running job already existed (its id is returned). */
  deduped?: true;
}

export interface QueueJobInfo {
  id: string;
  kind: "package" | "exclusive";
  action?: PackageAction;
  source?: string;
  label: string;
  position: number;
}

export interface QueueState {
  running: QueueJobInfo | null;
  queued: QueueJobInfo[];
  /** Counted-job busy period; `null` when none is open. */
  run: RunSummary | null;
  /** Held reload question; set only while the run has ended with a success. */
  reloadOffer: ReloadOffer | null;
}

/** Result of `answerReload`: both conflict codes map to HTTP 409. */
export type AnswerReloadResult =
  | { ok: true; /** Resolves when the accepted reload finished dispatching. */ dispatched: Promise<void> }
  | { ok: false; code: "stale" | "no_offer" };

/** Drained summary: package fan-out counts plus pi-core respawns. */
export type DrainedSummary = ReloadSummary & { respawned: number };

export type CancelResult = { ok: true } | { ok: false; code: "running" | "not_cancellable" | "not_found" };

export interface ReloadSummary {
  reloaded: number;
  deferred: number;
  failed: number;
}

export interface ExclusiveOptions {
  label?: string;
  /** e.g. `pi-core:<name>` — shown in the queue mirror. */
  source?: string;
  /** Jobs with the same key join the queued/running one instead of running twice. */
  key?: string;
  /** Aborting while the job is still queued drops this caller. */
  signal?: AbortSignal;
  /** Counts toward the run (see RunSummary). Only `pi-core` updates are counted exclusive jobs. */
  counted?: "pi-core";
  /** Maps the job's result to its run outcome; a rejected job is always `failed`. */
  outcome?: (result: any) => "succeeded" | "failed";
}

interface Waiter {
  resolve: (v: any) => void;
  reject: (e: unknown) => void;
  signal?: AbortSignal;
  onAbort?: () => void;
}

interface QueueJob {
  id: string;
  kind: "package" | "exclusive";
  action?: PackageAction;
  source?: string;
  label: string;
  dedupeKey?: string;
  key?: string;
  /** Package jobs resolve to success; exclusive jobs to fn's value. */
  exec: () => Promise<any>;
  /** Package jobs: the result emitted when cancelled while queued. */
  cancelResult?: OperationResult;
  /** Run action when this job counts toward a run. */
  counted?: RunJobAction;
  /** Display name in the run summary (strip, failed list). */
  runLabel?: string;
  outcome?: (result: any) => "succeeded" | "failed";
  waiters: Waiter[];
}

/** Mutable run accounting behind `RunSummary` / `ReloadOffer`. */
interface RunState {
  id: string;
  phase: "running" | "ended";
  endId: string | null;
  total: number;
  succeeded: number;
  succeededActions: Set<RunJobAction>;
  failed: FailedJob[];
  failedCount: number;
  offer: ReloadOffer | null;
}

const RUN_END_DEBOUNCE_MS = 1000;
const MAX_FAILED_JOBS = 50;

/** Short display name for a package source ("npm:@a/b@1.2.3" → "@a/b"). Exported for tests. */
export function displayLabel(source: string): string {
  let s = source.replace(/^(npm|git|https?):(\/\/)?/, "");
  // Trailing separators trimmed by a scan, not a `[\\/]+$` regex: that is polynomial on user-supplied sources (CodeQL js/polynomial-redos).
  s = s.replace(/\.git$/, "");
  let end = s.length;
  while (end > 0 && (s[end - 1] === "/" || s[end - 1] === "\\")) end--;
  s = s.slice(0, end);
  if (/[\\/]/.test(s) && !s.startsWith("@")) s = s.split(/[\\/]/).pop() ?? s;
  const at = s.lastIndexOf("@");
  return at > 0 ? s.slice(0, at) : s;
}

export type ProgressListener = (operationId: string, event: ProgressEvent, moveId?: string) => void;
export type CompleteListener = (result: OperationResult) => void;

const AGENT_DIR = path.join(os.homedir(), ".pi", "agent");

export class PackageManagerWrapper {
  /** FIFO queue: one job runs at a time; package and exclusive jobs share it. */
  private running: QueueJob | null = null;
  private readonly jobs: QueueJob[] = [];
  /** Open run (counted-job busy period); in memory only. */
  private run_: RunState | null = null;
  private runEndTimer: ReturnType<typeof setTimeout> | undefined;
  /** Ids of jobs whose completion reported `partialSuccess` (counted as failed). */
  private readonly partialJobs = new Set<string>();
  /** Sessions respawned by a pi-core swap since the last successful package job. */
  private readonly respawnedBySwap = new Set<string>();
  private onProgress: ProgressListener | undefined;
  private onComplete: CompleteListener | undefined;
  private onQueueChange: ((state: QueueState) => void) | undefined;
  /** Package fan-out; reachable only from `answerReload`. */
  private reloadSessions: ((skip: ReadonlySet<string>) => Promise<ReloadSummary | void>) | undefined;
  /** Called (not awaited) after a successful operation, AFTER the complete listener. */
  private requestLoad: ((operationId: string) => void) | undefined;
  private onDrained: ((summary: DrainedSummary) => void) | undefined;
  /** pi-core runtime-swap respawn; resolves to the respawned session ids. */
  private respawnSessions: (() => Promise<string[]>) | undefined;
  private readonly registry: ToolRegistry;

  constructor(registry: ToolRegistry = getDefaultRegistry()) {
    this.registry = registry;
  }

  setProgressListener(listener: ProgressListener | undefined) {
    this.onProgress = listener;
  }

  setCompleteListener(listener: CompleteListener | undefined) {
    this.onComplete = listener;
  }

  /** Fired on every enqueue, start, finish and cancel. */
  setQueueListener(listener: ((state: QueueState) => void) | undefined) {
    this.onQueueChange = listener;
  }

  setReloadSessions(fn: ((skip: ReadonlySet<string>) => Promise<ReloadSummary | void>) | undefined) {
    this.reloadSessions = fn;
  }

  /** pi-core runtime swap: respawn every headless session, return the respawned ids. */
  setRespawnSessions(fn: (() => Promise<string[]>) | undefined) {
    this.respawnSessions = fn;
  }

  /** Fired with the summary once an accepted reload settles. */
  setDrainedListener(fn: ((summary: DrainedSummary) => void) | undefined) {
    this.onDrained = fn;
  }

  /**
   * Request a global package provider load after every successful install /
   * remove / update / move (incl. partial success) / reset. Fired after
   * `package_operation_complete`, never awaited, so it never delays it.
   * See change: package-registered-provider-loading.
   */
  setLoadRequester(fn: ((operationId: string) => void) | undefined) {
    this.requestLoad = fn;
  }

  /** Emit the one completion event, then (on success) request a provider load. */
  private complete(result: OperationResult): void {
    if (result.partialSuccess) this.partialJobs.add(result.operationId);
    this.onComplete?.(result);
    if (!result.success || !this.requestLoad) return;
    try {
      this.requestLoad(result.operationId);
    } catch (err) {
      console.error("[package-manager] package provider load request failed:", err);
    }
  }

  /** True while any job runs or waits. */
  isBusy(): boolean {
    return this.running !== null || this.jobs.length > 0;
  }

  /**
   * A pi-core runtime swap reports the sessions it successfully respawned.
   * They already run current packages, so the next drain skips them unless a
   * package job succeeds after the swap.
   */
  noteRespawned(sessionIds: Iterable<string>): void {
    for (const id of sessionIds) this.respawnedBySwap.add(id);
  }

  queueState(): QueueState {
    const ahead = this.running ? 1 : 0;
    return {
      running: this.running ? this.info(this.running, 0) : null,
      queued: this.jobs.map((j, i) => this.info(j, i + ahead)),
      run: this.runSummary(),
      reloadOffer: this.run_?.offer ? { ...this.run_.offer } : null,
    };
  }

  private runSummary(): RunSummary | null {
    const r = this.run_;
    if (!r) return null;
    const cur = this.running?.counted ? this.running : null;
    return {
      id: r.id,
      phase: r.phase,
      endId: r.endId,
      total: r.total,
      finished: r.succeeded + r.failedCount,
      succeeded: r.succeeded,
      succeededActions: [...r.succeededActions],
      failed: r.failed.map((f) => ({ ...f })),
      failedCount: r.failedCount,
      current: cur && cur.counted ? { label: cur.runLabel ?? cur.label, action: cur.counted } : null,
    };
  }

  private hasCountedJob(): boolean {
    return (this.running?.counted !== undefined) || this.jobs.some((j) => j.counted !== undefined);
  }

  /** A counted job was enqueued: start / continue / re-open the run. */
  private onCountedEnqueue(): void {
    if (this.runEndTimer) {
      clearTimeout(this.runEndTimer);
      this.runEndTimer = undefined;
    }
    let r = this.run_;
    if (!r) {
      r = {
        id: crypto.randomUUID(), phase: "running", endId: null, total: 0, succeeded: 0,
        succeededActions: new Set(), failed: [], failedCount: 0, offer: null,
      };
      this.run_ = r;
    } else if (r.phase === "ended") {
      if (r.offer) console.log(`[package-queue] reload offer withdrawn run=${r.id}`);
      r.phase = "running";
      r.endId = null;
      r.offer = null;
    }
    r.total++;
  }

  /** Schedule the 1 s end-of-run debounce once no counted job runs or waits. */
  private checkRunEnd(): void {
    const r = this.run_;
    if (!r || r.phase !== "running" || this.runEndTimer || this.hasCountedJob()) return;
    this.runEndTimer = setTimeout(() => {
      this.runEndTimer = undefined;
      this.endRun();
    }, RUN_END_DEBOUNCE_MS);
    this.runEndTimer.unref?.();
  }

  private endRun(): void {
    const r = this.run_;
    if (!r || r.phase !== "running" || this.hasCountedJob()) return;
    if (r.succeeded === 0 && r.failedCount === 0) {
      this.run_ = null; // all cancelled: close silently
      this.emitQueue();
      return;
    }
    r.phase = "ended";
    r.endId = crypto.randomUUID();
    if (r.succeeded > 0) {
      r.offer = {
        endId: r.endId,
        packages: [...r.succeededActions].some((a) => a !== "pi-core"),
        piCore: r.succeededActions.has("pi-core"),
      };
      console.log(`[package-queue] reload offer opened run=${r.id} end=${r.endId} packages=${r.offer.packages} piCore=${r.offer.piCore}`);
    }
    this.emitQueue();
  }

  /** A counted job left the queue without running. */
  private onCountedCancelled(job: QueueJob): void {
    if (job.counted && this.run_) this.run_.total = Math.max(0, this.run_.total - 1);
    this.checkRunEnd();
  }

  private onCountedFinished(job: QueueJob, resolved: boolean, value: unknown): void {
    const r = this.run_;
    const partial = this.partialJobs.delete(job.id);
    if (!job.counted || !r) return;
    let ok: boolean;
    if (!resolved) ok = false;
    else if (job.kind === "package") ok = value === true && !partial;
    else ok = (job.outcome ? job.outcome(value) : "succeeded") === "succeeded";
    if (ok) {
      r.succeeded++;
      r.succeededActions.add(job.counted);
    } else {
      r.failedCount++;
      r.failed.push({ id: job.id, label: job.runLabel ?? job.label, ...(job.source ? { source: job.source } : {}), action: job.counted });
      if (r.failed.length > MAX_FAILED_JOBS) r.failed.shift();
    }
  }

  /**
   * Answer the held reload question. The current `endId` closes the run; on
   * `reload` the pi-core respawn runs first, then the package fan-out skipping
   * respawned ids plus the swap set copied now. Stale id / no offer → conflict.
   */
  answerReload(endId: string, reload: boolean): AnswerReloadResult {
    const r = this.run_;
    if (!r || r.phase !== "ended" || r.endId !== endId) return { ok: false, code: "stale" };
    if (reload && !r.offer) return { ok: false, code: "no_offer" };
    const offer = r.offer;
    const skip = new Set(this.respawnedBySwap);
    this.run_ = null;
    console.log(`[package-queue] run closed run=${r.id} end=${endId} reload=${reload}`);
    this.emitQueue();
    if (!reload || !offer) return { ok: true, dispatched: Promise.resolve() };
    this.respawnedBySwap.clear();
    return { ok: true, dispatched: this.dispatchReload(offer, skip) };
  }

  private async dispatchReload(offer: ReloadOffer, skip: Set<string>): Promise<void> {
    let respawned = 0;
    let summary: ReloadSummary = { reloaded: 0, deferred: 0, failed: 0 };
    try {
      if (offer.piCore && this.respawnSessions) {
        const ids = await this.respawnSessions();
        respawned = ids.length;
        for (const id of ids) skip.add(id);
      }
    } catch (err) {
      console.error("[package-manager] pi-core respawn failed:", err);
    }
    try {
      if (offer.packages && this.reloadSessions) {
        console.log(`[package-queue] reload skip=${skip.size}`);
        summary = (await this.reloadSessions(skip)) ?? summary;
        console.log(`[package-queue] reload reloaded=${summary.reloaded} deferred=${summary.deferred} failed=${summary.failed}`);
      }
    } catch (err) {
      console.error("[package-manager] session reload failed:", err);
    }
    try {
      this.onDrained?.({ ...summary, respawned });
    } catch (err) {
      console.error("[package-queue] drained listener error:", err);
    }
  }

  private info(job: QueueJob, position: number): QueueJobInfo {
    return {
      id: job.id,
      kind: job.kind,
      ...(job.action ? { action: job.action } : {}),
      ...(job.source ? { source: job.source } : {}),
      label: job.label,
      position,
    };
  }

  private logQueue(event: string, job: QueueJob, position: number): void {
    console.log(`[package-queue] ${event} id=${job.id} kind=${job.kind} source=${job.source ?? job.label} position=${position}`);
  }

  private emitQueue(): void {
    try {
      this.onQueueChange?.(this.queueState());
    } catch (err) {
      console.error("[package-queue] queue listener error:", err);
    }
  }

  private findJob(pred: (j: QueueJob) => boolean): QueueJob | undefined {
    if (this.running && pred(this.running)) return this.running;
    return this.jobs.find(pred);
  }

  private positionOf(job: QueueJob): number {
    if (job === this.running) return 0;
    return this.jobs.indexOf(job) + (this.running ? 1 : 0);
  }

  /** Enqueue a package job (deduped by identity) and return at once. */
  private enqueuePackage(job: QueueJob): EnqueueResult {
    const existing = job.dedupeKey ? this.findJob((j) => j.dedupeKey === job.dedupeKey) : undefined;
    if (existing) {
      const position = this.positionOf(existing);
      this.logQueue("dedupe", existing, position);
      return { operationId: existing.id, position, deduped: true };
    }
    const position = (this.running ? 1 : 0) + this.jobs.length;
    this.jobs.push(job);
    this.logQueue("enqueue", job, position);
    if (job.counted) this.onCountedEnqueue();
    this.emitQueue();
    this.pump();
    return { operationId: job.id, position };
  }

  private pump(): void {
    if (this.running) return;
    const job = this.jobs.shift();
    if (!job) return;
    this.running = job;
    this.logQueue("start", job, 0);
    this.emitQueue();
    let p: Promise<any>;
    try {
      p = Promise.resolve(job.exec());
    } catch (err) {
      p = Promise.reject(err);
    }
    p.then(
      (value) => this.finish(job, true, value),
      (err) => this.finish(job, false, err),
    );
  }

  private finish(job: QueueJob, resolved: boolean, value: unknown): void {
    this.logQueue("finish", job, 0);
    this.running = null;
    if (job.kind === "package" && resolved && value === true) {
      this.respawnedBySwap.clear();
    }
    this.onCountedFinished(job, resolved, value);
    for (const w of job.waiters) {
      if (w.signal && w.onAbort) w.signal.removeEventListener("abort", w.onAbort);
      if (resolved) w.resolve(value);
      else w.reject(value);
    }
    this.emitQueue();
    this.pump();
    this.checkRunEnd();
  }

  /**
   * Run an arbitrary async operation as an exclusive queue job (FIFO with
   * package jobs). Resolves when `fn` finishes. Never cancellable; deduped
   * only when `opts.key` matches a queued/running job, which it then joins.
   */
  runExclusive<T>(fn: () => Promise<T>, opts: ExclusiveOptions = {}): Promise<T> {
    const { label = "exclusive", source, key, signal, counted, outcome } = opts;
    let job = key ? this.findJob((j) => j.key === key) : undefined;
    const joined = job !== undefined;
    if (!job) {
      job = {
        id: crypto.randomUUID(), kind: "exclusive", label, source, key, exec: fn, waiters: [],
        ...(counted ? { counted: "pi-core" as const, runLabel: "pi", outcome } : {}),
      };
      const position = (this.running ? 1 : 0) + this.jobs.length;
      this.jobs.push(job);
      this.logQueue("enqueue", job, position);
      if (job.counted) this.onCountedEnqueue();
    } else {
      this.logQueue("dedupe", job, this.positionOf(job));
    }
    const target = job;
    const promise = new Promise<T>((resolve, reject) => {
      const waiter: Waiter = { resolve, reject, signal };
      if (signal) {
        waiter.onAbort = () => this.dropWaiter(target, waiter);
        if (signal.aborted) {
          queueMicrotask(() => waiter.onAbort?.());
        } else {
          signal.addEventListener("abort", waiter.onAbort, { once: true });
        }
      }
      target.waiters.push(waiter);
    });
    if (!joined) {
      this.emitQueue();
      this.pump();
    }
    return promise;
  }

  /** A caller gave up. Only effective while the job is still queued. */
  private dropWaiter(job: QueueJob, waiter: Waiter): void {
    if (job === this.running) return;
    const idx = job.waiters.indexOf(waiter);
    if (idx < 0) return;
    job.waiters.splice(idx, 1);
    waiter.reject(new Error("Request aborted while queued"));
    if (job.waiters.length > 0) return;
    const qi = this.jobs.indexOf(job);
    if (qi < 0) return;
    this.jobs.splice(qi, 1);
    this.logQueue("cancel", job, qi + (this.running ? 1 : 0));
    this.onCountedCancelled(job);
    this.emitQueue();
  }

  /**
   * Cancel a queued package job. Running jobs answer `running`, exclusive
   * jobs `not_cancellable`, unknown ids `not_found`.
   */
  cancel(id: string): CancelResult {
    if (this.running?.id === id) return { ok: false, code: "running" };
    const idx = this.jobs.findIndex((j) => j.id === id);
    if (idx < 0) return { ok: false, code: "not_found" };
    const job = this.jobs[idx];
    if (job.kind !== "package") return { ok: false, code: "not_cancellable" };
    this.jobs.splice(idx, 1);
    this.logQueue("cancel", job, idx + (this.running ? 1 : 0));
    if (job.cancelResult) this.complete({ ...job.cancelResult, success: false, cancelled: true });
    this.onCountedCancelled(job);
    this.emitQueue();
    return { ok: true };
  }

  /**
   * Enqueue a package operation. Returns at once with the job id and its
   * position; progress and completion arrive via listeners. An identical
   * queued/running job returns its id with `deduped: true`.
   */
  async run(req: OperationRequest): Promise<EnqueueResult> {
    const operationId = crypto.randomUUID();
    return this.enqueuePackage({
      id: operationId,
      kind: "package",
      action: req.action,
      source: req.source,
      label: `${req.action} ${req.source}`,
      counted: req.action,
      runLabel: displayLabel(req.source),
      dedupeKey: ["pkg", req.action, req.source, req.scope, req.cwd ?? ""].join("\u0000"),
      exec: () => this.executeOperation(operationId, req),
      cancelResult: { operationId, action: req.action, source: req.source, scope: req.scope, success: false },
      waiters: [],
    });
  }

  /**
   * Move a package between scopes (global ↔ local). Hybrid execution:
   *
   *   - npm:/git:/https: → install at destination, then remove from origin.
   *   - abs-path/rel-path → settings-only edit (pi never copies path sources).
   *
   * Validation throws synchronously: `InvalidMoveRequestError`,
   * `UnsupportedSourceForDestinationError`. The destination preflight runs
   * when the job STARTS: `AlreadyAtDestinationError` is delivered via the
   * complete listener with `code: "already_at_destination"`.
   *
   * See change: unify-package-management-ui, rework-addons-browse-tab.
   */
  async move(req: MoveRequest): Promise<EnqueueResult> {
    if (req.fromScope === req.toScope) {
      throw new InvalidMoveRequestError("fromScope and toScope must differ");
    }
    if (req.fromScope === "local" && !req.fromCwd) {
      throw new InvalidMoveRequestError("fromCwd required when fromScope is local");
    }
    if (req.toScope === "local" && !req.toCwd) {
      throw new InvalidMoveRequestError("toCwd required when toScope is local");
    }

    const sourceStr = typeof req.entry === "string" ? req.entry : req.entry.source;
    if (!sourceStr || typeof sourceStr !== "string") {
      throw new InvalidMoveRequestError("entry.source must be a non-empty string");
    }
    if (parseSourceKind(sourceStr) === "rel-path" && req.fromScope === "local" && !req.fromCwd) {
      throw new UnsupportedSourceForDestinationError("relative-path source requires fromCwd");
    }

    const moveId = crypto.randomUUID();
    return this.enqueuePackage({
      id: moveId,
      kind: "package",
      action: "move",
      source: sourceStr,
      label: `move ${sourceStr}`,
      counted: "move",
      runLabel: displayLabel(sourceStr),
      dedupeKey: ["move", sourceStr, req.fromScope, req.fromCwd ?? "", req.toScope, req.toCwd ?? ""].join("\u0000"),
      exec: () => this.executeMove(moveId, req),
      cancelResult: { operationId: moveId, action: "move", source: sourceStr, scope: req.toScope, success: false, moveId },
      waiters: [],
    });
  }

  /**
   * Reset a source-override package back to its canonical published spec.
   * Install `publishedSource` FIRST; only on success remove the local/git
   * `source` entry — both in the same scope. Modeled on `move()` (install-
   * new + remove-old), swapping source-kind instead of scope.
   *
   * Enqueues one job. Emits exactly one `package_operation_complete` with
   * `action: "reset"` and `moveId = resetId` (reuses the composite-op grouping
   * + partial-success protocol so the client move-tracker path consumes it
   * unchanged). See change: reset-override-to-npm, rework-addons-browse-tab.
   */
  async reset(req: ResetRequest): Promise<EnqueueResult> {
    if (!req.source || typeof req.source !== "string") {
      throw new InvalidResetRequestError("source must be a non-empty string");
    }
    if (!req.publishedSource || typeof req.publishedSource !== "string") {
      throw new InvalidResetRequestError("publishedSource must be a non-empty string");
    }
    if (req.scope === "local" && !req.cwd) {
      throw new InvalidResetRequestError("cwd required when scope is local");
    }

    const resetId = crypto.randomUUID();
    return this.enqueuePackage({
      id: resetId,
      kind: "package",
      action: "reset",
      source: req.source,
      label: `reset ${req.source}`,
      counted: "reset",
      runLabel: displayLabel(req.source),
      dedupeKey: ["reset", req.source, req.publishedSource, req.scope, req.cwd ?? ""].join("\u0000"),
      exec: () => this.executeReset(resetId, req),
      cancelResult: { operationId: resetId, action: "reset", source: req.source, scope: req.scope, success: false, moveId: resetId },
      waiters: [],
    });
  }

  /**
   * List configured packages for a scope.
   */
  async listInstalled(scope: PackageScope, cwd?: string) {
    const pm = await this.createPackageManager(cwd);
    const all = pm.listConfiguredPackages();
    const scopeFilter = scope === "global" ? "user" : "project";
    return all.filter((p: any) => p.scope === scopeFilter);
  }

  /**
   * Check for available updates. Returns packages that have updates.
   */
  async checkUpdates(cwd?: string) {
    const pm = await this.createPackageManager(cwd);
    return pm.checkForAvailableUpdates();
  }

  // ── Internal ────────────────────────────────────────────────────

  /**
   * Per-cwd cache of DefaultPackageManager instances. Each instance holds
   * its own SettingsManager + filesystem state; on Windows
   * `listConfiguredPackages` can take several seconds on cold
   * instantiation, so reusing the same instance across repeat calls
   * (same cwd) eliminates the cost of the `/api/packages/recommended` +
   * `/api/packages/installed` flows firing back-to-back.
   *
   * We also dedupe *in-flight* instantiations via `pmPending`: if two
   * concurrent callers both ask for the same cwd before the first
   * instantiation resolves, they share the same Promise instead of
   * spawning parallel `DefaultPackageManager` constructions (which
   * compete for the event loop and can double cold-start latency).
   *
   * `run()` invalidates the relevant entry after an install/remove/update
   * so stale state never persists past a mutation.
   */
  private readonly pmCache = new Map<string, unknown>();
  private readonly pmPending = new Map<string, Promise<unknown>>();

  private async createPackageManager(cwd?: string) {
    const effectiveCwd = cwd ?? process.cwd();
    const cached = this.pmCache.get(effectiveCwd);
    if (cached) return cached as any;
    const inflight = this.pmPending.get(effectiveCwd);
    if (inflight) return inflight as any;

    const promise = (async () => {
      const { DefaultPackageManager, SettingsManager } = await loadPiPackageManager(this.registry);
      const settingsManager = SettingsManager.create(effectiveCwd, AGENT_DIR);
      // Wrap pi's DefaultPackageManager in our SafePackageManager so
      // every internal `spawn` / `spawnSync` / `runCommandSync` call
      // routes through the OS-aware SubprocessAdapter. This is THE
      // fix for cmd.exe flashes on Windows caused by pi's upstream
      // `shell: true + no windowsHide` spawn pattern.
      const SafePM = createSafePackageManagerClass(
        DefaultPackageManager,
        getDefaultSubprocessAdapter(),
        this.registry,
      );
      const pm = new SafePM({ cwd: effectiveCwd, agentDir: AGENT_DIR, settingsManager });
      this.pmCache.set(effectiveCwd, pm);
      return pm;
    })();
    this.pmPending.set(effectiveCwd, promise);
    try {
      return await promise;
    } finally {
      this.pmPending.delete(effectiveCwd);
    }
  }

  /**
   * Drop every cached package manager. Call after an out-of-band
   * settings.json rewrite (e.g. package-health cleanup) so a later
   * install/remove doesn't write a stale in-memory `packages[]` back.
   * See change: add-package-health-cleanup.
   */
  invalidateAllPackageManagers(): void {
    this.pmCache.clear();
    this.pmPending.clear();
  }

  /**
   * Package manager for an operation that WRITES settings. pi replaces the whole
   * `packages[]` from the snapshot it loaded, so a cached instance would erase
   * entries added since (e.g. plugin bridges registered during boot).
   * See change: fix-plugin-bridge-entry-loss.
   */
  private createFreshPackageManager(cwd?: string) {
    this.invalidatePackageManager(cwd);
    return this.createPackageManager(cwd);
  }

  /** Drop the cached package manager for a cwd (before and after a mutating operation). */
  private invalidatePackageManager(cwd?: string): void {
    const effectiveCwd = cwd ?? process.cwd();
    this.pmCache.delete(effectiveCwd);
    this.pmPending.delete(effectiveCwd);
  }

  private async executeOperation(operationId: string, req: OperationRequest, moveId?: string): Promise<boolean> {
    const result: OperationResult = {
      operationId,
      action: req.action,
      source: req.source,
      scope: req.scope,
      success: false,
      moveId,
    };

    try {
      const pm = await this.createFreshPackageManager(req.cwd);
      const local = req.scope === "local";

      pm.setProgressCallback((event: ProgressEvent) => {
        this.onProgress?.(operationId, event, moveId);
      });

      switch (req.action) {
        case "install":
          await pm.installAndPersist(req.source, { local });
          break;
        case "remove":
          await pm.removeAndPersist(req.source, { local });
          break;
        case "update":
          await pm.update(req.source || undefined);
          break;
      }

      result.success = true;

      // Invalidate the cached package manager for this cwd so future
      // listInstalled() calls see the mutated settings.json.
      this.invalidatePackageManager(req.cwd);
    } catch (err: any) {
      // Pi-not-found: surface the full Resolution trail to the caller
      // so the UI can render per-strategy failure reasons instead of
      // the old opaque "pi-coding-agent is not installed" message.
      if (err instanceof ModuleResolutionError) {
        result.error = err.message;
        result.diagnostics = err.resolution;
      } else {
        result.error = err?.message ?? String(err);
      }
      // Re-throw so executeMove can detect failure and short-circuit.
      if (moveId) throw err;
    } finally {
      // Inside a composite job (move/reset) the parent emits the single
      // completion event; don't fire the listener here.
      if (!moveId) this.complete(result);
    }
    return result.success;
  }

  /**
   * Execute a reset (one queue job, both phases). Install-first;
   * on install failure the local entry is left intact and the op reports
   * failure. On remove failure after a good install it reports partial
   * success. Emits exactly one complete event with `action: "reset"`.
   */
  private async executeReset(resetId: string, req: ResetRequest): Promise<boolean> {
    const result: OperationResult = {
      operationId: resetId,
      action: "reset",
      source: req.source,
      scope: req.scope,
      success: false,
      moveId: resetId,
    };

    try {
      // Phase 1: install the published spec. Throws on failure (moveId set),
      // which short-circuits to catch — the local entry is never removed.
      const installReq: OperationRequest = {
        action: "install",
        source: req.publishedSource,
        scope: req.scope,
        cwd: req.scope === "local" ? req.cwd : undefined,
      };
      await this.executeOperation(crypto.randomUUID(), installReq, resetId);

      // Phase 2: remove the local/git entry. Failure → partial success.
      try {
        const removeReq: OperationRequest = {
          action: "remove",
          source: req.source,
          scope: req.scope,
          cwd: req.scope === "local" ? req.cwd : undefined,
        };
        await this.executeOperation(crypto.randomUUID(), removeReq, resetId);
      } catch (removeErr: any) {
        result.partialSuccess = {
          installed: true,
          removed: false,
          removeError: removeErr?.message ?? String(removeErr),
        };
      }

      result.success = true;
      this.invalidatePackageManager(req.cwd);
    } catch (err: any) {
      if (err instanceof ModuleResolutionError) {
        result.error = err.message;
        result.diagnostics = err.resolution;
      } else {
        result.error = err?.message ?? String(err);
      }
    } finally {
      this.complete(result);
    }
    return result.success;
  }

  /**
   * Execute a move (one queue job, both phases). Emits exactly
   * one `package_operation_complete` listener call with `action: "move"`.
   */
  private async executeMove(moveId: string, req: MoveRequest): Promise<boolean> {
    const sourceStr = typeof req.entry === "string" ? req.entry : req.entry.source;
    const result: OperationResult = {
      operationId: moveId,
      action: "move",
      source: sourceStr,
      scope: req.toScope,
      success: false,
      moveId,
    };

    const pmCwd = req.toCwd ?? req.fromCwd ?? process.cwd();

    try {
      const pm = await this.createFreshPackageManager(pmCwd);
      const settingsManager = (pm as any).settingsManager;
      if (!settingsManager) {
        throw new Error("pi DefaultPackageManager does not expose settingsManager (unexpected pi version)");
      }

      // Identity preflight against destination's packages[].
      const destPackages = readPackages(settingsManager, req.toScope);
      const toSettingsDir = req.toScope === "global"
        ? path.join(os.homedir(), ".pi", "agent")
        : path.join(req.toCwd ?? pmCwd, ".pi");
      const fromSettingsDir = req.fromScope === "global"
        ? path.join(os.homedir(), ".pi", "agent")
        : path.join(req.fromCwd ?? pmCwd, ".pi");
      const incomingIdentity = computeIdentity(sourceStr, fromSettingsDir);
      const dup = destPackages.find((e) => {
        const s = typeof e === "string" ? e : e?.source;
        return s ? computeIdentity(s, toSettingsDir) === incomingIdentity : false;
      });
      if (dup) throw new AlreadyAtDestinationError(sourceStr, req.toScope);

      const kind = parseSourceKind(sourceStr);
      const isPathArm = kind === "abs-path" || kind === "rel-path";

      pm.setProgressCallback((event: ProgressEvent) => {
        this.onProgress?.(moveId, { ...event, action: "move" as any }, moveId);
      });

      if (isPathArm) {
        // Path arm: settings-only edit, no file copy.
        const fromPackages = readPackages(settingsManager, req.fromScope);
        const fromIdx = fromPackages.findIndex((e) => {
          const s = typeof e === "string" ? e : e?.source;
          return s && computeIdentity(s, fromSettingsDir) === incomingIdentity;
        });
        if (fromIdx < 0) {
          throw new Error(`source not found in ${req.fromScope} packages[]`);
        }
        const originEntry = fromPackages[fromIdx];
        const newSource = translatePathSource({
          originalSource: sourceStr,
          fromSettingsDir,
          toSettingsDir,
          toScope: req.toScope,
        });
        const newEntry: PackageEntry = typeof originEntry === "string"
          ? newSource
          : { ...originEntry, source: newSource };

        writePackages(settingsManager, req.toScope, [...destPackages, newEntry]);
        writePackages(settingsManager, req.fromScope, fromPackages.filter((_, i) => i !== fromIdx));
      } else {
        // npm/git/https arm: install at dest, then remove from origin.
        const installReq: OperationRequest = {
          action: "install",
          source: sourceStr,
          scope: req.toScope,
          cwd: req.toScope === "local" ? req.toCwd : undefined,
        };
        await this.executeOperation(crypto.randomUUID(), installReq, moveId);

        // Filter-preservation: if origin had filters (object form), patch
        // the destination entry pi just wrote so they survive the move.
        if (typeof req.entry === "object" && req.entry !== null) {
          const finalDest = readPackages(settingsManager, req.toScope);
          const idx = finalDest.findIndex((e) => {
            const s = typeof e === "string" ? e : e?.source;
            return s && computeIdentity(s, toSettingsDir) === incomingIdentity;
          });
          if (idx >= 0) {
            const installedEntry = finalDest[idx];
            const installedSource = typeof installedEntry === "string"
              ? installedEntry
              : installedEntry.source;
            finalDest[idx] = { ...req.entry, source: installedSource };
            writePackages(settingsManager, req.toScope, finalDest);
          }
        }

        // Remove from origin. Failure → partial-success, not full failure.
        try {
          const removeReq: OperationRequest = {
            action: "remove",
            source: sourceStr,
            scope: req.fromScope,
            cwd: req.fromScope === "local" ? req.fromCwd : undefined,
          };
          await this.executeOperation(crypto.randomUUID(), removeReq, moveId);
        } catch (removeErr: any) {
          result.partialSuccess = {
            installed: true,
            removed: false,
            removeError: removeErr?.message ?? String(removeErr),
          };
        }
      }

      result.success = true;
      this.invalidatePackageManager(req.fromCwd);
      this.invalidatePackageManager(req.toCwd);
    } catch (err: any) {
      if (err instanceof ModuleResolutionError) {
        result.error = err.message;
        result.diagnostics = err.resolution;
      } else if (err instanceof AlreadyAtDestinationError) {
        result.error = err.message;
        result.code = "already_at_destination";
      } else {
        result.error = err?.message ?? String(err);
      }
    } finally {
      this.complete(result);
    }
    return result.success;
  }
}

// ──────────────────────────────────────────────────────────────────
// SettingsManager helpers — thin shim around pi's API.
// ──────────────────────────────────────────────────────────────────

function readPackages(settingsManager: any, scope: PackageScope): PackageEntry[] {
  const settings = scope === "global"
    ? settingsManager.getGlobalSettings?.()
    : settingsManager.getProjectSettings?.();
  return Array.isArray(settings?.packages) ? [...settings.packages] : [];
}

function writePackages(settingsManager: any, scope: PackageScope, packages: PackageEntry[]): void {
  if (scope === "global") {
    if (typeof settingsManager.setPackages !== "function") {
      throw new Error("settingsManager.setPackages not available (unexpected pi version)");
    }
    settingsManager.setPackages(packages);
  } else {
    if (typeof settingsManager.setProjectPackages !== "function") {
      throw new Error("settingsManager.setProjectPackages not available (unexpected pi version)");
    }
    settingsManager.setProjectPackages(packages);
  }
}

/**
 * Translate a path source between scopes per design.md decision 1.
 * To global → resolve to absolute against fromSettingsDir.
 * To local  → try path.relative(toSettingsDir, abs); keep absolute if
 * the relative form escapes the cwd tree by more than 2 `..` segments.
 */
export function translatePathSource(args: {
  originalSource: string;
  fromSettingsDir: string;
  toSettingsDir: string;
  toScope: PackageScope;
}): string {
  const { originalSource, fromSettingsDir, toSettingsDir, toScope } = args;
  const abs = path.isAbsolute(originalSource)
    ? path.normalize(originalSource)
    : path.resolve(fromSettingsDir, originalSource);

  if (toScope === "global") return abs;

  const rel = path.relative(toSettingsDir, abs);
  if (rel === "") return ".";
  const upSegments = rel.split(path.sep).filter((s) => s === "..").length;
  if (upSegments > 2) return abs;
  return rel;
}

class AlreadyAtDestinationError extends Error {
  public source: string;
  public destScope: PackageScope;

  constructor(source: string, destScope: PackageScope) {
    super(`Package already installed at ${destScope} scope: ${source}`);
    this.source = source;
    this.destScope = destScope;
    this.name = "AlreadyAtDestinationError";
  }
}

export class InvalidResetRequestError extends Error {
  constructor(reason: string) {
    super(`Invalid reset request: ${reason}`);
    this.name = "InvalidResetRequestError";
  }
}

export class InvalidMoveRequestError extends Error {
  constructor(reason: string) {
    super(`Invalid move request: ${reason}`);
    this.name = "InvalidMoveRequestError";
  }
}

export class UnsupportedSourceForDestinationError extends Error {
  constructor(reason: string) {
    super(`Unsupported source for destination: ${reason}`);
    this.name = "UnsupportedSourceForDestinationError";
  }
}

/** @deprecated Never thrown since the queue replaced the busy lock; kept for route/test imports. */
class PackageOperationBusyError extends Error {
  constructor() {
    super("A package operation is already in progress");
    this.name = "PackageOperationBusyError";
  }
}
