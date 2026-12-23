/**
 * Automation engine — wires registry + scheduler + runner + scanner +
 * watcher + run-store + model-resolver into the server plugin entry.
 *
 * Responsibilities:
 *   - scan both scopes, arm valid automations (scheduler), re-arm on edits
 *     (watcher);
 *   - on fire (respecting concurrency), resolve the model, write a `running`
 *     run record, and spawn a run session via the `ServerPluginContext`
 *     spawn hook stamped `kind="automation"` + effective visibility;
 *   - deliver the action (prompt.md contents OR `$skill` token) into the run
 *     session once it registers;
 *   - capture `result.md` + transition status when the run ends.
 *
 * I/O (spawn, prompt delivery, transcript read) is injected so the engine is
 * unit-testable without a live server. See change: add-automation-plugin.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AliasExpander } from "@blackbelt-technology/pi-dashboard-shared/model-alias.js";
import { isReservedEventType } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import type {
  AutomationScope,
  DiscoveredAutomation,
  RunMode,
  RunRecord,RunStatus, 
  Sandbox,
  StopOutcome,
  Visibility
} from "../shared/automation-types.js";
import type { LeasedHandle, WorkSource, WorkSourceContext } from "../shared/work-source.js";
import {
  type ActionCompletion,
  type ActionRegistry,
  createActionRegistryWithBuiltins,
  normalizeActionKind,
} from "./action-registry.js";
import { fileTrigger } from "./file-trigger.js";
import { interpolate } from "./interpolate.js";
import { resolveModel } from "./model-resolver.js";
import {
  DEFAULT_MAX_CONCURRENT_SPAWNS,
  effectiveBound,
  resolveChildren,
} from "./resolve-children.js";
import {
  drainRunStore,
  findingsFor,
  setRunStoreWarn,
  finishParentRun as storeFinishParentRun,
  finishParentRunIfRunning as storeFinishParentRunIfRunning,
  finishRun as storeFinishRun,
  finishRunIfRunning as storeFinishRunIfRunning,
  listRunIds as storeListRunIds,
  readChildRuns as storeReadChildRuns,
  readRunDir as storeReadRunDir,
  setSessionId as storeSetSessionId,
  startChildRun as storeStartChildRun,
  startParentRun as storeStartParentRun,
} from "./run-store.js";
import { createRunner, type Runner } from "./runner.js";
import { scanAutomations } from "./scanner.js";
import { scheduleBatchTrigger } from "./schedule-batch-trigger.js";
import { scheduleTrigger } from "./schedule-trigger.js";
import { automationKey, createScheduler, type Scheduler } from "./scheduler.js";
import { combineOutcomes, reasonFor, SPAWN_WINDOW_STOP_REASON } from "./stop-outcome.js";
import { type FireContext, TriggerRegistry } from "./trigger-registry.js";
import { WorkSourceRegistry } from "./work-source-registry.js";

/**
 * Build the prompt text delivered to a run session for an automation action.
 *
 * Resolves `action.kind` (normalizing bare `prompt`/`skill` to `core.*`)
 * against the registry and delegates to the action's `buildPrompt`. Falls
 * back to the legacy inline prompt/skill behavior when no registry is given
 * or the action is unregistered (defensive). See change:
 * register-plugin-automation-events.
 */
export function buildRunPrompt(
  automation: DiscoveredAutomation,
  actionRegistry?: ActionRegistry,
  /** Per-fire resolved payload (overrides the static `action.payload`). */
  resolvedPayload?: Record<string, unknown>,
): string {
  const action = automation.config?.action;
  if (!action) return "";
  const payload = resolvedPayload ?? action.payload ?? {};
  const reg = actionRegistry?.get(normalizeActionKind(action.kind));
  if (reg) {
    return reg.buildPrompt ? reg.buildPrompt({ payload, automation }).trim() : "";
  }
  // Legacy fallback (no registry / unregistered): inline prompt|skill.
  if (action.kind === "skill") {
    return action.skill!.startsWith("$") ? action.skill! : `$${action.skill}`;
  }
  if (action.prompt) {
    const promptPath = path.isAbsolute(action.prompt)
      ? action.prompt
      : path.join(automation.dir, action.prompt);
    try {
      return fs.readFileSync(promptPath, "utf-8").trim();
    } catch {
      return "";
    }
  }
  return "";
}

/**
 * How a run is delivered to its session: seed a prompt, or emit a configured
 * event. Resolved at start from the action's `buildPrompt`/`buildEvent`.
 * See change: automation-emit-configured-event.
 */
export type RunDispatch =
  | { kind: "prompt"; text: string }
  | { kind: "event"; eventType: string; data?: Record<string, unknown>; completion?: ActionCompletion }
  /** `buildEvent` produced an undeclared or reserved event type — the run must fail. */
  | { kind: "refused"; reason: string };

/** Resolve the dispatch for an automation's action against the registry. */
export function buildRunDispatch(
  automation: DiscoveredAutomation,
  actionRegistry?: ActionRegistry,
  /** Per-fire context; its `value` resolves `${{trigger}}` in the payload. */
  ctx?: FireContext,
): RunDispatch {
  const action = automation.config?.action;
  if (!action) return { kind: "prompt", text: "" };
  // Central per-fire substitution: resolve `${{trigger}}` in the whole payload
  // ONCE, so no action needs its own interpolation logic.
  const payload = interpolate(action.payload ?? {}, ctx?.value) as Record<string, unknown>;
  const reg = actionRegistry?.get(normalizeActionKind(action.kind));
  if (reg?.buildEvent) {
    const ev = reg.buildEvent({ payload, automation });
    if (ev && typeof ev.eventType === "string" && ev.eventType.length > 0) {
      if (isReservedEventType(ev.eventType) || !reg.emits?.includes(ev.eventType)) {
        return {
          kind: "refused",
          reason: `action "${reg.id}" tried to emit undeclared or reserved event "${ev.eventType}"`,
        };
      }
      return {
        kind: "event",
        eventType: ev.eventType,
        ...(ev.data ? { data: ev.data } : {}),
        ...(ev.completion ? { completion: ev.completion } : {}),
      };
    }
    return { kind: "prompt", text: "" };
  }
  return { kind: "prompt", text: buildRunPrompt(automation, actionRegistry, payload) };
}

/** Effective board visibility: per-automation field ?? settings default. */
export function effectiveVisibility(
  automation: DiscoveredAutomation,
  settingsDefault: Visibility,
): Visibility {
  return automation.config!.visibility ?? settingsDefault;
}

/** Session name of a run: automation name + local start time (`nightly 2026-01-05 07:03`). */
export function runSessionName(automationName: string, startedAt: number): string {
  const d = new Date(startedAt);
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return `${automationName} ${date} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Scope base + scope tag the engine scans + arms. */
export interface ScopeTarget {
  base: string;
  scope: AutomationScope;
}

export interface SpawnLike {
  (opts: {
    cwd: string;
    model?: string;
    /** Configured ACP agent id (the host routes it like a UI spawn). See change: add-acp-session-driver. */
    agent?: string;
    /** Run isolation mode (worktree|local). Honored by the host spawn hook. */
    mode?: RunMode;
    /** Sandbox level requested for the run. Honored by the host spawn hook. */
    sandbox?: Sandbox;
    /** Session name passed as `--name` (host maps it; it is a core-reserved ref key). */
    name?: string;
    /**
     * Opaque plugin-ownership ref filed against the spawn token. Automation's
     * own identity travels ONLY here now: `{ kind, automationRun, lifecyclePolicy }`.
     * Core carries it verbatim and merges its keys onto the session; it never
     * parses the interior. See change: detach-automation-goal-from-core.
     */
    pluginRef?: Record<string, unknown>;
    /** Core-owned lifecycle declaration (recover / finalize-on-socket-close / archive-on-end). */
    lifecycle?: { recover?: boolean; finalizeOnSocketClose?: boolean; archiveOnEnd?: boolean };
    /**
     * Per-spawn capability scope. Automation sets only `extensionConfig` (the
     * infinite-wait ask_user override). See change: add-pending-question-stack.
     */
    scope?: { extensionConfig?: Record<string, Record<string, string | string[]>> };
  }): Promise<{ success: boolean; spawnToken?: string; message?: string }>;
}

export interface EngineConfig {
  defaultVisibility: Visibility;
  retention: number;
  defaultModel?: string;
  scanFolder: boolean;
  scanGlobal: boolean;
  /**
   * Max age (ms) a run may stay `running` before the reaper finalizes it as
   * `error` and frees its concurrency slot. Transport-independent backstop
   * against a lost terminal event. <= 0 disables the reaper. See change:
   * finalize-automation-run-on-session-death.
   */
  maxRunAgeMs: number;
  /**
   * Settings-default cap on concurrent child spawns per fire, used when an
   * automation declares no `maxConcurrentSpawns`. See change:
   * add-automation-concurrent-spawn.
   */
  maxConcurrentSpawns?: number;
}

export interface EngineDeps {
  spawnSession: SpawnLike;
  /**
   * Host-provided run termination (Stop + normal completion). Kills the
   * spawned process by `sessionId` (linked) or `spawnToken` (pre-register);
   * `graceful: true` sends a clean-exit hint before the kill ladder. Returns
   * false when untrusted/nothing targeted. See change:
   * fix-automation-stop-zombie-runs.
   */
  abortSpawnedRun?: (args: {
    sessionId?: string;
    spawnToken?: string;
    graceful?: boolean;
    /** Detailed outcome (host `onResult`); a missing call counts as
     *  unconfirmed. See change: polish-automation-board (design D4). */
    onResult?: (r: { outcome: string; pid?: number }) => void;
  }) => Promise<boolean>;
  /**
   * Shared action registry (built-ins + plugin-registered). When omitted the
   * engine creates one with only the built-ins. See change:
   * register-plugin-automation-events.
   */
  /** Resolve the current action registry (collected fresh from published
   *  contributions). Called at dispatch + scan time. See change:
   *  decouple-automation-action-registry. */
  resolveRegistry?: () => ActionRegistry;
  /** Scope targets to scan/arm (global + per-folder). */
  listScopes: () => ScopeTarget[];
  /**
   * Stable work-source registry for `schedule.batch` fan-out. A work-source
   * carries lease state, so this MUST be one instance for the engine's life
   * (unlike the per-read action registry). Omitted → an empty registry.
   * See change: automation-work-source-fanout.
   */
  workSources?: WorkSourceRegistry;
  config: () => EngineConfig;
  homeDir?: string;
  /** Host `model.aliases` facade, looked up per fire (alias model refs). */
  aliases?: () => AliasExpander | undefined;
  log?: (msg: string) => void;
  warn?: (msg: string) => void;
  now?: () => number;
}

/** Mutable per-run context tracked from spawn → register → end. */
export interface RunContext {
  key: string;
  runId: string;
  scopeBase: string;
  automation: DiscoveredAutomation;
  cwd: string;
  promptText: string;
  /**
   * When set, dispatch emits this event into the session instead of a prompt.
   * `completion` (when present) is how the run finishes — an event-dispatched
   * run produces no `agent_end`, so the engine finalizes on the declared
   * completion event. See change: finalize-event-dispatched-automation-runs.
   */
  emitEvent?: { eventType: string; data?: Record<string, unknown>; completion?: ActionCompletion };
  modelError?: string;
  sessionId?: string;
  /**
   * Spawn correlation token captured from the `spawnSession` result. Gives
   * Stop a process handle BEFORE any sessionId is bound (the fix for the
   * spawn→register zombie window). See change: fix-automation-stop-zombie-runs.
   */
  spawnToken?: string;
  delivered: boolean;
  /** Parent occurrence run id this child belongs to. */
  parentRunId: string;
  /** Human label of the action this child dispatches. */
  actionLabel: string;
  /**
   * Work-source lease this child holds (work-source fan-out only). Released on
   * every finalize path: `done` acks (drops), any other terminal status nacks
   * (returns to pool). Absent for static `count`/`actions` fan-out.
   * See change: automation-work-source-fanout.
   */
  lease?: { source: WorkSource; token: string };
  /** Stable per-item idempotency key injected on the spawn stamp (work-source). */
  idempotencyKey?: string;
  /**
   * Set when a stop landed during the spawn→register window (no sessionId, no
   * token yet). The spawn continuation aborts immediately with the freshly
   * returned token when it observes this. See change:
   * add-automation-concurrent-spawn (decision 7a).
   */
  stopRequested?: boolean;
  /** Idempotency guard: true once this child has been finalized. */
  finalized?: boolean;
  /** In-flight live Stop: concurrent Stops share one abort and one outcome. */
  stopInFlight?: Promise<StopOutcome>;
  /** Epoch ms (engine clock) the run began. Age basis of the in-memory reaper pass. */
  startedAt: number;
  /** Epoch ms (engine clock) the live Stop began; bounds the reaper's Stop grace. */
  stopStartedAt?: number;
}

/** Per-parent finalization counter (decision 4). */
interface ParentState {
  parentRunId: string;
  key: string;
  scopeBase: string;
  name: string;
  remaining: number;
  statuses: RunStatus[];
  findings: number;
  warning?: string;
  finalized: boolean;
  /**
   * Whether this parent owns a runner concurrency slot (acquired via
   * `runner.begin`). A scheduled fire does; a TARGETED `runWorkItem` does NOT —
   * it bypasses the runner (item-level lease is its only guard), so its finalize
   * MUST NOT call `runner.completeRun` or it would drain/delete the slot of a
   * concurrent batch fire of the same automation key. Undefined = managed
   * (back-compat for the scheduled paths). See change: work-source-seam.
   */
  runnerManaged?: boolean;
}

export interface Engine {
  /** Scan + arm everything (boot + folder-set change). */
  start(): void;
  /** Re-scan + re-arm (called by the watcher onChange). */
  refresh(): void;
  /** Spawn-side of a fire — exposed for tests. Returns the run id or null.
   *  `ctx` carries the per-fire value for `${{trigger}}` resolution. */
  startRunFor(automation: DiscoveredAutomation, ctx?: FireContext): { runId: string } | null;
  /**
   * Stop a `running` run: terminate its spawned process via the host hook
   * (hard-kill by sessionId, or by spawnToken during the spawn→register
   * window) and finalize the run record once, AFTER termination is attempted.
   * Idempotent vs `onSessionEnded` — a subsequent end event for that session
   * is a no-op. Returns false when the run is unknown/already finalized.
   * Resolves the honest {@link StopOutcome} (`killed` only when the host
   * verified the process gone), or `null` when the run is unknown/already
   * finalized.
   * See change: automation-ui-mockup-parity, fix-automation-stop-zombie-runs,
   * polish-automation-board.
   */
  stopRun(runId: string): Promise<StopOutcome | null>;
  /** Epoch ms this engine (= server process) started. See change: polish-automation-board (D1). */
  readonly bootedAt: number;
  /** True while the engine holds live state for `runId` (unfinalized child/flat context, or a live parent counter). */
  isTracked(runId: string): boolean;
  /** Scope base of a tracked run, or `undefined` when untracked. */
  trackedScopeBase(runId: string): string | undefined;
  /**
   * Orphaned = `running` on disk ∧ untracked ∧ started before this process
   * (D1). A run started by this process is never orphaned, so the
   * spawn→register window never takes the orphan path.
   */
  isOrphaned(rec: Pick<RunRecord, "runId" | "status" | "startedAt">): boolean;
  /** Run-context lookup by cwd (used by the register correlation). */
  pendingForCwd(cwd: string): RunContext | undefined;
  /** Run-context lookup by runId (exact, race-free correlation). */
  pendingForRunId(runId: string): RunContext | undefined;
  /** Mark a registered run session, delivering its action prompt once. */
  onSessionRegistered(sessionId: string, cwd: string): void;
  /**
   * Bind a registered session to its run by the host-applied automationRun
   * stamp (runId). Exact — immune to the same-cwd FIFO races that
   * `onSessionRegistered` is subject to. Preferred correlation path.
   */
  onSessionRegisteredForRun(sessionId: string, runId: string): void;
  /** Capture result.md + transition status when a run session ends. */
  onSessionEnded(sessionId: string, result: string): void;
  /**
   * Finalize a tracked run whose session DIED (connection close / heartbeat
   * timeout, no reconnect) before delivering a terminal event. Finalizes once
   * with the buffered `result` if present, else `error` with a
   * "session ended before completion" reason, and frees the concurrency slot.
   * Idempotent: a run already finalized (removed from pending) is a no-op, so
   * a late `flow_complete`/`agent_end`/Stop after death does nothing.
   * See change: finalize-automation-run-on-session-death.
   */
  onSessionDeath(sessionId: string, result?: string): void;
  /**
   * Backstop sweep: any `running` run older than `config().maxRunAgeMs` is
   * finalized `error` + its slot freed (live runs, in memory, no I/O) or its
   * on-disk record cleared (pre-existing orphans, one single-flight disk pass
   * per scope). Idempotent with every other finalize path. Driven by an
   * internal timer and callable directly (tests); a direct call JOINS a pending
   * disk pass and resolves only once every pass settled.
   * See change: finalize-automation-run-on-session-death,
   * fix-automation-run-store-eventloop-block.
   */
  reapStaleRuns(): Promise<void>;
  /** Test seam: resolves once every write-behind run-store write has settled. */
  flushPersistence(): Promise<void>;
  scheduler: Scheduler;
  runner: Runner;
  registry: TriggerRegistry;
  /** Shared action registry (built-ins + plugin-registered). */
  actionRegistry: ActionRegistry;
  /** Stable work-source registry for `schedule.batch` fan-out. */
  workSources: WorkSourceRegistry;
  /**
   * TARGETED single-item fan-out. Leases the ONE item addressed by `key`
   * through the source's optional `take`, then spawns exactly one child for it
   * — the same child path a batch fire uses, so the item rides `${{trigger}}`.
   *
   * The lease IS the single-flight guard — an item already leased (by a batch
   * fire or a prior targeted run) is refused `{ ok:false, reason:"in_flight" }`,
   * so two children never process the same item. `unsupported` when the
   * automation is not `schedule.batch` or its source cannot address items by
   * key. See change: work-source-seam.
   */
  runWorkItem(
    automation: DiscoveredAutomation,
    key: string,
  ): Promise<{ ok: boolean; runId?: string; reason?: "in_flight" | "unsupported"; error?: string }>;
  dispose(): void;
}

function normalize(p: string): string {
  return p.replace(/[/\\]+$/, "");
}

export function createEngine(deps: EngineDeps): Engine {
  const log = deps.log ?? (() => {});
  const warn = deps.warn ?? ((m: string) => console.warn(m));
  const homeDir = deps.homeDir ?? os.homedir();
  // The run store's own diagnostics (slow op, queue wait, write failure) share the engine's logger.
  setRunStoreWarn(warn);
  const bootedAt = deps.now?.() ?? Date.now();

  const registry = new TriggerRegistry();
  registry.register(scheduleTrigger);
  registry.register(scheduleBatchTrigger);
  registry.register(fileTrigger);
  const workSources = deps.workSources ?? new WorkSourceRegistry();
  const resolveRegistry = deps.resolveRegistry ?? (() => createActionRegistryWithBuiltins({ warn }));

  // cwd(normalized) → FIFO queue of RunContexts awaiting register/end
  // correlation. Keyed by cwd (the only signal available at
  // `session_register`) but a QUEUE per cwd so concurrent runs in the same
  // scope (concurrency: parallel, or mode: local) don't overwrite each
  // other — registers bind to the oldest undelivered context FIFO, ends
  // match by sessionId. Mirrors the server-side pending-automation-run
  // registry's FIFO-per-cwd semantics. See change: add-automation-plugin.
  const pending = new Map<string, RunContext[]>();
  // parentRunId → per-parent finalization counter. A parent finalizes exactly
  // once when its counter reaches zero. See change: add-automation-concurrent-spawn.
  const parents = new Map<string, ParentState>();
  // Set first thing in `dispose()`; every await in the disk reaper checks it so a
  // disposed engine writes nothing. See change: fix-automation-run-store-eventloop-block.
  let disposed = false;
  // Last `refresh()` summary line: an unchanged one is not logged again.
  // See change: reduce-server-main-thread-work.
  let lastArmSummary = "";
  // scopeBase → the single in-flight disk reaper pass for that scope.
  const diskSweeps = new Map<string, { startedAt: number; promise: Promise<void> }>();
  // scope base → ids of settled occurrences the orphan sweep no longer reads.
  const settledRuns = new Map<string, Set<string>>();

  /**
   * The ONLY RunContext constructor: starts the child's run record and builds
   * its context from ONE clock read, so the in-memory age (`ctx.startedAt`) and
   * the on-disk `startedAt` agree. The record is written write-behind.
   */
  function makeRunContext(
    parent: ParentState,
    init: Omit<RunContext, "key" | "runId" | "parentRunId" | "scopeBase" | "startedAt" | "delivered">,
  ): RunContext {
    const startedAt = deps.now?.() ?? Date.now();
    const rec = storeStartChildRun(parent.scopeBase, parent.parentRunId, parent.name, {
      actionLabel: init.actionLabel,
      at: new Date(startedAt),
    });
    return {
      key: parent.key,
      runId: rec.runId,
      parentRunId: parent.parentRunId,
      scopeBase: parent.scopeBase,
      startedAt,
      delivered: false,
      ...init,
    };
  }

  function enqueuePending(ctx: RunContext): void {
    const q = pending.get(ctx.cwd) ?? [];
    q.push(ctx);
    pending.set(ctx.cwd, q);
  }
  function removePending(ctx: RunContext): void {
    const q = pending.get(ctx.cwd);
    if (!q) return;
    const i = q.indexOf(ctx);
    if (i >= 0) q.splice(i, 1);
    if (q.length === 0) pending.delete(ctx.cwd);
  }
  function firstUndeliveredForCwd(cwd: string): RunContext | undefined {
    return (pending.get(normalize(cwd)) ?? []).find((c) => !c.delivered);
  }
  function firstUndeliveredForRunId(runId: string): RunContext | undefined {
    for (const q of pending.values()) {
      const hit = q.find((c) => c.runId === runId && !c.delivered);
      if (hit) return hit;
    }
    return undefined;
  }
  function findBySession(sessionId: string): RunContext | undefined {
    for (const q of pending.values()) {
      const hit = q.find((c) => c.sessionId === sessionId);
      if (hit) return hit;
    }
    return undefined;
  }
  function findByRunId(runId: string): RunContext | undefined {
    for (const q of pending.values()) {
      const hit = q.find((c) => c.runId === runId);
      if (hit) return hit;
    }
    return undefined;
  }
  /** Log a failed write-behind; the in-memory decision stands (design D2). */
  function persisted(runId: string, p: Promise<unknown>): void {
    p.catch((e) => warn(`[engine] run-store write failed for ${runId}: ${e instanceof Error ? e.message : String(e)}`));
  }

  /**
   * In-memory reaper pass: no I/O, every tick. Finalizes live runs past max
   * age and frees their slot, so a hung file system can never wedge a live
   * automation. A run being stopped is left to its Stop for `STOP_GRACE_MS`,
   * so a hung host abort cannot hold the slot forever. The abort fires only
   * when THIS call finalized the run.
   */
  function reapLiveRuns(now: number, maxAgeMs: number): void {
    for (const ctx of [...pending.values()].flat()) {
      if (ctx.finalized) continue;
      if (now - ctx.startedAt <= maxAgeMs) continue;
      if (
        ctx.stopInFlight !== undefined &&
        ctx.stopStartedAt !== undefined &&
        now - ctx.stopStartedAt < STOP_GRACE_MS
      ) {
        continue;
      }
      // Live wedged child — finalize it (decrements its parent counter).
      const won = finalizeChild(ctx, {
        status: "error",
        error: "run exceeded max age",
        result: "_(run exceeded max age)_",
      });
      if (!won) continue;
      // A finalized run terminates its spawned session. Runs wait indefinitely
      // on ask_user, so the reaper is the end of a wedged one — and the
      // session's death is what clears its question from the stack. Hard
      // kill (the session is wedged, not idle); runs after finalize, so a
      // late end signal is a no-op. See change: add-pending-question-stack.
      if ((ctx.sessionId || ctx.spawnToken) && deps.abortSpawnedRun) {
        const warnAbort = (e: unknown) =>
          warn(`[engine] reaper abort failed for ${ctx.runId}: ${e instanceof Error ? e.message : String(e)}`);
        try {
          void Promise.resolve(
            deps.abortSpawnedRun({
              ...(ctx.sessionId ? { sessionId: ctx.sessionId } : {}),
              ...(ctx.spawnToken ? { spawnToken: ctx.spawnToken } : {}),
            }),
          ).catch(warnAbort);
        } catch (e) {
          warnAbort(e);
        }
      }
      // `path=reaper` on a run whose work completed is a delivery defect, not
      // a normal terminal state. See change: fix-automation-run-lifecycle.
      warn(`[finalize] path=reaper run ${ctx.runId} (running > ${maxAgeMs}ms)`);
    }
  }

  /**
   * Disk reaper pass for ONE scope: on-disk orphans (records with no live
   * context, left by a prior process). Every await is followed by a `disposed`
   * check, so a disposed engine writes nothing.
   *
   * Settled occurrences (record and every listed child read, none `running`)
   * are not read again while their directory exists. The cache is in memory,
   * so a restart reads everything. See change: reduce-server-main-thread-work.
   */
  async function reapScopeFromDisk(base: string, now: number, maxAgeMs: number): Promise<void> {
    const key = path.resolve(base);
    const known = settledRuns.get(key);
    const ids = await storeListRunIds(base);
    if (disposed) return;
    // Rebuilt from the listing, so vanished directories are forgotten.
    const settled = new Set(ids.filter((id) => known?.has(id)));
    settledRuns.set(key, settled);
    const unsettled: Array<{ id: string; rec: RunRecord }> = [];
    for (const id of ids) {
      if (settled.has(id)) continue;
      const rec = await storeReadRunDir(base, id);
      if (disposed) return;
      if (rec) unsettled.push({ id, rec });
    }
    unsettled.sort((a, b) => a.rec.startedAt - b.rec.startedAt);
    const orphanParents: RunRecord[] = [];
    // `children` marks a parent occurrence: never reaped directly — it finalizes
    // via the child counter. Enumerate its children so a stale child is swept.
    // See change: add-automation-concurrent-spawn.
    const finishOrphan = async (rec: RunRecord): Promise<void> => {
      if (rec.status !== "running" || now - rec.startedAt <= maxAgeMs) return;
      if (findByRunId(rec.runId)) return; // live: the in-memory pass owns it
      // Compare-and-set: a concurrent orphan Stop that already finalized it
      // wins, and the reaper writes nothing. See change: polish-automation-board
      // (design D6).
      // `prune: false`: a freshly finalized old orphan must not be deleted by
      // retention as it finalizes, and no listing is scheduled per orphan
      // (design D5).
      try {
        const won = await storeFinishRunIfRunning(
          base,
          rec.runId,
          {
            status: "error",
            error: "run exceeded max age",
            result: "_(run exceeded max age)_",
            ...(rec.parentRunId ? { parentRunId: rec.parentRunId } : {}),
          },
          { prune: false },
        );
        if (won) warn(`[finalize] path=reaper run ${rec.runId} (running > ${maxAgeMs}ms)`);
      } catch (e) {
        // One record's failed write must not abandon the rest of the scope; it stays `running`, so the next tick retries it.
        warn(`[engine] reaper finalize failed for ${rec.runId}: ${e instanceof Error ? e.message : String(e)}`);
      }
    };
    // Judged on the state as READ: a record finalized in this pass is read once
    // more next sweep, so a failed write is never cached as settled.
    for (const { id, rec } of unsettled) {
      if (rec.children) {
        if (rec.status === "running" && !parents.has(rec.runId)) orphanParents.push(rec);
        const kids = await storeReadChildRuns(base, rec);
        if (disposed) return;
        const allDone = kids.length === rec.children.length && kids.every((k) => k.status !== "running");
        if (rec.status !== "running" && allDone) settled.add(id);
        for (const child of kids) {
          await finishOrphan(child);
          if (disposed) return;
        }
        continue;
      }
      if (rec.status !== "running") settled.add(id);
      await finishOrphan(rec); // legacy flat record
      if (disposed) return;
    }
    // Orphan parents: a parent whose in-memory state died with a prior
    // process never reaches its child counter, so it would stay `running`
    // forever. Finalize it from disk once overdue and every child is terminal.
    // Children are re-read AFTER the child sweep above (whose writes were
    // awaited), so a just-reaped child counts in the same sweep.
    for (const rec of orphanParents) {
      if (parents.has(rec.runId) || now - rec.startedAt <= maxAgeMs) continue;
      const kids = await storeReadChildRuns(base, rec);
      if (disposed) return;
      if (kids.some((k) => k.status === "running")) continue;
      const won = await storeFinishParentRunIfRunning(
        base,
        rec.runId,
        {
          status: aggregateStatus(kids.map((k) => k.status)),
          findings: kids.reduce((n, k) => n + (k.findings ?? 0), 0),
        },
        { prune: false },
      );
      if (won) warn(`[finalize] path=reaper orphan parent ${rec.runId} (no live state)`);
      if (disposed) return;
    }
  }

  /**
   * One reaper tick. The in-memory pass always runs (sync, no I/O). The disk
   * pass is single-flight per scope: a scheduled tick skips a pending scope
   * (and logs it); a direct call joins it and resolves when every pass settled.
   */
  function sweep(opts: { scheduled: boolean }): Promise<void> {
    if (disposed) return Promise.resolve();
    const cfg = deps.config();
    const maxAgeMs = cfg.maxRunAgeMs;
    if (!maxAgeMs || maxAgeMs <= 0) return Promise.resolve();
    const now = deps.now?.() ?? Date.now();
    reapLiveRuns(now, maxAgeMs);
    const passes: Promise<void>[] = [];
    const seenBases = new Set<string>();
    for (const s of deps.listScopes()) {
      if (seenBases.has(s.base)) continue;
      seenBases.add(s.base);
      const key = path.resolve(s.base);
      const hit = diskSweeps.get(key);
      if (hit) {
        if (opts.scheduled) warn(`[engine] reaper disk sweep still pending: ${now - hit.startedAt}ms scope=${s.base}`);
        else passes.push(hit.promise);
        continue;
      }
      const entry: { startedAt: number; promise: Promise<void> } = { startedAt: now, promise: Promise.resolve() };
      diskSweeps.set(key, entry);
      entry.promise = reapScopeFromDisk(s.base, now, maxAgeMs)
        .catch((e) =>
          warn(`[engine] reaper disk sweep failed scope=${s.base}: ${e instanceof Error ? e.message : String(e)}`),
        )
        .finally(() => {
          if (diskSweeps.get(key) === entry) diskSweeps.delete(key);
        });
      passes.push(entry.promise);
    }
    // Forget scopes that are no longer listed.
    const liveKeys = new Set([...seenBases].map((b) => path.resolve(b)));
    for (const key of settledRuns.keys()) if (!liveKeys.has(key)) settledRuns.delete(key);
    return Promise.all(passes).then(() => undefined);
  }

  /** Aggregate child outcomes into a parent status (decision 4). */
  function aggregateStatus(statuses: RunStatus[]): RunStatus {
    if (statuses.some((s) => s === "error")) return "error";
    if (statuses.length > 0 && statuses.every((s) => s === "stopped")) return "stopped";
    return "done";
  }

  /** Finalize the parent occurrence once its child counter reaches zero. Owns
   *  the single `runner.completeRun(key)` call for the whole fire (decision 4a). */
  function finalizeParent(parent: ParentState): void {
    if (parent.finalized) return;
    parent.finalized = true;
    const cfg = deps.config();
    persisted(
      parent.parentRunId,
      storeFinishParentRun(parent.scopeBase, parent.parentRunId, {
        status: aggregateStatus(parent.statuses),
        findings: parent.findings,
        ...(parent.warning ? { warning: parent.warning } : {}),
        retention: cfg.retention,
      }),
    );
    parents.delete(parent.parentRunId);
    // A targeted `runWorkItem` parent holds no runner slot (it never called
    // `runner.begin`); releasing here would corrupt a concurrent batch fire's
    // slot for the same key. See change: work-source-seam.
    if (parent.runnerManaged !== false) runner.completeRun(parent.key);
    log(`[engine] parent run ${parent.parentRunId} finalized (${parent.key})`);
  }

  /**
   * Finalize ONE child record and decrement its parent counter. Does NOT call
   * `runner.completeRun` — only parent finalization does (decision 4a). Idempotent
   * via `ctx.finalized`.
   */
  function finalizeChild(
    ctx: RunContext,
    fin: { status: RunStatus; result?: string; error?: string },
  ): boolean {
    if (ctx.finalized) return false;
    ctx.finalized = true;
    const cfg = deps.config();
    // Decide synchronously, persist write-behind: the exactly-once decision is
    // taken on in-memory state; `findings` comes from the same helper the store
    // uses. See change: fix-automation-run-store-eventloop-block (D2).
    persisted(
      ctx.runId,
      storeFinishRun(ctx.scopeBase, ctx.runId, {
        status: fin.status,
        ...(fin.result !== undefined ? { result: fin.result } : {}),
        ...(fin.error ? { error: fin.error } : {}),
        retention: cfg.retention,
        parentRunId: ctx.parentRunId,
      }),
    );
    removePending(ctx);
    // Release a work-source lease from the terminal status: `done` drops the
    // item (ack); error/stopped/death return it to the pool (nack). Stale/
    // expired tokens are no-ops inside the source. See change:
    // automation-work-source-fanout.
    if (ctx.lease) {
      try {
        if (fin.status === "done") ctx.lease.source.ack(ctx.lease.token);
        else ctx.lease.source.nack(ctx.lease.token);
      } catch (e) {
        warn(`[engine] lease release failed for ${ctx.runId}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    const findings = findingsFor(fin.result, fin.status);
    const parent = parents.get(ctx.parentRunId);
    if (parent) {
      parent.remaining -= 1;
      parent.statuses.push(fin.status);
      parent.findings += findings;
      if (parent.remaining <= 0) finalizeParent(parent);
    } else {
      // Defensive: a child with no tracked parent releases the slot directly.
      // Unreachable for a targeted `runWorkItem` run: its parent is inserted
      // BEFORE spawnChild, has `remaining: 1`, and is deleted only by
      // `finalizeParent` triggered by THIS child's own (idempotent) finalize —
      // so the parent is always present here for the targeted path, and this
      // branch never releases a runner slot on its behalf. See change:
      // work-source-seam.
      runner.completeRun(ctx.key);
    }
    return true;
  }

  /**
   * Stop ONE child: terminate its process then finalize it `stopped`. When the
   * child is still in the spawn→register window (no sessionId, no token), record
   * `stopRequested` so the spawn continuation aborts on token arrival
   * (decision 7a) — do NOT finalize yet, or the parent counter would drop a
   * child that later registers and runs on.
   */
  async function stopChild(ctx: RunContext): Promise<StopOutcome> {
    if (ctx.stopInFlight !== undefined) return ctx.stopInFlight;
    if (ctx.finalized) return "not-found";
    if (ctx.sessionId || ctx.spawnToken) {
      // Set synchronously so a concurrent Stop (child or parent cascade) joins
      // this attempt instead of issuing a second abort. Guard the await: a
      // rejected abort MUST NOT skip finalization, or the child's lease would
      // never be released. See change: automation-work-source-fanout.
      ctx.stopStartedAt = deps.now?.() ?? Date.now();
      ctx.stopInFlight = abortWithOutcome(ctx.runId, {
        ...(ctx.sessionId ? { sessionId: ctx.sessionId } : {}),
        ...(ctx.spawnToken ? { spawnToken: ctx.spawnToken } : {}),
      }).then((outcome) => {
        finalizeChild(ctx, { status: "stopped", result: "_(stopped by user)_", error: reasonFor(outcome) });
        return outcome;
      });
      return ctx.stopInFlight;
    }
    // Spawn window: no handle yet — defer the kill to the spawn continuation.
    // Nothing is verified yet, so the honest answer is `unconfirmed`.
    ctx.stopRequested = true;
    return "unconfirmed";
  }

  /**
   * Terminate via the host hook and report the honest outcome (design D4):
   * only a host-reported `confirmed-dead` is `killed`; a missing hook, a
   * missing `onResult` call (untrusted no-op) or a rejection is `unconfirmed`.
   */
  async function abortWithOutcome(
    runId: string,
    target: { sessionId?: string; spawnToken?: string },
  ): Promise<StopOutcome> {
    if (!deps.abortSpawnedRun) return "unconfirmed";
    let outcome: StopOutcome = "unconfirmed";
    try {
      await deps.abortSpawnedRun({
        ...target,
        onResult: (r) => {
          outcome = r.outcome === "confirmed-dead" ? "killed" : "unconfirmed";
        },
      });
    } catch (e) {
      warn(`[engine] abort failed for ${runId}: ${e instanceof Error ? e.message : String(e)}`);
      return "unconfirmed";
    }
    return outcome;
  }

  function isTracked(runId: string): boolean {
    if (parents.has(runId)) return true;
    const ctx = findByRunId(runId);
    return !!ctx && !ctx.finalized;
  }

  function scopeBaseFor(a: DiscoveredAutomation): string {
    // The run store lives under the same scope base the automation was found
    // in. Folder automations carry their repo root via `dir` (…/.pi/automation
    // /<name>); strip the trailing `.pi/automation/<name>` to recover the base.
    const marker = path.join(".pi", "automation");
    const idx = a.dir.indexOf(marker);
    if (idx >= 0) return a.dir.slice(0, idx).replace(/[/\\]+$/, "");
    return a.scope === "global" ? homeDir : a.dir;
  }

  const runner: Runner = createRunner({
    startRun: (automation, ctx) => {
      const r = startRunFor(automation, ctx);
      return r ? { runId: r.runId } : null;
    },
    log,
    warn,
  });

  const scheduler = createScheduler({
    registry,
    onFire: (automation, ctx) => runner.fire(automation, ctx),
    now: deps.now,
    log,
    warn,
  });

  // Stale-run reaper backstop timer. Sweeps on an interval; also callable
  // directly (reapStaleRuns) for tests. See change:
  // finalize-automation-run-on-session-death.
  const REAP_INTERVAL_MS = 60_000;
  // A hung host abort must not hold a slot forever: the reaper leaves a run being
  // stopped alone for this long, then finalizes it.
  const STOP_GRACE_MS = 60_000;
  let reapTimer: ReturnType<typeof setInterval> | null = null;

  /** Spawn one child session for a resolved child spec. */
  function spawnChild(
    parent: ParentState,
    childAutomation: DiscoveredAutomation,
    actionLabel: string,
    runCwd: string,
    resolved: ReturnType<typeof resolveModel>,
    vis: Visibility,
    fireCtx: FireContext | undefined,
    /** Work-source extras: the lease this child holds + its idempotency key. */
    extra?: { lease?: { source: WorkSource; token: string }; idempotencyKey?: string },
  ): void {
    let ctx: RunContext | undefined;
    try {
    // Build the dispatch BEFORE writing the child record so a dispatch/registry
    // throw leaves no orphan `running` record behind (nothing to finalize).
    const dispatch = buildRunDispatch(childAutomation, resolveRegistry(), fireCtx);
    const promptText = dispatch.kind === "prompt" ? dispatch.text : "";
    if (dispatch.kind === "refused") {
      ctx = makeRunContext(parent, {
        actionLabel,
        automation: childAutomation,
        cwd: normalize(runCwd),
        promptText: "",
        ...(extra?.lease ? { lease: extra.lease } : {}),
        ...(extra?.idempotencyKey ? { idempotencyKey: extra.idempotencyKey } : {}),
      });
      throw new Error(dispatch.reason);
    }

    ctx = makeRunContext(parent, {
      actionLabel,
      automation: childAutomation,
      cwd: normalize(runCwd),
      promptText,
      ...(extra?.lease ? { lease: extra.lease } : {}),
      ...(extra?.idempotencyKey ? { idempotencyKey: extra.idempotencyKey } : {}),
      ...(dispatch.kind === "event"
        ? {
            emitEvent: {
              eventType: dispatch.eventType,
              ...(dispatch.data ? { data: dispatch.data } : {}),
              ...(dispatch.completion ? { completion: dispatch.completion } : {}),
            },
          }
        : {}),
      ...(resolved.error ? { modelError: resolved.error } : {}),
    });
    // Non-optional alias so the async closures see a defined RunContext (the
    // outer `ctx` is `| undefined` only for the synchronous-setup catch below).
    const c: RunContext = ctx;
    enqueuePending(c);

    void deps
      .spawnSession({
        cwd: runCwd,
        // An ACP agent owns its model: never pass one alongside `agent`.
        ...(childAutomation.config!.agent
          ? { agent: childAutomation.config!.agent }
          : resolved.model
            ? { model: resolved.model }
            : {}),
        mode: childAutomation.config!.mode,
        sandbox: childAutomation.config!.sandbox,
        // `name` → `--name` (core-reserved ref key, travels as a top-level opt).
        name: runSessionName(parent.name, c.startedAt),
        // Automation identity lives only inside its own ref now; the host merges
        // `kind`/`automationRun`/`lifecyclePolicy` onto the session verbatim.
        // `lifecyclePolicy:"ephemeral"` keeps the reaper/caps producers real
        // (was stamped by the removed host automation arm). See change:
        // detach-automation-goal-from-core.
        pluginRef: {
          kind: "automation",
          // Generic core marker: off-board unless `vis` is "shown".
          // See change: decouple-automation-plugin-core-hooks.
          backgroundRun: { visibility: vis },
          automationRun: {
            name: parent.name,
            runId: c.runId,
            visibility: vis,
            // Scope the run belongs to — orphan Stop requires it to match the
            // request. See change: polish-automation-board (design D2).
            scope: childAutomation.scope,
            ...(extra?.idempotencyKey ? { idempotencyKey: extra.idempotencyKey } : {}),
          },
          lifecyclePolicy: "ephemeral",
        },
        // Machine-fronted, one-shot: opt out of recovery + finalize on WS close
        // (replaces core's former `kind==="automation"` lifecycle branches).
        // `archiveOnEnd`: disposable once ended, hidden or shown — the run's
        // durable output is its run record + result.md, which the Automation
        // view reads. See change: archive-service-sessions-on-end.
        lifecycle: { recover: false, finalizeOnSocketClose: true, archiveOnEnd: true },
        // Unattended: a run's ask_user question must not silently expire at the
        // global timeout; it stays answerable until answered, stopped or reaped.
        // See change: add-pending-question-stack (D11).
        scope: { extensionConfig: { "pi-dashboard": { askUserPromptTimeoutSeconds: "0" } } },
      })
      .then((res) => {
        if (!res.success) {
          warn(`[engine] spawn failed for ${c.key}/${c.runId}: ${res.message ?? "unknown"}`);
          finalizeChild(c, { status: "error", error: res.message ?? "session start failed" });
          return;
        }
        // Capture the process handle so Stop can kill the child even before its
        // session registers. See change: fix-automation-stop-zombie-runs.
        if (res.spawnToken) c.spawnToken = res.spawnToken;
        // Spawn-window guard (decision 7a): a stop landed before the token
        // arrived — abort now with the freshly returned token + finalize stopped.
        if (c.stopRequested && !c.finalized) {
          if (deps.abortSpawnedRun) {
            // Fire-and-forget, but a rejected abort MUST NOT surface as an
            // unhandled rejection after the lease is released. See change:
            // automation-work-source-fanout.
            void deps
              .abortSpawnedRun({
                ...(c.sessionId ? { sessionId: c.sessionId } : {}),
                ...(res.spawnToken ? { spawnToken: res.spawnToken } : {}),
              })
              .catch((e) =>
                warn(
                  `[engine] spawn-window abort failed for ${c.runId}: ${e instanceof Error ? e.message : String(e)}`,
                ),
              );
          }
          // The Stop already answered `unconfirmed`; the record says so too.
          // See change: polish-automation-board (design D4).
          finalizeChild(c, {
            status: "stopped",
            result: "_(stopped by user)_",
            error: SPAWN_WINDOW_STOP_REASON,
          });
        }
      })
      .catch((e) => {
        // A rejected spawn promise MUST still finalize the child + decrement the
        // parent, else the fire never completes. See change: add-automation-plugin (CR).
        warn(`[engine] spawn threw for ${c.key}/${c.runId}: ${e instanceof Error ? e.message : String(e)}`);
        finalizeChild(c, { status: "error", error: e instanceof Error ? e.message : String(e) });
      });

    log(`[engine] started child run ${c.runId} (${c.key}) model=${resolved.model || "(default)"}`);
    } catch (e) {
      // Synchronous setup failure (child-record write, dispatch build) AFTER the
      // item was leased. Release the lease + settle this child so the fire never
      // strands a leased-but-unspawned item or a parent counter. See change:
      // automation-work-source-fanout.
      warn(`[engine] child setup failed for ${parent.key}: ${e instanceof Error ? e.message : String(e)}`);
      const failed = ctx;
      const err = e instanceof Error ? e.message : String(e);
      // Defer the settle to a microtask: startRunFor runs INSIDE runner.begin
      // BEFORE it records the parent as active, so finalizing synchronously here
      // would call runner.completeRun on a not-yet-active key (a no-op) and then
      // begin would pin the finished parent as active forever. A microtask runs
      // after begin's active.set. See change: automation-work-source-fanout.
      queueMicrotask(() => {
        if (failed) {
          finalizeChild(failed, { status: "error", error: err });
          return;
        }
        if (extra?.lease) {
          try {
            extra.lease.source.nack(extra.lease.token);
          } catch {
            /* best-effort */
          }
        }
        parent.remaining -= 1;
        parent.statuses.push("error");
        if (parent.remaining <= 0) finalizeParent(parent);
      });
    }
  }

  /**
   * Resolve + lease + spawn for a `schedule.batch` work-source fan-out. Leases
   * up to `bound` items and spawns one child per leased handle. Empty vend →
   * completed no-op; `next` throw → errored, nothing leased. Excess items are
   * left unleased (deferred to a later fire) — no truncation warning.
   */
  function startWorkSourceFire(
    automation: DiscoveredAutomation,
    sourceId: string,
    env: {
      cfg: EngineConfig;
      scopeBase: string;
      runCwd: string;
      vis: Visibility;
      resolved: ReturnType<typeof resolveModel>;
      bound: number;
      firedAt?: number;
    },
  ): { runId: string } | null {
    const { cfg, scopeBase, runCwd, vis, resolved, bound } = env;

    const settleParent = (status: RunStatus): void => {
      const rec = storeStartParentRun(scopeBase, automation.name, {});
      persisted(rec.runId, storeFinishParentRun(scopeBase, rec.runId, { status, findings: 0, retention: cfg.retention }));
    };

    const source = workSources.get(sourceId);
    if (!source) {
      // Defensive: schema isolates an unknown `on.source`, so a live source
      // should always resolve here. Settle errored + lease nothing.
      warn(`[engine] work source "${sourceId}" not registered for ${automation.name}`);
      settleParent("error");
      return null;
    }

    let handles: LeasedHandle[];
    try {
      handles = source.next(bound);
    } catch (e) {
      warn(
        `[engine] work source "${sourceId}" next() failed for ${automation.name}: ${e instanceof Error ? e.message : String(e)}`,
      );
      settleParent("error");
      return null;
    }

    if (handles.length === 0) {
      settleParent("done"); // completed no-op
      log(`[engine] work-source fire ${automation.name} vended 0 items (no-op)`);
      return null;
    }

    // The single `action:` (schema-guaranteed for schedule.batch) + its label.
    const base = resolveChildren(automation, 1).specs[0];
    if (!base) {
      // Defensive: schema guarantees a single action, but if resolution yields
      // nothing we must RETURN the already-leased items or they strand until
      // the visibility timeout (a source without an expiry sweep never frees them).
      for (const h of handles) source.nack(h.leaseToken);
      settleParent("error");
      return null;
    }

    const parentRec = storeStartParentRun(scopeBase, automation.name, {});
    const parent: ParentState = {
      parentRunId: parentRec.runId,
      key: automationKey(automation),
      scopeBase,
      name: automation.name,
      remaining: handles.length,
      statuses: [],
      findings: 0,
      finalized: false,
    };
    parents.set(parent.parentRunId, parent);

    const firedAt = env.firedAt ?? (deps.now?.() ?? Date.now());
    for (const handle of handles) {
      // Per-child automation view carrying the single action; each child
      // resolves its OWN `${{trigger}}` from its leased item (per-child ctx).
      const childAutomation: DiscoveredAutomation = {
        ...automation,
        config: { ...automation.config!, action: base.action, actions: undefined },
      };
      const childCtx: FireContext = { firedAt, value: handle.item };
      spawnChild(parent, childAutomation, base.actionLabel, runCwd, resolved, vis, childCtx, {
        lease: { source, token: handle.leaseToken },
        idempotencyKey: handle.idempotencyKey,
      });
    }

    log(
      `[engine] started parent run ${parentRec.runId} (${parent.key}) work-source children=${handles.length}`,
    );
    return { runId: parentRec.runId };
  }

  /**
   * TARGETED single-item fan-out (`Engine.runWorkItem`). Leases the ONE item
   * addressed by `key` through the source's optional `take`, then spawns exactly
   * one child for it — the same child path a batch fire uses, so the item rides
   * `${{trigger}}` and the action resolves against it identically.
   *
   * The LEASE is the single-flight guard: `take` returns null when the item is
   * already leased (by a batch fire or an earlier targeted run) and this reports
   * `in_flight`. No `pending`-registry scan, no second dispatch path.
   * See change: work-source-seam.
   */
  async function runWorkItem(
    automation: DiscoveredAutomation,
    key: string,
  ): Promise<{ ok: boolean; runId?: string; reason?: "in_flight" | "unsupported"; error?: string }> {
    if (!automation.valid || !automation.config) return { ok: false, error: "automation invalid" };
    const on = automation.config.on;
    const sourceId = on.kind === "schedule.batch" && typeof on.source === "string" ? on.source : undefined;
    if (!sourceId) return { ok: false, reason: "unsupported", error: "automation has no work source" };
    const source = workSources.get(sourceId);
    if (!source) return { ok: false, error: `work source "${sourceId}" not registered` };
    if (typeof source.take !== "function") {
      return { ok: false, reason: "unsupported", error: `work source "${sourceId}" cannot address items by key` };
    }

    const cfg = deps.config();
    const scopeBase = scopeBaseFor(automation);
    const wsCtx: WorkSourceContext = { cwd: scopeBase };
    let handle: LeasedHandle | null;
    try {
      handle = await source.take(key, wsCtx);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      warn(`[engine] work source "${sourceId}" take(${key}) failed: ${msg}`);
      return { ok: false, error: msg };
    }
    if (!handle) {
      log(`[engine] work item ${key}: unavailable (leased or gone); refusing`);
      return { ok: false, reason: "in_flight" };
    }

    const base = resolveChildren(automation, 1).specs[0];
    if (!base) {
      try {
        source.nack(handle.leaseToken);
      } catch {
        /* best-effort */
      }
      return { ok: false, error: "automation resolves no action" };
    }

    // Every synchronous setup step between a successful `take` and `spawnChild`
    // (model resolution via the caller's `aliases`, the parent-run fs write) can
    // throw. On any throw the lease MUST be released, or a source without lease
    // expiry strands the item unavailable forever. See change: work-source-seam.
    try {
      const vis = effectiveVisibility(automation, cfg.defaultVisibility);
      const resolved = resolveModel(automation.config.model, {
        defaultModel: cfg.defaultModel,
        aliases: deps.aliases?.(),
      });
      const parentRec = storeStartParentRun(scopeBase, automation.name, {});
      const parent: ParentState = {
        parentRunId: parentRec.runId,
        key: automationKey(automation),
        scopeBase,
        name: automation.name,
        remaining: 1,
        statuses: [],
        findings: 0,
        finalized: false,
        // Targeted run: bypasses the runner, so its finalize must not release a
        // runner slot it never acquired. See change: work-source-seam.
        runnerManaged: false,
      };
      parents.set(parent.parentRunId, parent);

      const childAutomation: DiscoveredAutomation = {
        ...automation,
        config: { ...automation.config, action: base.action, actions: undefined },
      };
      const childCtx: FireContext = { firedAt: deps.now?.() ?? Date.now(), value: handle.item };
      spawnChild(parent, childAutomation, base.actionLabel, scopeBase, resolved, vis, childCtx, {
        lease: { source, token: handle.leaseToken },
        idempotencyKey: handle.idempotencyKey,
      });
      return { ok: true, runId: parent.parentRunId };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      warn(`[engine] work item ${key}: setup failed after lease, releasing: ${msg}`);
      try {
        source.nack(handle.leaseToken);
      } catch {
        /* best-effort */
      }
      return { ok: false, error: msg };
    }
  }

  function startRunFor(automation: DiscoveredAutomation, fireCtx?: FireContext): { runId: string } | null {
    if (!automation.valid || !automation.config) return null;
    const cfg = deps.config();
    const scopeBase = scopeBaseFor(automation);
    const runCwd = scopeBase; // phase-1: run in the scope base (local mode)
    const vis = effectiveVisibility(automation, cfg.defaultVisibility);

    // Resolve the model ONCE for the whole fire (decision 4.1).
    const resolved = resolveModel(automation.config.model, {
      defaultModel: cfg.defaultModel,
      aliases: deps.aliases?.(),
    });

    const bound = effectiveBound(
      automation,
      cfg.maxConcurrentSpawns ?? DEFAULT_MAX_CONCURRENT_SPAWNS,
    );

    // ── Work-source fan-out (`schedule.batch`) ────────────────────────────
    // The concurrency policy already admitted this fire (the runner drops a
    // skipped/queued fire BEFORE calling startRunFor), so leasing here can
    // never strand items for a non-proceeding fire. One child per leased item;
    // each child resolves its OWN `${{trigger}}` from its item.
    const workSourceId =
      automation.config.on.kind === "schedule.batch" && typeof automation.config.on.source === "string"
        ? automation.config.on.source
        : undefined;
    if (workSourceId) {
      return startWorkSourceFire(automation, workSourceId, {
        cfg,
        scopeBase,
        runCwd,
        vis,
        resolved,
        bound,
        firedAt: fireCtx?.firedAt,
      });
    }

    const { specs, truncated } = resolveChildren(automation, bound);
    if (specs.length === 0) return null; // defensive: schema forbids this
    const warning =
      truncated > 0
        ? `bounded to ${bound} concurrent session(s); ${truncated} child(ren) not started`
        : undefined;

    const parentRec = storeStartParentRun(scopeBase, automation.name, {
      ...(warning ? { warning } : {}),
    });
    const parent: ParentState = {
      parentRunId: parentRec.runId,
      key: automationKey(automation),
      scopeBase,
      name: automation.name,
      remaining: specs.length,
      statuses: [],
      findings: 0,
      ...(warning ? { warning } : {}),
      finalized: false,
    };
    parents.set(parent.parentRunId, parent);

    for (const spec of specs) {
      // Per-child automation view so `buildRunDispatch` reads THIS child's
      // action (decision 4.2).
      const childAutomation: DiscoveredAutomation = {
        ...automation,
        config: { ...automation.config, action: spec.action, actions: undefined },
      };
      spawnChild(parent, childAutomation, spec.actionLabel, runCwd, resolved, vis, fireCtx);
    }

    log(`[engine] started parent run ${parentRec.runId} (${parent.key}) children=${specs.length}`);
    return { runId: parentRec.runId };
  }

  return {
    scheduler,
    runner,
    registry,
    workSources,
    runWorkItem,
    get actionRegistry() { return resolveRegistry(); },

    start(): void {
      this.refresh();
      if (!reapTimer) {
        reapTimer = setInterval(() => {
          void sweep({ scheduled: true }).catch((e) =>
            warn(`[engine] reaper sweep failed: ${e instanceof Error ? e.message : String(e)}`),
          );
        }, REAP_INTERVAL_MS);
        if (typeof reapTimer.unref === "function") reapTimer.unref();
      }
    },

    reapStaleRuns: () => sweep({ scheduled: false }),
    flushPersistence: () => drainRunStore(),

    refresh(): void {
      const scopes = deps.listScopes();
      const all: DiscoveredAutomation[] = [];
      for (const s of scopes) {
        all.push(
          ...scanAutomations(
            {
              ...(s.scope === "folder" ? { repoRoot: s.base, scanFolder: true, scanGlobal: false } : {}),
              ...(s.scope === "global" ? { homeDir: s.base, scanGlobal: true, scanFolder: false } : {}),
            },
            registry.kinds(),
            resolveRegistry().ids(),
            workSources.ids(),
          ),
        );
      }
      const changed = scheduler.armAll(all);
      const summary = `[engine] armed ${scheduler.armedKeys().length} automation(s) across ${scopes.length} scope(s)`;
      if (changed || summary !== lastArmSummary) log(summary);
      lastArmSummary = summary;
    },

    startRunFor,

    pendingForCwd(cwd: string): RunContext | undefined {
      return firstUndeliveredForCwd(cwd);
    },

    pendingForRunId(runId: string): RunContext | undefined {
      return firstUndeliveredForRunId(runId);
    },

    onSessionRegistered(sessionId: string, cwd: string): void {
      const ctx = firstUndeliveredForCwd(cwd);
      if (!ctx) return;
      ctx.sessionId = sessionId;
      ctx.delivered = true;
      // Persist the child's sessionId on disk for the monitor link (decision 4c).
      persisted(ctx.runId, storeSetSessionId(ctx.scopeBase, ctx.runId, sessionId, ctx.parentRunId));
      log(`[engine] delivering action to run ${ctx.runId} (session ${sessionId})`);
    },

    onSessionRegisteredForRun(sessionId: string, runId: string): void {
      const ctx = firstUndeliveredForRunId(runId);
      if (!ctx) return;
      ctx.sessionId = sessionId;
      ctx.delivered = true;
      // Persist the child's sessionId on disk for the monitor link (decision 4c).
      persisted(ctx.runId, storeSetSessionId(ctx.scopeBase, ctx.runId, sessionId, ctx.parentRunId));
      log(`[engine] delivering action to run ${ctx.runId} (session ${sessionId})`);
    },

    async stopRun(runId: string): Promise<StopOutcome | null> {
      // Parent stop: cascade to every live child (decision 7). The child
      // counter finalizes the parent once the last child terminates.
      const parent = parents.get(runId);
      if (parent) {
        const children = [...pending.values()]
          .flat()
          .filter((c) => c.parentRunId === runId && !c.finalized);
        if (children.length === 0) return null;
        const outcomes = await Promise.all(children.map((c) => stopChild(c)));
        log(`[engine] parent run ${runId} stop cascaded to ${children.length} child(ren)`);
        return combineOutcomes(outcomes);
      }
      // Child (or legacy flat) stop: terminate only that run. A run already
      // finalized was removed from `pending`, so this is a no-op — idempotent.
      const ctx = findByRunId(runId);
      if (!ctx || ctx.finalized) return null;
      const outcome = await stopChild(ctx);
      log(`[engine] run ${ctx.runId} stopped (${ctx.key}) outcome=${outcome}`);
      return outcome;
    },

    bootedAt,
    isTracked,
    trackedScopeBase(runId: string): string | undefined {
      const parent = parents.get(runId);
      if (parent) return parent.scopeBase;
      const ctx = findByRunId(runId);
      return ctx && !ctx.finalized ? ctx.scopeBase : undefined;
    },
    isOrphaned(rec): boolean {
      return rec.status === "running" && !isTracked(rec.runId) && rec.startedAt < bootedAt;
    },

    onSessionEnded(sessionId: string, result: string): void {
      const found = findBySession(sessionId);
      if (!found || found.finalized) return;
      const spawnToken = found.spawnToken;
      finalizeChild(found, {
        status: found.modelError ? "error" : "done",
        result,
        ...(found.modelError ? { error: found.modelError } : {}),
      });
      // Terminate the now-idle persistent `--mode rpc` session (it does not
      // self-exit on agent_end). Graceful: send a clean-exit hint + escalate
      // via the kill ladder in the host hook. Runs AFTER removePending so any
      // self-triggered end signal is a no-op (idempotent). Fire-and-forget —
      // finalization already happened. See change: fix-automation-stop-zombie-runs.
      if (deps.abortSpawnedRun) {
        void deps.abortSpawnedRun({
          sessionId,
          ...(spawnToken ? { spawnToken } : {}),
          graceful: true,
        });
      }
      log(`[engine] run ${found.runId} ended (${found.key})`);
    },

    onSessionDeath(sessionId: string, result?: string): void {
      const found = findBySession(sessionId);
      if (!found || found.finalized) return; // unknown or already finalized — no-op
      const spawnToken = found.spawnToken;
      const buffered = (result ?? "").trim();
      if (buffered.length > 0) {
        finalizeChild(found, {
          status: found.modelError ? "error" : "done",
          result: buffered,
          ...(found.modelError ? { error: found.modelError } : {}),
        });
      } else {
        finalizeChild(found, {
          status: "error",
          error: found.modelError ?? "session ended before completion",
          result: "_(session ended before completion)_",
        });
      }
      // The session is already gone (WS closed / heartbeat expired). Best-effort
      // hard-kill any surviving process so a hung rpc session cannot linger.
      // Runs after removePending, so a later end signal is a no-op (idempotent).
      if (deps.abortSpawnedRun) {
        void deps.abortSpawnedRun({ sessionId, ...(spawnToken ? { spawnToken } : {}) });
      }
      log(`[engine] run ${found.runId} finalized on session death (${found.key})`);
    },

    dispose(): void {
      disposed = true;
      scheduler.disposeAll();
      if (reapTimer) {
        clearInterval(reapTimer);
        reapTimer = null;
      }
      pending.clear();
      parents.clear();
    },
  };
}
