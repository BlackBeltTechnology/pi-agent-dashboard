// Forked from pi-blackhole v0.6.0 src/om/consolidation.ts (MIT, © 2026 k0valik).
/**
 * Consolidation pipeline — observer → reflector → dropper with fallback retry.
 *
 * Upstream: https://github.com/elpapi42/pi-observational-memory (src/hooks/consolidation-trigger.ts)
 * Modified by pi-vcc-om:
 * - Each stage retries through fallback models when any error occurs.
 * - All errors record cooldown (so the failed model is skipped next iteration).
 * - 30s retry gate prevents repeated failed runs (isConsolidationRetryGated).
 */

import type { ModelThinkingLevel } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { observedPrefixIndex } from "../core/observation-boundary.js";
import { matchesSkippedProvider } from "../core/provider-skip.js";
import type { SubagentContextLike } from "../core/subagent-detector.js";
import { isManualMode } from "../core/unified-config.js";
import {
  coverageTierForObservation,
  observationToDropperLine,
  reflectionCoverageMap,
} from "./agents/dropper/coverage.js";
import { maxDropCountForPool, selectDropCandidates } from "./agents/dropper/selection.js";
import { OBSERVER_SYSTEM } from "./agents/observer/prompts.js";
import type { ConfiguredModel } from "./config.js";
import { debugLog, withDebugLogContext } from "./debug-log.js";
import {
  buildExistingObservationsSummary,
  buildObservationsCoverageData,
  buildObservationsDroppedData,
  buildObservationsRecordedData,
  buildObservationsUnanchoredData,
  buildReflectionsRecordedData,
  type Entry,
  earlierCoverageMarkerId,
  entryIndexForId,
  findLastCompactionIndex,
  foldLedger,
  fullProjection,
  isSourceEntry,
  latestCoverageIndex,
  latestCoverageMarkerId,
  livePoolObservations,
  makeReflectionRenderer,
  type Observation,
  OM_OBSERVATIONS_COVERAGE,
  OM_OBSERVATIONS_DROPPED,
  OM_OBSERVATIONS_RECORDED,
  OM_OBSERVATIONS_UNANCHORED,
  OM_REFLECTIONS_RECORDED,
  observationPoolTokens,
  observationsCreatedAfterIndex,
  observationToSummaryLine,
  type Reflection,
  rawTokensAfterIndex,
  rawTokensSinceDropCoverage,
  rawTokensSinceObservationCoverage,
  rawTokensSinceReflectionCoverage,
  reflectionsCreatedAfterIndex,
  renderOptionsFromConfig,
  selectExistingReflections,
  selectPriorObservations,
  selectPriorReflections,
  type WorkerUsage,
} from "./ledger/index.js";
import { effectiveContextWindow } from "./model-budget.js";
import {
  isObservationChunkPending,
  type PendingOMState,
  readPendingState,
  savePendingDropped,
  savePendingObservation,
  savePendingObservationCoverage,
  savePendingReflection,
  savePendingUnanchored,
} from "./pending.js";
import {
  WORKER_TURN_HEADROOM_TOKENS,
  workerInputBudget,
  workerOutputAllowance,
  workerStaticPromptTokens,
} from "./prompt-budget.js";
import { withProviderAttributionHeaders } from "./provider-stream.js";
import {
  type ConsolidationWorker,
  getDiscardedCount,
  isCooldownWorthyError,
  isDeterministicError,
  isRetryableError,
  isStaleExtensionContextError,
  WorkerStreamError,
  workerStreamErrorMessage,
} from "./retryable-error.js";
import type { ResolveResult, Runtime, RuntimeGeneration } from "./runtime.js";
import { serializeSourceAddressedBranchEntries } from "./serialize.js";
// biome-ignore lint/suspicious/noImportCycles: upstream consolidation <-> shutdown-observe cycle, kept for path parity (FORK.md)
import { observeTailOnShutdown } from "./shutdown-observe.js";
import { estimateEntryTokens, estimateStringTokens } from "./tokens.js";
import { runWorkerAttempt, WorkerAttemptTimeoutError } from "./worker-attempt.js";
import { workerCacheKey } from "./worker-cache-key.js";
import { modelIdentity, WorkerUsageTracker, workerDiagnostics } from "./worker-usage.js";

export type ResolvedModel = Extract<ResolveResult, { ok: true }>;

/**
 * Identity a size-skip records (and the shrink pass re-offers): a
 * candidate's skip keys its config, which a registry may normalize on
 * resolve — keying the resolved model instead would miss on unskip and waste
 * the shrink. A session model keys its resolved identity.
 */
function oversizedIdentityForSkip(
  resolved: ResolvedModel,
): { provider: string; id: string } | undefined {
  if (resolved.source === "candidate") {
    const cfg = resolved.candidateConfig;
    return typeof cfg.provider === "string" && typeof cfg.id === "string"
      ? { provider: cfg.provider, id: cfg.id }
      : undefined;
  }
  const model = resolved.model as { provider?: unknown; id?: unknown };
  return typeof model.provider === "string" && typeof model.id === "string"
    ? { provider: model.provider, id: model.id }
    : undefined;
}

export type ConsolidationCtx = {
  cwd: string;
  hasUI: boolean;
  ui?: {
    notify: (message: string, type?: "warning" | "info" | "error") => void;
  };
  model: unknown;
  modelRegistry: any;
  sessionManager: {
    getBranch: () => unknown;
    getSessionId: () => string;
    isPersisted?: () => boolean;
  };
};

type StageOutcome = "continue" | "abort";

type ReflectorStageResult = {
  outcome: StageOutcome;
  sameRunReflections: Reflection[];
  effectiveReflectionCoverageId?: string;
};

// Max attempts per stage (primary + all fallbacks the runtime will try internally).
// Each call to resolveModel tries all non-cooldown candidates.  If the agent throws
// a retryable error, we record cooldown and call resolveModel again (up to this many times).
const MAX_STAGE_ATTEMPTS = 10;

/**
 * How many drain batches one observer pipeline run may add after its initial
 * batch. The backlog beyond this bound waits for the next cycle with the
 * cursor at the last delivered entry — a delay, never a loss (F1 of
 * work_docs/plan-observer-coverage-completion.md).
 */
export const OBSERVER_DRAIN_MAX_BATCHES = 3;

/**
 * How many fit-to-window batches one reflector/dropper shrink pass may run
 * per stage invocation. The commit is all-or-nothing with the cursor unmoved
 * on any batch failure, so an unbounded fan-out burns a full worker call per
 * batch and still advances nothing when one batch flakes. Past this bound the
 * pass aborts upfront — no model call goes out, the backlog waits for the
 * next cycle with the cursor unmoved (a delay, never a loss) — and names the
 * remedy (a larger model, or a smaller input cap) in the log.
 */
export const WORKER_SHRINK_MAX_BATCHES = 8;

/**
 * Extra loop iterations one stage run may spend on size-skips above
 * MAX_STAGE_ATTEMPTS. A skip is cheap (no model call, just resolution), while
 * an attempt runs a model; conflating the two lets a long fallback chain of
 * too-small models starve the shrink-to-fit pass that exists for exactly that
 * record. Runs stay bounded by MAX_STAGE_ATTEMPTS either way.
 */
const MAX_SIZE_SKIP_CONTINUATIONS = 10;

function sourceEntriesAfter(entries: Entry[], index: number): Entry[] {
  return entries.slice(index + 1).filter(isSourceEntry);
}

/**
 * Cap source entries to maxTokens by keeping the OLDEST contiguous prefix,
 * walking forward until the token budget is exceeded.
 * Reuses estimateEntryTokens (the same estimator rawTokensAfterIndex uses for
 * the trigger) so the cap and the trigger never drift apart (#110).
 *
 * The prefix direction is a correctness requirement, not a preference: the
 * stage's coversUpToId is the last kept entry, so a suffix cap (newest first)
 * would let coverage claim the branch tip while the older entries it skipped
 * were never sent to the model — and never observed again. With a prefix,
 * everything from the cursor up to coversUpToId has been delivered, and the
 * rest stays in the backlog for the drain batches.
 */
export function capSourceEntriesToTokens(entries: Entry[], maxTokens: number): Entry[] {
  let totalTokens = 0;
  const kept: Entry[] = [];
  for (const entry of entries) {
    const estTokens = estimateEntryTokens(entry);
    if (totalTokens + estTokens > maxTokens) {
      // Prefix walk stops as soon as the budget is exceeded — except for the
      // first entry itself: a single oversized first entry is still included
      // (kept.length === 0) so a model that can fit it still makes progress.
      if (kept.length > 0) break;
      kept.push(entry);
      break;
    }
    kept.push(entry);
    totalTokens += estTokens;
  }
  return kept;
}

/**
 * Trim source entries from the tail until the serialized chunk fits
 * maxTokens, keeping prefix order. Bisected (logarithmic serializations),
 * not one-entry-at-a-time: a backlog of many small entries would otherwise
 * re-serialize the whole retained prefix per peeled entry on the compaction
 * hot path. Always retains at least one entry — a single oversized head
 * entry still reaches the fit check, which then skips it and aborts with
 * the cursor unmoved rather than claiming progress it cannot make.
 */
export function trimSerializedPrefix(entries: Entry[], maxTokens: number): Entry[] {
  if (entries.length === 0) return entries;
  const fits = (count: number): boolean =>
    estimateStringTokens(serializeSourceAddressedBranchEntries(entries.slice(0, count)).text) <=
    maxTokens;
  if (fits(entries.length)) return entries;
  let lo = 1;
  let hi = entries.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (fits(mid)) lo = mid;
    else hi = mid - 1;
  }
  return entries.slice(0, lo);
}

function appendEntry(
  pi: ExtensionAPI,
  runtime: Runtime,
  generation: RuntimeGeneration,
  customType: string,
  data: unknown,
): boolean {
  if (!runtime.isGenerationActive(generation)) return false;
  pi.appendEntry(customType, data);
  return true;
}

function mergeReflections(existing: Reflection[], additional: Reflection[]): Reflection[] {
  const seen = new Set(existing.map((reflection) => reflection.id));
  const merged = [...existing];
  for (const reflection of additional) {
    if (seen.has(reflection.id)) continue;
    seen.add(reflection.id);
    merged.push(reflection);
  }
  return merged;
}

/**
 * Extract all pending observations from accumulated batches that were recorded
 * after a given coverage ID (e.g., the last reflection or drop coverage ID).
 * This is needed in manual mode (pending-based) because the reflector/dropper may skip
 * a pipeline cycle, leaving unprocessed batches in observationBatches that
 * should still be served as "new" on subsequent runs.
 *
 * Coverage-inert unanchoredBatches are always included: they carry no
 * coverage point to compare, and keeping them out of worker inputs would
 * strand kept facts until the next recorded batch. Re-serving them on later
 * runs is duplication, not loss (fold dedups by content-hash id) — accepted
 * deliberately, since kept batches are rare and small.
 */
function pendingObservationsCreatedAfter(
  pending: PendingOMState,
  entries: Entry[],
  afterCoversUpToId: string | undefined,
): Observation[] {
  const batches = pending.observationBatches ?? [];
  const unanchored = (pending.unanchoredBatches ?? []).flatMap(
    (b: any) => (b.data as any)?.observations ?? [],
  );
  if (!afterCoversUpToId || entryIndexForId(entries, afterCoversUpToId) < 0) {
    return [...batches.flatMap((b: any) => (b.data as any)?.observations ?? []), ...unanchored];
  }
  const afterIdx = entryIndexForId(entries, afterCoversUpToId);
  const newObs: Observation[] = [];
  for (const batch of batches) {
    const batchIdx = entryIndexForId(entries, batch.coversUpToId);
    if (batchIdx >= 0 && batchIdx > afterIdx) {
      newObs.push(...((batch.data as any)?.observations ?? []));
    }
  }
  return [...newObs, ...unanchored];
}

/**
 * Every observation buffered in manual-mode pending state: recorded batches
 * plus coverage-inert unanchored batches. Shared by the observer/reflector/
 * dropper preamble merges so kept tail facts steer future runs instead of
 * sitting idle until flush.
 */
function pendingBufferedObservations(pending: PendingOMState): Observation[] {
  return [
    ...(pending.observationBatches ?? []).flatMap((b: any) => (b.data as any)?.observations ?? []),
    ...(pending.unanchoredBatches ?? []).flatMap((b: any) => (b.data as any)?.observations ?? []),
  ];
}

/**
 * Pressure gate for the dropper: the pool is full enough that it should be
 * pruned even though no new observation or reflection data has arrived.
 *
 * The basis is `observationsPoolMaxTokens` — the same maximum the footer
 * P gauge and `/context memory` divide by — not `reflectorInputMaxTokens`,
 * which only sizes reflector/dropper prompts. Both configured fractions have to
 * clear, so the effective trigger is
 * `max(dropperPressureThreshold, dropperPoolFullnessThreshold) × pool max`.
 * A threshold of `1.0` (the documented "off" value), or a non-positive pool
 * max, disables pressure entirely; the ordinary new-data trigger is
 * unaffected.
 */
function dropperPressureReached(config: Runtime["config"], poolTokens: number): boolean {
  const poolMax = config.observationsPoolMaxTokens;
  if (poolMax <= 0 || config.dropperPressureThreshold >= 1) return false;
  return (
    poolTokens / poolMax >= (config.dropperPoolFullnessThreshold ?? 0.1) &&
    poolTokens >= config.dropperPressureThreshold * poolMax
  );
}

/**
 * Identity of the live pool: its observation ids, sorted so the key does not
 * depend on branch order or on where an observation came from. Ids are assigned
 * once at write time and never rewritten, so the id set changing is the only
 * way the pool's contents can change — which is exactly what the pressure
 * retry guard needs to notice.
 */
function activePoolSignature(entries: Entry[], pending?: PendingOMState): string {
  const observationIds = livePoolObservations(entries, pending)
    .map((observation) => observation.id)
    .sort();
  return JSON.stringify(observationIds);
}

/**
 * True when this exact pool has already been pressure-pruned and came back
 * empty: `runDropperStage` binds the signature to the `"empty"` dropper cursor
 * precisely so repeated due-checks cannot re-issue the same model call against
 * a pool the dropper just declined to touch. Any pool change — a new
 * observation, or a drop from a cadence run — yields a different signature and
 * re-arms pressure.
 */
function matchesEmptyPressurePool(runtime: Runtime, poolSignature: string): boolean {
  const cursor = runtime.cursors?.dropper;
  return cursor?.state === "empty" && cursor.activePoolSignature === poolSignature;
}

/** Compaction is not observation progress. Persisted intent survives restart
 * and disabling the opt-in, without pretending a VCC bridge was observed. */
function preserveObserverSources(entries: Entry[], runtime: Runtime): boolean {
  return (
    runtime.config.tailBehavior === "unobserved" ||
    runtime.config.contextPressureFallback === "vcc" ||
    entries.some(
      (entry) =>
        entry.type === "compaction" &&
        entry.details &&
        typeof entry.details === "object" &&
        "om.preserveSourceHistory" in entry.details &&
        entry.details["om.preserveSourceHistory"] === true,
    )
  );
}

function observerStartIndex(entries: Entry[], runtime: Runtime): number {
  const preserve = preserveObserverSources(entries, runtime);
  const cursor = runtime.getCursor("observer");
  const cursorIndex = entryIndexForId(entries, cursor?.entryId);
  if (preserve) {
    const deliveredPrefix = observedPrefixIndex(entries);
    // Auto-mode cursors are only hints: after restart an older incomplete or
    // uncommitted run may have moved one beyond the durable branch prefix.
    // Replaying that gap is necessary for the next explicit range to connect.
    // Manual mode may use its persisted pending batches as its operational
    // resume point, but those batches never enter observedPrefixIndex.
    if (!isManualMode(runtime.config)) return deliveredPrefix;
    return Math.max(
      deliveredPrefix,
      cursorIndex >= 0 && isSourceEntry(entries[cursorIndex]) ? cursorIndex : -1,
    );
  }
  if (cursorIndex >= 0) return cursorIndex;

  const coverage = latestCoverageIndex(entries, OM_OBSERVATIONS_RECORDED);
  return coverage >= 0 ? coverage : findLastCompactionIndex(entries);
}

/** Cursor-aware stage-due check.  Uses cursors when available; falls back to
 *  legacy coverage markers when cursors are absent (cold start, fork recovery).
 *
 *  In compaction: "manual" mode, the branch has no OM markers — observations
 *  live in the per‑session pending file.  `pending` provides the pool fullness
 *  and new‑data visibility that the reflector/dropper checks need. */
export function anyStageDue(entries: Entry[], runtime: Runtime, pending?: PendingOMState): boolean {
  const config = runtime.config;
  const cursors = runtime.cursors ?? {};

  // ── Observer ──────────────────────────────────────────────────────────
  const observerDue = (() => {
    if (preserveObserverSources(entries, runtime))
      return (
        rawTokensAfterIndex(entries, observerStartIndex(entries, runtime)) >=
        config.observeAfterTokens
      );
    const cursor = cursors.observer;
    if (!cursor) {
      return rawTokensSinceObservationCoverage(entries) >= config.observeAfterTokens;
    }
    const idx = entryIndexForId(entries, cursor.entryId);
    const tokensSince =
      idx >= 0 ? rawTokensAfterIndex(entries, idx) : rawTokensSinceObservationCoverage(entries);
    return tokensSince >= config.observeAfterTokens;
  })();

  // ── Reflector ─────────────────────────────────────────────────────────
  const reflectorDue = (() => {
    const cursor = cursors.reflector;
    if (!cursor) {
      return rawTokensSinceReflectionCoverage(entries) >= config.reflectAfterTokens;
    }
    const idx = entryIndexForId(entries, cursor.entryId);
    if (idx < 0) {
      return rawTokensSinceReflectionCoverage(entries) >= config.reflectAfterTokens;
    }
    // Must have enough accumulated tokens before considering reflector
    const tokensSince = rawTokensAfterIndex(entries, idx);
    if (tokensSince < config.reflectAfterTokens) {
      return false;
    }
    // Check for new observation batches after the cursor
    for (let i = idx + 1; i < entries.length; i++) {
      const e = entries[i];
      if (e.type === "custom" && e.customType === OM_OBSERVATIONS_RECORDED) {
        // Skip if this marker's coversUpToId is at or before the cursor
        // — data it covers was already processed.
        const markerCoversUpTo: string | undefined = (e as any).data?.coversUpToId;
        if (markerCoversUpTo) {
          const markerCoversIdx = entryIndexForId(entries, markerCoversUpTo);
          if (markerCoversIdx >= 0 && markerCoversIdx <= idx) continue;
        }
        return true;
      }
    }
    // In manual mode, also check pending observation batches that arrived
    // after the cursor (since branch has no OM markers). Unanchored batches
    // are deliberately not a trigger: they carry no coverage point, so a
    // review of them alone could not be committed — they ride along on the
    // next recorded run's input instead (see pendingObservationsCreatedAfter).
    if (pending) {
      const pendingBatches = pending.observationBatches ?? [];
      for (const batch of pendingBatches) {
        if (batch.coversUpToId) {
          const batchIdx = entryIndexForId(entries, batch.coversUpToId);
          if (batchIdx >= 0 && batchIdx > idx) return true;
        }
      }
    }
    return false;
  })();

  // ── Dropper ───────────────────────────────────────────────────────────
  // Short‑circuit: only compute dropperDue when observer and reflector are
  // both not due — if either is due, the pipeline launches anyway.
  const dropperDue =
    observerDue || reflectorDue
      ? false
      : (() => {
          // Live active pool, plus pending observation batches in manual mode.
          const poolTokens = observationPoolTokens(entries, pending).tokens;
          const fullnessVsPool =
            config.observationsPoolMaxTokens > 0
              ? poolTokens / config.observationsPoolMaxTokens
              : 0;

          // Must have at least dropperPoolFullnessThreshold fullness to consider dropper
          if (fullnessVsPool < (config.dropperPoolFullnessThreshold ?? 0.1)) return false;

          // Pressure check: pool ≥ max(pressure, fullness) fraction of
          // observationsPoolMaxTokens — and not for a pool the dropper has
          // already evaluated and left untouched.
          if (
            dropperPressureReached(config, poolTokens) &&
            !matchesEmptyPressurePool(runtime, activePoolSignature(entries, pending))
          )
            return true;

          // New data check: new obs or ref batches after dropper cursor
          const cursor = cursors.dropper;
          if (!cursor) {
            // In manual mode, pending batches are the only source of new‑data
            // visibility (branch has no OM markers). Unanchored-only pending
            // is deliberately not new data (same no-coverage-point reason as
            // the reflector gate): kept facts join the next cadence or
            // pressure run's candidate set instead of launching one alone.
            const hasPendingNewData = pending
              ? (pending.observationBatches?.length ?? 0) > 0 ||
                (pending.reflectionBatches?.length ?? 0) > 0
              : false;
            if (hasPendingNewData) return true;
            return rawTokensSinceDropCoverage(entries) >= config.reflectAfterTokens;
          }
          const idx = entryIndexForId(entries, cursor.entryId);
          if (idx < 0) {
            return rawTokensSinceDropCoverage(entries) >= config.reflectAfterTokens;
          }
          // Must have enough accumulated tokens before considering dropper
          const tokensSince = rawTokensAfterIndex(entries, idx);
          if (tokensSince < config.reflectAfterTokens) {
            return false;
          }
          for (let i = idx + 1; i < entries.length; i++) {
            const e = entries[i];
            if (
              e.type === "custom" &&
              (e.customType === OM_OBSERVATIONS_RECORDED ||
                e.customType === OM_REFLECTIONS_RECORDED)
            ) {
              const markerCoversUpTo: string | undefined = (e as any).data?.coversUpToId;
              if (markerCoversUpTo) {
                const markerCoversIdx = entryIndexForId(entries, markerCoversUpTo);
                if (markerCoversIdx >= 0 && markerCoversIdx <= idx) continue;
              }
              return true;
            }
          }
          // In manual mode, also check pending batches after the cursor.
          // Unanchored batches excluded deliberately (see reflector gate).
          if (pending) {
            const pendingObs = pending.observationBatches ?? [];
            const pendingRef = pending.reflectionBatches ?? [];
            for (const batch of [...pendingObs, ...pendingRef]) {
              if (batch.coversUpToId) {
                const batchIdx = entryIndexForId(entries, batch.coversUpToId);
                if (batchIdx >= 0 && batchIdx > idx) return true;
              }
            }
          }
          return false;
        })();

  return observerDue || reflectorDue || dropperDue;
}

function stageModelConfig(
  runtime: Runtime,
  stage: "observer" | "reflector" | "dropper",
): ConfiguredModel | undefined {
  if (stage === "observer") return runtime.config.observerModel;
  if (stage === "reflector") return runtime.config.reflectorModel;
  return runtime.config.dropperModel;
}

function stageFallbackModels(
  runtime: Runtime,
  stage: "observer" | "reflector" | "dropper",
): ConfiguredModel[] {
  if (stage === "observer") return runtime.config.observerFallbackModels ?? [];
  if (stage === "reflector") return runtime.config.reflectorFallbackModels ?? [];
  return runtime.config.dropperFallbackModels ?? [];
}

export function stageThinkingLevel(
  runtime: Runtime,
  stage: "observer" | "reflector" | "dropper",
  modelConfig?: ConfiguredModel,
): ModelThinkingLevel {
  // Precedence: running candidate's explicit thinking wins (per-model tuning,
  // e.g. a fallback with its own level), then the stage entry — which covers
  // thinking-only modifiers on the session-fallback path — then the base
  // model, then the default. Previously a fallback/base without thinking fell
  // straight to base/default, skipping the stage entry.
  return (
    modelConfig?.thinking ??
    stageModelConfig(runtime, stage)?.thinking ??
    runtime.config.model?.thinking ??
    "low"
  );
}

export function makeModelResolver(
  runtime: Runtime,
  ctx: ConsolidationCtx,
  generation: RuntimeGeneration,
): (stage: "observer" | "reflector" | "dropper") => Promise<ResolvedModel | undefined> {
  return async (stage) => {
    const stageFallbacks = stageFallbackModels(runtime, stage);
    const resolved = await runtime.resolveModel(
      {
        model: ctx.model,
        modelRegistry: ctx.modelRegistry,
        hasUI: ctx.hasUI,
        ui: ctx.ui,
        stageModel: stageModelConfig(runtime, stage),
        stageFallbacks,
      },
      generation.signal,
    );
    if (!runtime.isGenerationActive(generation)) return undefined;
    if (resolved.ok) {
      runtime.resolveFailureNotified = false;
      return resolved;
    }
    debugLog(`${stage}.model_unavailable`, { reason: resolved.reason });
    if (!runtime.resolveFailureNotified && ctx.hasUI && ctx.ui) {
      // Cooldown toast only: a size-skipped session reason also contains
      // "all candidates exhausted" ("too small for this input") but names no
      // cooldown, so gating on the reason keeps the toast from misattributing it.
      if (
        runtime.failedInCycle.size > 0 &&
        resolved.reason.includes("all candidates exhausted") &&
        !resolved.reason.includes("too small")
      ) {
        const fallbackMsg =
          stageFallbacks.length === 0 ? "no fallbacks configured" : "no available fallbacks";
        runtime.tryEmitInfo(
          true,
          ctx.ui,
          `Observational memory: ${stage} skipped — model unavailable (cooldown set to 0, ${fallbackMsg}, will retry next run)`,
        );
      } else {
        ctx.ui.notify(`Observational memory: ${stage} skipped — ${resolved.reason}`, "warning");
      }
      runtime.resolveFailureNotified = true;
    }
    return undefined;
  };
}

// ── Trigger registration ────────────────────────────────────────────────────

function currentSessionIdentity(ctx: ConsolidationCtx): string | undefined {
  return ctx.sessionManager.getSessionId?.();
}

/** Remember a due lifecycle trigger that arrived while a pipeline was busy
 *  (the coalesced recheck, fix-consolidation-lost-wakeup). The stored context
 *  is detached from the busy pipeline and the request carries its own
 *  captured generation, so a session change, disposal or shutdown
 *  invalidates it. The finishing pipeline consumes it after its cleanup. */
function rememberCoalescedRecheck(pi: ExtensionAPI, runtime: Runtime, ctx: ConsolidationCtx): void {
  let sessionId: string;
  try {
    sessionId = ctx.sessionManager.getSessionId();
  } catch (error) {
    if (isStaleExtensionContextError(error)) return;
    throw error;
  }
  const generation = runtime.captureGeneration(sessionId);
  if (!runtime.isGenerationActive(generation)) return;
  const detachedCtx: ConsolidationCtx = {
    cwd: ctx.cwd,
    hasUI: ctx.hasUI,
    ui: ctx.ui,
    model: ctx.model,
    modelRegistry: ctx.modelRegistry,
    sessionManager: ctx.sessionManager,
  };
  runtime.requestConsolidationRecheck(generation, () => {
    try {
      maybeLaunchConsolidation(pi, runtime, detachedCtx);
    } catch (error) {
      // Stale host contexts are the expected end of a superseded session;
      // anything else is reported like any other background failure.
      if (isStaleExtensionContextError(error)) return;
      debugLog(
        "consolidation.recheck_error",
        { errorMessage: String(error) },
        runtime.config.debugLog === true,
      );
      if (detachedCtx.hasUI && detachedCtx.ui) {
        try {
          detachedCtx.ui.notify(`Observational memory: ${String(error)}`, "warning");
        } catch {
          // Stale extension context — harmless.
        }
      }
    }
  });
}

export function registerConsolidationTrigger(pi: ExtensionAPI, runtime: Runtime): void {
  pi.on("session_start", (event, ctx) => {
    const sessionCtx = ctx as ConsolidationCtx;
    // Load config before deciding: noteSessionStart logs only when
    // config.debugLog is on, and a fresh host process reaches this handler
    // before any other path has loaded config (the entrypoint's load is
    // deferred behind a dynamic import).
    runtime.ensureConfig(sessionCtx.cwd, (msg: string) => sessionCtx.ui?.notify?.(msg, "warning"));
    runtime.startSession(currentSessionIdentity(sessionCtx));
    // Decide subagent-vs-main once per session and register main ancestry for
    // children spawned later. Gating itself stays per-event (see isMemoryEnabled).
    runtime.noteSessionStart(sessionCtx as unknown as SubagentContextLike, event);
  });
  pi.on("session_shutdown", (event, ctx) => {
    // Suppression begins synchronously, before the shutdown observer's own
    // bounded attempt: observeTailOnShutdown runs the observer directly
    // without the busy flag, so a coalesced recheck released by the dying
    // pipeline must never race it.
    runtime.beginConsolidationShutdownSuppression();
    // Start the observer first: it reads the per-session memory decision
    // synchronously. Then drop the ending session's ancestry id so a later
    // main session in this host cannot be mistaken for a child.
    const observing = observeTailOnShutdown(pi, runtime, ctx, event.reason);
    runtime.noteSessionShutdown(ctx as unknown as SubagentContextLike, event.reason);
    return observing;
  });
  const launch = (_event: unknown, ctx: ConsolidationCtx) => {
    maybeLaunchConsolidation(pi, runtime, ctx);
  };
  // The per-run notice collection resets in index.ts's agent_start handler,
  // which registers before both triggers — keep it there, not here, so the
  // reset never depends on trigger registration order.
  pi.on("agent_start", launch);
  pi.on("turn_end", launch);
}

/** Validate cursors against the current branch.  If a cursor's entry ID no longer
 *  exists in the branch (fork, navigation, compaction), fall back to the best
 *  available coverage marker for that stage. */
function validateCursors(entries: Entry[], runtime: Runtime): void {
  const cursors = runtime.cursors ?? {};

  // Observer: fall back to latest OM_OBSERVATIONS_RECORDED marker
  if (cursors.observer && entryIndexForId(entries, cursors.observer.entryId) < 0) {
    const markerId = latestCoverageMarkerId(entries, OM_OBSERVATIONS_RECORDED);
    if (markerId) {
      cursors.observer = { entryId: markerId, state: "initial" };
    } else {
      delete cursors.observer;
    }
  }

  // Reflector: fall back to latest OM_REFLECTIONS_RECORDED marker
  if (cursors.reflector && entryIndexForId(entries, cursors.reflector.entryId) < 0) {
    const markerId = latestCoverageMarkerId(entries, OM_REFLECTIONS_RECORDED);
    if (markerId) {
      cursors.reflector = { entryId: markerId, state: "initial" };
    } else {
      delete cursors.reflector;
    }
  }

  // Dropper: fall back to latest OM_OBSERVATIONS_DROPPED marker
  if (cursors.dropper && entryIndexForId(entries, cursors.dropper.entryId) < 0) {
    const markerId = latestCoverageMarkerId(entries, OM_OBSERVATIONS_DROPPED);
    if (markerId) {
      cursors.dropper = { entryId: markerId, state: "initial" };
    } else {
      delete cursors.dropper;
    }
  }
}

function maybeLaunchConsolidation(pi: ExtensionAPI, runtime: Runtime, ctx: ConsolidationCtx): void {
  runtime.ensureConfig(ctx.cwd, (msg) => ctx.ui?.notify?.(msg, "warning"));
  // Shutdown owns its own bounded observation attempt (if any): no regular
  // consolidation may launch or stay remembered in the shutdown window.
  if (runtime.isConsolidationShutdownSuppressed()) return;
  if (!runtime.isMemoryEnabled(ctx)) {
    if (runtime.config.memory !== false) runtime.noteSubagentMemorySkip(ctx);
    // The latest trigger context decides: an ineligible context supersedes
    // and invalidates a remembered request from an earlier one.
    runtime.cancelPendingConsolidationRecheck();
    return;
  }

  // Provider-aware skip: another engine owns this provider (e.g. Codex native
  // compaction); blackhole also steps aside from observational-memory
  // consolidation so it never touches opaque checkpoints.
  // EXPERIMENTAL compat shim — do not extend; see src/core/provider-skip.ts.
  if (matchesSkippedProvider(runtime.config, ctx.model)) {
    runtime.cancelPendingConsolidationRecheck();
    return;
  }

  // LEGACY: passive check — only applies when new keys are absent (unmigrated config)
  if (runtime.config.compaction === undefined && runtime.config.compactionEngine === undefined) {
    if (runtime.config.passive === true) {
      runtime.cancelPendingConsolidationRecheck();
      return;
    }
  }
  if (runtime.consolidationInFlight) {
    // A due trigger arriving while a pipeline is busy must not be lost: the
    // coalesced recheck is remembered here and the finishing pipeline
    // consumes it after its cleanup, granting exactly one re-entry through
    // this same policy (fix-consolidation-lost-wakeup).
    rememberCoalescedRecheck(pi, runtime, ctx);
    return;
  }
  if (runtime.isConsolidationRetryGated()) return;

  // Load and validate cursors from pending file (once per session; re-load on fork)
  let sessionId: string;
  try {
    sessionId = ctx.sessionManager.getSessionId();
  } catch (error) {
    if (isStaleExtensionContextError(error)) return;
    throw error;
  }
  if (runtime.cursorsLoadedSessionId !== sessionId) {
    if (typeof runtime.loadCursorsFromPending === "function") {
      runtime.loadCursorsFromPending(sessionId);
    }
    let entries: Entry[];
    try {
      entries = ctx.sessionManager.getBranch() as Entry[];
    } catch (error) {
      if (isStaleExtensionContextError(error)) return;
      throw error;
    }
    validateCursors(entries, runtime);
    runtime.cursorsLoadedSessionId = sessionId;
    const c = runtime.cursors ?? {};
    debugLog("cursor.loaded", {
      observer: c.observer ?? null,
      reflector: c.reflector ?? null,
      dropper: c.dropper ?? null,
    });
  }

  let entries: Entry[];
  try {
    entries = ctx.sessionManager.getBranch() as Entry[];
  } catch (error) {
    if (isStaleExtensionContextError(error)) return;
    throw error;
  }
  // In manual mode, the branch has no OM markers — pending state provides
  // pool fullness and new‑data visibility for reflector/dropper checks.
  const pending = isManualMode(runtime.config) ? readPendingState(sessionId) : undefined;
  if (!anyStageDue(entries, runtime, pending)) return;

  // Capture the generation at launch time so we can detect session changes
  // mid-pipeline and abort stale work.
  const generation = runtime.captureGeneration(currentSessionIdentity(ctx));
  if (!runtime.isGenerationActive(generation)) return;

  const runId = `consolidation-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 8)}`;
  const consolidationCtx: ConsolidationCtx = {
    cwd: ctx.cwd,
    hasUI: ctx.hasUI,
    ui: ctx.ui,
    model: ctx.model,
    modelRegistry: ctx.modelRegistry,
    sessionManager: ctx.sessionManager,
  };

  void runtime.launchConsolidationTask(ctx, async () =>
    withDebugLogContext(
      { enabled: runtime.config.debugLog === true, cwd: ctx.cwd, runId },
      async () => {
        if (!runtime.isGenerationActive(generation)) return;
        await runConsolidationPipeline(pi, runtime, consolidationCtx, generation);
      },
    ),
  );
}

// ── Pipeline ─────────────────────────────────────────────────────────────────

export async function runConsolidationPipeline(
  pi: ExtensionAPI,
  runtime: Runtime,
  ctx: ConsolidationCtx,
  generation: RuntimeGeneration,
): Promise<void> {
  if (!runtime.isGenerationActive(generation)) return;
  const resolveModel = makeModelResolver(runtime, ctx, generation);

  runtime.consolidationPhase = "observer";
  runtime.failedInCycle.clear();
  runtime.turnCapSkippedInCycle.clear();
  runtime.sizeSkippedInCycle.clear();
  runtime.resolveFailureNotified = false;
  try {
    const observerOutcome = await runObserverStage(pi, runtime, ctx, generation, resolveModel);
    if (!runtime.isGenerationActive(generation) || observerOutcome === "abort") return;
  } catch (error) {
    if (!runtime.isGenerationActive(generation)) return;
    debugLog("observer.error", {
      errorMessage: runtime.recordConsolidationStageError(ctx, "observer", error),
    });
    return;
  }

  runtime.consolidationPhase = "reflector";
  runtime.failedInCycle.clear();
  runtime.turnCapSkippedInCycle.clear();
  runtime.sizeSkippedInCycle.clear();
  runtime.resolveFailureNotified = false;
  let reflectorResult: ReflectorStageResult;
  try {
    reflectorResult = await runReflectorStage(pi, runtime, ctx, generation, resolveModel);
    if (!runtime.isGenerationActive(generation) || reflectorResult.outcome === "abort") return;
  } catch (error) {
    if (!runtime.isGenerationActive(generation)) return;
    debugLog("reflector.error", {
      errorMessage: runtime.recordConsolidationStageError(ctx, "reflector", error),
    });
    return;
  }

  runtime.consolidationPhase = "dropper";
  runtime.failedInCycle.clear();
  runtime.turnCapSkippedInCycle.clear();
  runtime.sizeSkippedInCycle.clear();
  runtime.resolveFailureNotified = false;
  try {
    await runDropperStage(
      pi,
      runtime,
      ctx,
      generation,
      resolveModel,
      reflectorResult.sameRunReflections,
      reflectorResult.effectiveReflectionCoverageId,
    );
  } catch (error) {
    if (!runtime.isGenerationActive(generation)) return;
    debugLog("dropper.error", {
      errorMessage: runtime.recordConsolidationStageError(ctx, "dropper", error),
    });
  }

  // Flush cursors to pending file after all stages complete (non‑blocking)
  let sessionId: string;
  try {
    sessionId = ctx.sessionManager.getSessionId();
  } catch (error) {
    if (isStaleExtensionContextError(error)) {
      debugLog("pipeline.stale_ctx", { error: String(error) });
      return;
    }
    throw error;
  }
  runtime.scheduleCursorFlush(sessionId);
  const c = runtime.cursors ?? {};
  debugLog("cursor.saved", {
    observer: c.observer ?? null,
    reflector: c.reflector ?? null,
    dropper: c.dropper ?? null,
  });
}

// ── Kept-close error handling (observer + reflector) ─────────────────────────

/**
 * Classify and record a provider failure from a turn after a valid
 * complete=true close that the worker kept.
 *
 * The close is kept, but the failure must not be silent: a deterministic
 * error (bad key, removed model) gets the same cooldown the stage catch
 * applies, so the next cycle falls back instead of reporting success forever;
 * a transient one only warns, since the model just produced a usable close.
 * The error is classified with the same framing the throw path builds
 * (`workerStreamErrorMessage`), so a bare provider code such as `401` is
 * deterministic on both paths and the two cannot drift apart.
 *
 * The toast names only the destination that was written, never the provider
 * body (issue #80): a cooldownHours-0 candidate is only skipped in-memory for
 * the stage, and a session model without provider/id never reaches the
 * cooldown file (`recordDeterministicError` keys it on both), so the
 * not-cooled branch claims no skip and no cooldown.
 */
function handleWorkerErrorAfterClose(args: {
  runtime: Runtime;
  ctx: ConsolidationCtx;
  stage: "observer" | "reflector";
  worker: ConsolidationWorker;
  keptNoun: string;
  errorText: string;
  resolved: ResolvedModel;
  stageModelForThinking: ConfiguredModel | undefined;
  coverageId: string | undefined;
  usage?: WorkerUsage;
}): void {
  const {
    runtime,
    ctx,
    stage,
    worker,
    keptNoun,
    errorText,
    resolved,
    stageModelForThinking,
    coverageId,
    usage,
  } = args;
  const afterClose = new Error(workerStreamErrorMessage(worker, errorText));
  const deterministic = isDeterministicError(afterClose);
  // The toast must describe what was actually written: cooldownHours: 0
  // (including on a thinking-only stage modifier) skips only in-memory, and a
  // session model without provider/id cannot be written to the cooldown file.
  const sessionIdentity: { provider?: unknown; id?: unknown } | null | undefined = resolved.model;
  const stageModel = stageModelConfig(runtime, stage);
  const cooldownConfig = stageModelForThinking ?? stageModel;
  const cooled =
    deterministic &&
    isCooldownWorthyError(afterClose) &&
    cooldownConfig?.cooldownHours !== 0 &&
    typeof sessionIdentity?.provider === "string" &&
    typeof sessionIdentity?.id === "string";
  if (stage === "observer") {
    debugLog("observer.error_after_close", {
      error: errorText,
      deterministic,
      coversUpToId: coverageId,
      usage,
    });
  } else {
    debugLog("reflector.error_after_close", {
      error: errorText,
      deterministic,
      observationCoverageId: coverageId,
      usage,
    });
  }
  if (deterministic) {
    runtime.recordRetryableError(stageModelForThinking, afterClose, stage);
    if (!stageModelForThinking) {
      runtime.recordDeterministicError(resolved.model, afterClose, stage, stageModel);
    }
  }
  if (ctx.hasUI) {
    // Issue #80: the error text can be a provider body; it goes to the
    // cooldown/debug log only, never into the toast. The pointer itself
    // must be true too, so it names only a destination that was written.
    ctx.ui?.notify(
      `Observational memory: ${stage} kept its ${keptNoun}, but a later turn failed (${
        deterministic
          ? cooled
            ? "deterministic error, model cooled down; details in cooldown log"
            : "deterministic error; no cooldown recorded"
          : runtime.config.debugLog === true
            ? "transient error; details in debug log"
            : "transient error; enable debugLog for details"
      })`,
      "warning",
    );
  }
}

/**
 * Run one worker stage with a stage-cycle usage tracker. The tracker feeds the
 * `worker.usage` debug summary (including failed and empty runs); ledger
 * entries receive a per-run snapshot from the caller instead.
 */
async function withWorkerUsage<T>(
  stage: "observer" | "reflector" | "dropper",
  run: (usage: WorkerUsageTracker) => Promise<T>,
): Promise<T> {
  const usage = new WorkerUsageTracker();
  try {
    return await run(usage);
  } finally {
    debugLog("worker.usage", { stage, usage: usage.snapshot() });
  }
}

// ── Observer stage (with fallback) ──────────────────────────────────────────

export function runObserverStage(
  pi: ExtensionAPI,
  runtime: Runtime,
  ctx: ConsolidationCtx,
  generation: RuntimeGeneration,
  resolveModel: (stage: "observer") => Promise<ResolvedModel | undefined>,
  drain = false,
  drainRemaining: number = OBSERVER_DRAIN_MAX_BATCHES,
  options?: { dueAfterTokens: number; maxAttempts: number; maxTurns: number; signal: AbortSignal },
): Promise<StageOutcome> {
  return withWorkerUsage("observer", (usage) =>
    runObserverStageBody(
      pi,
      runtime,
      ctx,
      generation,
      resolveModel,
      drain,
      drainRemaining,
      options,
      usage,
    ),
  );
}

async function runObserverStageBody(
  pi: ExtensionAPI,
  runtime: Runtime,
  ctx: ConsolidationCtx,
  generation: RuntimeGeneration,
  resolveModel: (stage: "observer") => Promise<ResolvedModel | undefined>,
  drain: boolean,
  drainRemaining: number,
  options:
    | { dueAfterTokens: number; maxAttempts: number; maxTurns: number; signal: AbortSignal }
    | undefined,
  stageUsage: WorkerUsageTracker,
): Promise<StageOutcome> {
  if (options)
    generation = { ...generation, signal: AbortSignal.any([generation.signal, options.signal]) };
  if (!runtime.isGenerationActive(generation)) return "abort";
  let entries: Entry[];
  let sessionId: string;
  try {
    entries = ctx.sessionManager.getBranch() as Entry[];
    sessionId = ctx.sessionManager.getSessionId();
  } catch (error) {
    if (isStaleExtensionContextError(error)) {
      debugLog("observer.stale_ctx", { error: String(error) });
      return "abort";
    }
    throw error;
  }
  // Seen ids for the unanchored-keep dedup filter below, seeded lazily on the
  // first keep (see the branch for why one seed per invocation suffices).
  let unanchoredSeenIds: Set<string> | undefined;

  // The same anchor drives trigger accounting and delivered source selection.
  const effectiveStart = observerStartIndex(entries, runtime);

  // Anchor -1 (no cursor, no marker, no compaction) measures the full history:
  // rawTokensAfterIndex clamps -1 to index 0 (issue #87).
  const tokens = rawTokensAfterIndex(entries, effectiveStart);
  // A drain batch bypasses the trigger: it is the continuation of a run that
  // already fired, and the remainder of its backlog is often below the
  // threshold. Holding it back until more content arrives would re-cap the
  // same backlog instead of finishing what the first batch started.
  if (tokens < (options?.dueAfterTokens ?? runtime.config.observeAfterTokens) && !drain) {
    // Not due. Keep the anchor at the measured coverage point rather than the
    // newest entry: below-threshold content is still unobserved, so moving the
    // cursor past it would drop it permanently instead of letting it accumulate.
    const anchorId = effectiveStart >= 0 ? entries[effectiveStart]?.id : undefined;
    if (anchorId) runtime.advanceCursor("observer", anchorId, "not_due");
    return "continue";
  }

  // Full post-cursor source list, kept for the shrink-to-fit pass: the capped
  // chunk below may prove too big for every model, in which case the stage
  // re-caps this list against the largest resolved window instead of aborting.
  const allChunkEntries = sourceEntriesAfter(entries, effectiveStart);
  let chunkEntries = allChunkEntries;

  // Cap observer input to observerChunkMaxTokens (oldest prefix first)
  const maxChunkTokens = runtime.config.observerChunkMaxTokens;
  if (tokens > maxChunkTokens) {
    chunkEntries = capSourceEntriesToTokens(chunkEntries, maxChunkTokens);
  }

  let {
    text: chunk,
    sourceEntryIds,
    sourceEntryTimestamps,
  } = serializeSourceAddressedBranchEntries(chunkEntries);
  // Coverage claims only what was actually delivered: the id the serializer
  // emitted last, not the last entry of the capped slice (the serializer
  // skips entries it cannot render). With the oldest-first cap that is the
  // end of the prefix — everything from the cursor to here was sent, and
  // entries beyond it stay in the backlog.
  let coversUpToId = sourceEntryIds.at(-1);
  if (!coversUpToId || !chunk.trim()) return "continue";

  // The branch's last source entry as of this run's snapshot: the drain keeps
  // going until coverage reaches it. Entries arriving after the snapshot belong
  // to the next cycle; a trailing entry the serializer cannot render keeps the
  // cursor before it (the recursion below serializes it empty and returns
  // before resolving a model), so this condition alone terminates. Stalling
  // before a permanently unrenderable entry costs one re-serialize per cycle —
  // accepted deliberately: advancing past proven-empty would claim coverage
  // over entries never sent.
  const lastSourceEntryId = entries.filter(isSourceEntry).at(-1)?.id;
  const continueSources = (): StageOutcome | Promise<StageOutcome> => {
    if (options || drainRemaining <= 0) return "continue";
    if (!coversUpToId || coversUpToId === lastSourceEntryId) return "continue";
    // Share the stage tracker across drain batches so the debug summary
    // covers the whole stage cycle; each entry keeps its own run snapshot.
    return runObserverStageBody(
      pi,
      runtime,
      ctx,
      generation,
      resolveModel,
      true,
      drainRemaining - 1,
      undefined,
      stageUsage,
    );
  };
  let chunkTokens = estimateStringTokens(chunk);
  // Issue #110 follow-up: expose the post-cap size on the normal path (the
  // exceptional context_window_exceeded path already logs estimatedInput).
  // capTokens is the exact quantity capSourceEntriesToTokens enforced (the
  // same estimateEntryTokens the trigger uses), so it can confirm/rule out
  // the cap bug in a running install.
  let capTokens = chunkEntries.reduce((s: number, e) => s + estimateEntryTokens(e), 0);

  const renderReflection = makeReflectionRenderer(renderOptionsFromConfig(runtime.config));
  const memory = fullProjection(entries, undefined, runtime.config.reflectionSupersedes === true);

  // The preamble is capped via observerPreambleMaxTokens so accumulated
  // memory doesn't grow unbounded across turns. Each section gets up to the
  // full budget: observations relevance-ranked, reflections newest-first.
  // In manual mode, append accumulated batch history to whatever
  // fullProjection found in the branch (preserving pre-switch markers when
  // transitioning from autoCompact to manual mode mid-session).
  const preambleMaxTokens =
    runtime.config.observerPreambleMaxTokens > 0
      ? runtime.config.observerPreambleMaxTokens
      : Math.round(runtime.config.observerChunkMaxTokens * 0.3);
  let priorReflections = selectPriorReflections(
    memory.reflections,
    preambleMaxTokens,
    renderReflection,
  ).map(renderReflection);
  let priorObservationRecords = selectPriorObservations(memory.observations, preambleMaxTokens);
  let priorObservations = priorObservationRecords.map((observation) =>
    observationToSummaryLine(observation),
  );
  if (isManualMode(runtime.config)) {
    const pendingCtx = readPendingState(sessionId);
    const accumulatedReflections = (pendingCtx.reflectionBatches ?? []).flatMap(
      (b) => (b.data as any).reflections ?? [],
    );

    const allObservations = livePoolObservations(entries, pendingCtx);
    priorObservationRecords = selectPriorObservations(allObservations, preambleMaxTokens);
    priorObservations = priorObservationRecords.map((observation) =>
      observationToSummaryLine(observation),
    );

    const allReflections = [...memory.reflections, ...accumulatedReflections];
    priorReflections = selectPriorReflections(
      allReflections,
      preambleMaxTokens,
      renderReflection,
    ).map(renderReflection);
  }

  // Attempt-invariant prompt overhead, measured once: the rendered preamble
  // plus the observer system prompt. The per-model context guard below must
  // price the real prompt — a chunk-only estimate goes blind once accumulated
  // memory grows and every attempt 400s instead of skipping cleanly.
  const preambleTokens = estimateStringTokens(
    [...priorReflections, ...priorObservations].join("\n"),
  );
  const observerSystemTokens = estimateStringTokens(OBSERVER_SYSTEM);
  // Measured static first-turn overhead (system + the one tool schema +
  // framing), replacing the former flat 8000-token reserve guess for everything
  // the stage can price exactly. Later-turn tool traffic stays a headroom
  // estimate, and the output allowance is priced separately per model below.
  const observerStaticTokens = workerStaticPromptTokens("observer");

  // If manual mode: skip if this exact chunk was already processed
  if (isManualMode(runtime.config) && isObservationChunkPending(sessionId, coversUpToId)) {
    debugLog("observer.pending_skip", { coversUpToId, sessionId });
    return "continue";
  }

  // Largest-window model resolved so far this run, with its window: the
  // shrink-to-fit fallback sizes the chunk to it when no model fits the full
  // chunk. Tracked across attempts, including ones that fit (a later runtime
  // failure still aborts — see sawAttemptError — so this can never smuggle a
  // broken model back in).
  let bestFit: { resolved: ResolvedModel; ctx: number } | undefined;
  // Any attempt that ran a model and failed on a provider error or timeout.
  // The shrink pass only triggers on a size-mismatch (or turn-cap/output-cut)
  // record: once a fitting model has failed at runtime, error semantics own
  // the outcome and the stage aborts exactly as before. A turn-cap or output
  // cut is input-size-dependent rather than a broken model — a smaller chunk
  // may still fit the turn budget or the output allowance — so those leave
  // the pass open.
  let sawAttemptError = false;
  let didShrink = false;
  // Set when a candidate run is cut generating (output allowance): the next
  // shrink halves the entries that ran instead of budget-capping (a no-op —
  // the chunk already fit), so output shrinks with input. Consumed by the
  // shrink; the drain then covers the remainder in-run.
  let needsOutputShrink = false;

  // A drain batch re-evaluates size-skips against its smaller remainder: the
  // parent priced a bigger chunk, so a model skipped there may fit here. The
  // parent finished its attempt loop before recursing, so clearing is safe.
  // Turn-cap skips deliberately persist through the drain: the remainder is
  // smaller and might fit the budget, but re-offering it to the model that
  // just exhausted its turns would burn another full budget proving it —
  // the fallback chain already in flight covers the remainder instead.
  if (drain) runtime.sizeSkippedInCycle.clear();

  // Shrink-to-fit fallback, shared by the total-exhaustion path (!resolved)
  // and the size-skip backstop below. Sizes the full post-cursor chunk to the
  // largest resolved window and re-offers it — or, after an output cut,
  // halves the entries that ran so output shrinks with input; the drain
  // covers the remainder in-run either way. Returns "shrunk" when the loop
  // should re-resolve, otherwise the stage outcome to return ("abort", or
  // "continue" when the shrunk coverage point is already pending in manual
  // mode).
  const tryShrinkToFit = (): "shrunk" | StageOutcome => {
    if (!bestFit) return "abort";
    const bestModel = bestFit.resolved.model as any;
    const shrinkBudget =
      workerInputBudget(bestFit.ctx, bestModel) -
      observerStaticTokens -
      preambleTokens -
      WORKER_TURN_HEADROOM_TOKENS;
    if (shrinkBudget <= 0) return "abort";
    // Output-driven halve: the chunk fit the input budget but a run was cut
    // generating it, so budget-capping is a no-op — halve the entries that
    // ran instead, so output shrinks with input (the drain covers the
    // remainder in-run). A single entry that still cuts cannot shrink
    // further: abort cleanly with the cursor unmoved.
    let baseEntries = allChunkEntries;
    if (needsOutputShrink) {
      needsOutputShrink = false;
      if (chunkEntries.length <= 1) {
        debugLog("observer.shrink_single_output_cut", {
          shrinkBudget,
          chunkTokens,
          coversUpToId,
          model: `${bestModel.provider}/${bestModel.id}`,
        });
        return "abort";
      }
      baseEntries = chunkEntries.slice(0, Math.max(1, Math.floor(chunkEntries.length / 2)));
    }
    const shrunkEntries = trimSerializedPrefix(
      capSourceEntriesToTokens(baseEntries, shrinkBudget),
      shrinkBudget,
    );
    const shrunk = serializeSourceAddressedBranchEntries(shrunkEntries);
    if (shrunkEntries.length === 1 && estimateStringTokens(shrunk.text) > shrinkBudget) {
      // A single entry the largest window cannot hold: the re-offered fit
      // check skips it and the stage aborts with the cursor unmoved every
      // cycle. No coverage is claimed — just a diagnostic, since nothing
      // downstream can distinguish this wedge from an ordinary abort.
      debugLog("observer.shrink_single_oversized", {
        shrinkBudget,
        chunkTokens: estimateStringTokens(shrunk.text),
        coversUpToId: shrunk.sourceEntryIds.at(-1),
        model: `${bestModel.provider}/${bestModel.id}`,
      });
    }
    const shrunkCover = shrunk.sourceEntryIds.at(-1);
    if (!shrunkCover || !shrunk.text.trim()) return "abort";
    chunkEntries = shrunkEntries;
    chunk = shrunk.text;
    sourceEntryIds = shrunk.sourceEntryIds;
    sourceEntryTimestamps = shrunk.sourceEntryTimestamps;
    coversUpToId = shrunkCover;
    chunkTokens = estimateStringTokens(chunk);
    capTokens = chunkEntries.reduce((s: number, e) => s + estimateEntryTokens(e), 0);
    didShrink = true;
    // The shrunk chunk has a new coverage point: re-check the manual-mode
    // pending gate before spending a model call on it. Without this, a
    // shrink could re-process an already-pending prefix (flush dedupes by
    // content-hash ids, so this is duplication rather than loss, but the
    // model call is still wasted).
    if (isManualMode(runtime.config) && isObservationChunkPending(sessionId, coversUpToId)) {
      debugLog("observer.pending_skip", { coversUpToId, sessionId });
      return "continue";
    }
    // Unskip the identity the skip recorded (see oversizedIdentityForSkip):
    // a candidate's skip keys its config, which a registry may normalize on
    // resolve — unskipping the resolved model would miss and waste the shrink.
    runtime.unskipOversizedForCycle(oversizedIdentityForSkip(bestFit.resolved));
    runtime.tryEmitWorkerInfo(
      ctx.hasUI,
      ctx.ui,
      `Observational memory: observer shrinking chunk to fit ${bestModel.provider}/${bestModel.id} (~${shrinkBudget.toLocaleString()}-token budget)`,
    );
    debugLog("observer.shrink_to_fit", {
      shrinkBudget,
      chunkTokens,
      coversUpToId,
      model: `${bestModel.provider}/${bestModel.id}`,
    });
    return "shrunk";
  };

  // Runs (model calls) are bounded by MAX_STAGE_ATTEMPTS; size-skips are
  // cheap resolution-only iterations with their own continuation budget, so
  // a long chain of too-small models cannot starve the shrink pass.
  //
  // Turn-cap halve, shared by the prefix-less result path (the agent kept
  // facts but proved no head prefix) and the turn-cap throw path (a partial
  // id outside the delivered chunk): the fault is the input size, not the
  // model, so halve the delivered entries and re-offer the same model
  // instead of burning the fallback chain on the identical chunk. Halving
  // converges: a single entry always yields a prefix (any recorded
  // observation must cite it) or an empty advance, so the cursor moves within
  // ⌈log2(n)⌉ retries, bounded further by MAX_STAGE_ATTEMPTS since every
  // retry is a counted attempt. The model is deliberately NOT skipped
  // in-cycle: the shrunk input may fit its turn budget, and skipping would
  // starve single-model setups of the retry (resolution would exhaust and
  // abort without re-offering it). Emits no toast itself — each call site
  // owns its message — but always logs the halve for the debug log.
  const halveChunkForTurnCap = (counts: {
    discarded?: number;
    kept?: number;
  }): "halved" | "pending_skip" | "failed" => {
    const halvedEntries = chunkEntries.slice(0, Math.max(1, Math.floor(chunkEntries.length / 2)));
    const halved = serializeSourceAddressedBranchEntries(halvedEntries);
    const halvedCover = halved.sourceEntryIds.at(-1);
    if (!halvedCover || !halved.text.trim()) return "failed";
    chunkEntries = halvedEntries;
    chunk = halved.text;
    sourceEntryIds = halved.sourceEntryIds;
    sourceEntryTimestamps = halved.sourceEntryTimestamps;
    coversUpToId = halvedCover;
    chunkTokens = estimateStringTokens(chunk);
    capTokens = chunkEntries.reduce((s: number, e) => s + estimateEntryTokens(e), 0);
    didShrink = true;
    // The halved chunk has a new coverage point: re-check the manual-mode
    // pending gate before spending a model call on it (same as tryShrinkToFit
    // above).
    if (isManualMode(runtime.config) && isObservationChunkPending(sessionId, coversUpToId)) {
      debugLog("observer.pending_skip", { coversUpToId, sessionId });
      return "pending_skip";
    }
    debugLog("observer.turncap_halve", {
      chunkEntries: halvedEntries.length,
      chunkTokens,
      coversUpToId,
      ...counts,
    });
    return "halved";
  };
  let attempt = 0;
  let sizeSkips = 0;
  while (attempt < (options?.maxAttempts ?? MAX_STAGE_ATTEMPTS)) {
    const resolved = await resolveModel("observer");
    if (!runtime.isGenerationActive(generation)) return "abort";
    if (!resolved) {
      // Total exhaustion: every candidate was size-skipped (or unavailable)
      // and no attempt ever ran. Shrink the chunk to the largest resolved
      // window and run that instead of aborting — the F1 drain covers the
      // remainder in-run, so this degrades gracefully instead of wedging.
      // Afterwards the loop re-resolves: the shrunk input fits the best
      // model, which is re-offered below.
      if ((!didShrink || needsOutputShrink) && bestFit && !sawAttemptError) {
        const shrunk = tryShrinkToFit();
        if (shrunk === "shrunk") continue;
        return shrunk;
      }
      return "abort";
    }

    // Adjust accumulated for pending coverage in manual mode
    let effectiveTokens = tokens;
    if (isManualMode(runtime.config)) {
      const pending = readPendingState(sessionId);
      if (pending.observation?.coversUpToId) {
        const idx = entryIndexForId(entries, pending.observation.coversUpToId);
        if (idx >= 0) effectiveTokens = rawTokensAfterIndex(entries, idx);
      }
    }
    runtime.tryEmitWorkerInfo(
      ctx.hasUI,
      ctx.ui,
      `Observational memory: observer running on ~${chunkTokens.toLocaleString()}-token chunk (of ${effectiveTokens.toLocaleString()} accumulated)`,
    );

    // Candidate provenance is captured during resolution so a settings reload
    // cannot change which model config owns this attempt.
    const stageModelForThinking =
      resolved.source === "candidate" ? resolved.candidateConfig : undefined;
    const thinking = stageThinkingLevel(runtime, "observer", stageModelForThinking);
    debugLog("model.resolved", {
      stage: "observer",
      model: modelIdentity(resolved.model as any),
      source: resolved.source,
      thinking,
    });
    debugLog("observer.start", {
      tokens,
      maxChunkTokens,
      chunkTokens,
      capTokens,
      preambleTokens,
      coversUpToId,
      sourceEntryIds,
      sourceEntryCount: sourceEntryIds.length,
      priorReflections: priorReflections.length,
      priorObservations: priorObservations.length,
      model: modelIdentity(resolved.model as any),
      thinking,
    });

    // Check if the full estimated prompt fits in the model's context window:
    // chunk + rendered preamble + measured static overhead (system, the one
    // tool schema, framing) + headroom for later tool turns, against the
    // window minus the output allowance and a safety margin. The output
    // allowance shares the window with the prompt: an input-only check admits
    // prompts the provider then rejects on generation overflow.
    const effectiveObsCtx = effectiveContextWindow(resolved.model as any, stageModelForThinking);
    if (!bestFit || effectiveObsCtx > bestFit.ctx) bestFit = { resolved, ctx: effectiveObsCtx };
    const observerEstimatedInput =
      chunkTokens + preambleTokens + observerStaticTokens + WORKER_TURN_HEADROOM_TOKENS;
    const observerInputBudget = workerInputBudget(effectiveObsCtx, resolved.model as any);
    if (observerEstimatedInput > observerInputBudget) {
      debugLog("observer.context_window_exceeded", {
        estimatedInput: observerEstimatedInput,
        inputBudget: observerInputBudget,
        chunkTokens,
        preambleTokens,
        systemTokens: observerSystemTokens,
        staticTokens: observerStaticTokens,
        effectiveCtx: effectiveObsCtx,
        model: `${(resolved.model as any).provider}/${(resolved.model as any).id}`,
      });
      // Size-skip only: a too-small window is not a broken model, so this
      // never writes a persisted cooldown (which would wedge later cycles
      // too). The in-cycle skip advances the fallback chain within this run.
      runtime.skipOversizedForCycle(oversizedIdentityForSkip(resolved));
      runtime.tryEmitInfo(
        ctx.hasUI,
        ctx.ui,
        `Observational memory: observer skipping ${(resolved.model as any).provider}/${(resolved.model as any).id} (context window ${effectiveObsCtx.toLocaleString()} too small for ~${observerEstimatedInput.toLocaleString()}-token input)`,
      );
      if (options) return "abort";
      sizeSkips += 1;
      if (sizeSkips > MAX_SIZE_SKIP_CONTINUATIONS) {
        // Skip budget spent: every candidate refused the full chunk. Settle
        // exactly like total exhaustion above — the shrunk input may still
        // fit the best window.
        if ((!didShrink || needsOutputShrink) && bestFit && !sawAttemptError) {
          const shrunk = tryShrinkToFit();
          if (shrunk === "shrunk") continue;
          return shrunk;
        }
        return "abort";
      }
      continue;
    }

    // Provider usage for the run that produces this attempt's output. Only
    // this run's snapshot reaches a ledger entry; stageUsage keeps the
    // stage-cycle aggregate for the debug summary.
    const runUsage = new WorkerUsageTracker();
    stageUsage.recordModel(resolved.model as any);
    runUsage.recordModel(resolved.model as any);
    try {
      attempt += 1;
      const { runObserver } = await import("./agents/observer/agent.js");
      const result = await runWorkerAttempt(
        "observer",
        runtime.config.workerAttemptTimeoutMs,
        generation.signal,
        (signal) =>
          runObserver({
            model: resolved.model as any,
            apiKey: resolved.apiKey,
            headers: withProviderAttributionHeaders(
              resolved.model as any,
              resolved.headers,
              sessionId,
            ),
            env: resolved.env,
            maxOutputTokens: workerOutputAllowance(effectiveObsCtx, resolved.model as any),
            priorReflections,
            priorObservations,
            priorObservationIds: priorObservationRecords.map((o) => o.id),
            chunk,
            allowedSourceEntryIds: sourceEntryIds,
            sourceEntryTimestamps,
            maxTurns: options?.maxTurns ?? runtime.config.agentMaxTurns,
            thinkingLevel: stageThinkingLevel(runtime, "observer", stageModelForThinking),
            providerIdleTimeoutMs: runtime.config.providerIdleTimeoutMs,
            signal,
            modelRegistry: ctx.modelRegistry,
            sessionId,
            cacheKey: workerCacheKey("observer", sessionId),
            cacheRetention: runtime.config.cacheRetention,
            onUsage: (call) => {
              stageUsage.recordCall(call);
              runUsage.recordCall(call);
            },
          }),
      );
      if (!runtime.isGenerationActive(generation)) return "abort";

      // Pending-file writes do not touch the host. Validate its context first
      // so an SDK host disposing early cannot accept a late shutdown batch.
      if (options && ctx.sessionManager.getSessionId() !== sessionId) return "abort";

      // The run closed the chunk and then a later turn failed (a host that
      // ignores `terminate`). Shared with the reflector stage: same framing,
      // same cooldown, same toast shape. On shutdown the kept facts are still
      // saved below (no extra request), but without cooldown or toast — the
      // runtime is disposed immediately and post-close writes stay minimal.
      if (options && result.errorAfterClose) {
        debugLog("observer.shutdown_error", { error: result.errorAfterClose });
      } else if (result.errorAfterClose) {
        handleWorkerErrorAfterClose({
          runtime,
          ctx,
          stage: "observer",
          worker: "Observer",
          keptNoun: "completed chunk",
          errorText: result.errorAfterClose,
          resolved,
          stageModelForThinking,
          coverageId: coversUpToId,
          usage: runUsage.snapshot(),
        });
      }

      // Prefix-less turn-cap cut: the run recorded facts but proved no head
      // prefix, so no cursor advance is honest. Keep the facts as
      // coverage-inert unanchored output — the pool, preamble, reflector,
      // and dropper all read them, while no coverage scan does — then
      // shrink-and-retry exactly like the halve path, or skip-and-break on
      // a single-entry chunk, which cannot shrink further. Never a
      // cooldown: a turn cap is an input-size limit, not a model defect.
      if (result.unanchoredObservations && result.unanchoredObservations.length > 0) {
        // Dedup by observation id against everything already stored: a halve
        // retry re-offers overlapping entries, and a later cycle re-offers the
        // identical chunk (the cursor never moves on a keep), so identical
        // content — which hashes to the same id — would otherwise stack one
        // redundant wrapper per keep, forever. Downstream readers all dedup,
        // so the wrappers would be pure branch bloat. The seen set covers the
        // branch fold (first-wins, tombstones included — a re-emit of a
        // dropped fact stays dropped), manual-mode pending, and keeps written
        // earlier in this same run. Seeded once per invocation: the branch
        // snapshot is fixed for the run and the pending file only gains this
        // stage's own saves mid-run (fresh ids join the set below), so
        // re-seeding per keep would just re-fold the same branch — and
        // re-emit one fold.unknown_custom_types aggregate line per keep.
        if (!unanchoredSeenIds) {
          unanchoredSeenIds = new Set(foldLedger(entries).observations.map((o) => o.id));
          if (isManualMode(runtime.config)) {
            for (const buffered of pendingBufferedObservations(readPendingState(sessionId))) {
              if (typeof buffered.id === "string") unanchoredSeenIds.add(buffered.id);
            }
          }
        }
        const seenObservationIds = unanchoredSeenIds;
        const freshObservations = result.unanchoredObservations.filter((o) => {
          if (seenObservationIds.has(o.id)) return false;
          seenObservationIds.add(o.id);
          return true;
        });
        const unanchoredCount = freshObservations.length;
        const diagnostics = workerDiagnostics(resolved.model as any, thinking, runUsage);
        const unanchoredData = buildObservationsUnanchoredData(freshObservations, diagnostics);
        const unanchoredCitedIds = [
          ...new Set(freshObservations.flatMap((o) => o.sourceEntryIds ?? [])),
        ];
        if (unanchoredData) {
          if (isManualMode(runtime.config)) {
            savePendingUnanchored(sessionId, { data: unanchoredData });
            debugLog("observer.unanchored_kept", {
              count: unanchoredCount,
              citedIds: unanchoredCitedIds,
              sessionId,
              ...diagnostics,
            });
          } else {
            if (!appendEntry(pi, runtime, generation, OM_OBSERVATIONS_UNANCHORED, unanchoredData))
              return "abort";
            debugLog("observer.unanchored_kept", {
              count: unanchoredCount,
              citedIds: unanchoredCitedIds,
              ...diagnostics,
            });
          }
          // Fresh ids already joined the shared seen set in the filter above,
          // so later keeps in this run treat them as stored.
        }
        if (chunkEntries.length > 1) {
          const halved = halveChunkForTurnCap({ kept: unanchoredCount });
          if (halved === "pending_skip") return "continue";
          if (halved === "halved") {
            runtime.tryEmitWorkerInfo(
              ctx.hasUI,
              ctx.ui,
              unanchoredCount > 0
                ? `Observational memory: observer turn cap — kept ${unanchoredCount} unanchored observation${unanchoredCount === 1 ? "" : "s"}, halving chunk to ${chunkEntries.length} ${chunkEntries.length === 1 ? "entry" : "entries"} and retrying`
                : `Observational memory: observer turn cap — halving chunk to ${chunkEntries.length} ${chunkEntries.length === 1 ? "entry" : "entries"} and retrying`,
            );
            continue;
          }
        }
        // Single-entry (or unhalvable) chunk: the same break-glass as a
        // turn-cap error — skip in-cycle so the fallback chain is tried now,
        // break for a session model whose identical retry would burn another
        // whole budget on the same outcome.
        runtime.skipFailedForCycle(stageModelForThinking, "turn_cap");
        if (!stageModelForThinking) break;
        continue;
      }

      if (result.observations && result.observations.length > 0) {
        // A turn-cap partial advances coverage only to the end of the
        // contiguous cited prefix, never to the delivered chunk end.
        // Committing that prefix keeps the batch (instead of discarding it
        // and re-offering the same chunk forever); the drain below then
        // resumes from an honestly-observed point. A capped batch with no
        // head-anchored prefix at all never reaches here — the agent returns
        // it as unanchored output, and the branch below stores it without
        // moving the cursor before halving-and-retrying.
        //
        // The partial id is validated against the delivered chunk: trusting a
        // point outside it blind would move the cursor over entries the model
        // never saw. A mismatch fails closed like the no-citation path — the
        // batch is discarded, the cursor stays put, and the fallback chain is
        // tried without a persisted cooldown.
        //
        // A length cut landing on the same capped turn is deliberately not
        // treated as an output-shrink trigger here: the remainder the drain
        // re-offers is strictly smaller, so output need shrinks with it, and
        // the drain is bounded (OBSERVER_DRAIN_MAX_BATCHES) — the rest waits
        // for the next cycle instead of looping.
        if (
          result.partialCoverageId !== undefined &&
          !sourceEntryIds.includes(result.partialCoverageId)
        ) {
          debugLog("observer.partial_outside_chunk", {
            partialCoverageId: result.partialCoverageId,
            coversUpToId,
            sourceEntryIds,
          });
          throw new WorkerStreamError(
            `Observer turn cap checkpoint outside delivered chunk: ${result.observations.length} observation${result.observations.length === 1 ? "" : "s"} recorded with no verifiable coverage point`,
            result.observations.length,
            true,
          );
        }
        const coverageId: string = result.partialCoverageId ?? coversUpToId;
        const deliveredFromId = sourceEntryIds[0];
        const diagnostics = workerDiagnostics(resolved.model as any, thinking, runUsage);
        const data = buildObservationsRecordedData(
          result.observations,
          coverageId,
          deliveredFromId,
          diagnostics,
        );
        if (!data) {
          return "continue";
        }
        debugLog("observer.records", {
          count: result.observations.length,
          observationTokens: result.observations.reduce((s: number, o: any) => s + o.tokenCount, 0),
          coversUpToId: coverageId,
          ...(result.partialCoverageId ? { partial: true, chunkCoversUpToId: coversUpToId } : {}),
          ...diagnostics,
        });
        if (isManualMode(runtime.config)) {
          savePendingObservation(sessionId, { coversUpToId: coverageId, data });
          debugLog("observer.pending", {
            count: result.observations.length,
            coversUpToId: coverageId,
            sessionId,
          });
        } else {
          if (!appendEntry(pi, runtime, generation, OM_OBSERVATIONS_RECORDED, data)) return "abort";
          debugLog("observer.appended", {
            count: result.observations.length,
            coversUpToId: coverageId,
          });
        }
        runtime.advanceCursor("observer", coverageId, "recorded");
        // A turn-cap checkpoint must stay visible even when the "observer
        // running" toast at the top of this attempt already spent the
        // per-phase info gate: both go through tryEmitWorkerInfo, so without
        // this the checkpoint — the signal that partial work was kept instead
        // of discarded — would never reach the terminal. The gate's single
        // slot belongs to the outcome, not the announcement that work started.
        if (result.partialCoverageId) runtime.resetInfoGate();
        runtime.tryEmitWorkerInfo(
          ctx.hasUI,
          ctx.ui,
          result.partialCoverageId
            ? `Observational memory: observer turn cap — checkpointed ${result.observations.length} observation${result.observations.length === 1 ? "" : "s"} and continuing`
            : `Observational memory: ${result.observations.length} observation${result.observations.length === 1 ? "" : "s"} recorded`,
        );
        // The partial point is now the drain's starting line: without this the
        // recursion below would re-offer the already-covered prefix.
        if (result.partialCoverageId) coversUpToId = coverageId;
        // Recorded and covered up to the delivered point — drain the rest of
        // the backlog now instead of waiting for the next turn_end.
        return continueSources();
      }

      // No observations — diagnose the reason for the warning
      const reason = result.emptyReason;
      const reasonLabel = reason
        ? reason.kind === "tool_not_called"
          ? "model did not call the observation tool"
          : reason.kind === "all_rejected"
            ? `${reason.count} observation(s) rejected for invalid sourceEntryIds`
            : reason.kind === "all_duplicates"
              ? `${reason.count} observation(s) were duplicates of already-recorded entries`
              : reason.kind === "empty_array"
                ? "model called the tool but submitted an empty observations array"
                : "nothing new to record"
        : "unknown reason";
      const reasonLevel: "info" | "warning" = reason
        ? reason.kind === "no_new_content" || reason.kind === "all_duplicates"
          ? "info"
          : "warning"
        : "warning";
      debugLog("observer.empty", {
        coversUpToId,
        reason: reason?.kind,
        ...workerDiagnostics(resolved.model as any, thinking, runUsage),
      });
      if (result.coverageComplete === true && sourceEntryIds[0]) {
        const coverage = buildObservationsCoverageData(sourceEntryIds[0], coversUpToId);
        if (!coverage) return "continue";
        if (isManualMode(runtime.config))
          savePendingObservationCoverage(sessionId, {
            coversUpToId,
            data: coverage,
          });
        else if (!appendEntry(pi, runtime, generation, OM_OBSERVATIONS_COVERAGE, coverage))
          return "abort";
        runtime.advanceCursor("observer", coversUpToId, "empty");
        return continueSources();
      }
      if (reasonLevel === "warning") {
        if (ctx.hasUI)
          ctx.ui?.notify(`Observational memory: no observations — ${reasonLabel}`, "warning");
      } else {
        runtime.tryEmitWorkerInfo(
          ctx.hasUI,
          ctx.ui,
          `Observational memory: no observations — ${reasonLabel}`,
        );
      }
      // Without a validated complete close, neither advance coverage nor
      // drain beyond this input; a later cycle retries the same source range.
      return "continue";
    } catch (error) {
      if (options) {
        debugLog("observer.shutdown_error", { error: String(error) });
        return "abort";
      }
      if (!runtime.isGenerationActive(generation)) return "abort";
      if (isStaleExtensionContextError(error)) {
        debugLog("observer.stale_ctx", { error: String(error) });
        return "abort";
      }
      // Output-length cut on an input the preflight accepted: the output
      // allowance — not the model — is at fault, so this is a size miss, not
      // a model defect. Size-skip without any persisted cooldown (the next
      // cycle clears it) and keep shrink-to-fit open: a smaller chunk needs
      // less output too. A session model has no fallback to advance to, so it
      // falls through to the break-glass below instead.
      if (error instanceof WorkerStreamError && error.lengthCut && !error.turnCapExhausted) {
        const candidateConfig = stageModelForThinking;
        if (candidateConfig) {
          const outputAllowance = workerOutputAllowance(effectiveObsCtx, resolved.model as any);
          debugLog("observer.output_allowance_exceeded", {
            outputAllowance,
            model: `${(resolved.model as any).provider}/${(resolved.model as any).id}`,
            discardedCount: getDiscardedCount(error),
          });
          runtime.skipOversizedForCycle(candidateConfig);
          runtime.tryEmitInfo(
            ctx.hasUI,
            ctx.ui,
            `Observational memory: observer skipping ${(resolved.model as any).provider}/${(resolved.model as any).id} (output allowance ~${outputAllowance.toLocaleString()} tokens too small for this input)`,
          );
          needsOutputShrink = true;
          continue;
        }
      }
      // Turn-cap cut with no committable prefix (a partial id outside the
      // delivered chunk — the agent-level prefix-less path now returns kept
      // facts instead of throwing): the batch is discarded, but the fault is
      // the input size, not the model — so halve the delivered entries and
      // re-offer instead of burning the fallback chain on the identical
      // chunk. A single-entry chunk cannot halve: it falls through to the
      // skip + break-glass path below exactly as before.
      if (error instanceof WorkerStreamError && error.turnCapExhausted && chunkEntries.length > 1) {
        const halved = halveChunkForTurnCap({ discarded: getDiscardedCount(error) });
        if (halved === "pending_skip") return "continue";
        if (halved === "halved") {
          runtime.tryEmitWorkerInfo(
            ctx.hasUI,
            ctx.ui,
            `Observational memory: observer turn cap — halving chunk to ${chunkEntries.length} ${chunkEntries.length === 1 ? "entry" : "entries"} and retrying`,
          );
          continue;
        }
      }
      // Always try next fallback — don't abort pipeline for a single model failure.
      // Record cooldown so resolveModel skips this model in the next iteration.
      // Deterministic 4xx (e.g. MissingSessionID) additionally cools the
      // resolved model itself: the session model has no candidate config, so
      // without this it would retry identically on every cycle.
      // Any error reaching this point ran a model that fit. Provider errors
      // and timeouts keep error semantics owning the outcome, so the
      // shrink-to-fit pass stays out — but a turn-cap or output cut is
      // input-size-dependent rather than a broken model, so a smaller chunk
      // may still fit the turn budget or the output allowance and the pass
      // stays open for it.
      if (!(error instanceof WorkerStreamError && (error.turnCapExhausted || error.lengthCut)))
        sawAttemptError = true;
      const candidateConfig = stageModelForThinking;
      if (error instanceof WorkerStreamError && error.turnCapExhausted) {
        // Input-size limit, not a broken model: skip in-cycle so the fallback
        // chain is tried now, but never persist a cooldown — a healthy model
        // benched for `cooldownHours` after merely hitting `agentMaxTurns` is
        // what wedged the observer. (The agent returns a partial checkpoint
        // for a committable prefix, and the halve-and-retry above handles a
        // multi-entry chunk with none — so this skip now only runs for a
        // single-entry chunk, which cannot shrink further.)
        runtime.skipFailedForCycle(candidateConfig, "turn_cap");
      } else {
        runtime.recordRetryableError(candidateConfig, error, "observer");
      }
      if (!candidateConfig)
        runtime.recordDeterministicError(
          resolved.model,
          error,
          "observer",
          stageModelConfig(runtime, "observer"),
        );
      debugLog("observer.error", {
        error: String(error),
        retryable: isRetryableError(error),
        deterministic: isDeterministicError(error),
        cooldownWorthy: isCooldownWorthyError(error),
        // Records written before a stream error and discarded with the run.
        discardedCount: getDiscardedCount(error),
        usage: runUsage.snapshot(),
      });
      // A timed-out session model has no candidate config to cool down, so
      // the loop would re-resolve the same stalled model and burn the full
      // deadline on every remaining attempt. Treat the stage as exhausted.
      // A session model cut off by the agent turn cap on a single-entry chunk —
      // or by an output-length cut on an input the preflight accepted — fails
      // the same way for the same reason: the turn budget and the output cap
      // derive from the same window, so a retry spends another whole budget on
      // an identical outcome. (A turn cap on a multi-entry chunk never reaches
      // here: the halve-and-retry above continues on the smaller input.)
      // Candidates differ — turn caps skip in-cycle and provider failures cool
      // down, then the fallback chain takes over.
      if (
        !candidateConfig &&
        (error instanceof WorkerAttemptTimeoutError ||
          (error instanceof WorkerStreamError && (error.turnCapExhausted || error.lengthCut)))
      )
        break;
      // Continue loop — resolveModel will skip the cooled-down model
      continue;
    }
  }

  // All attempts exhausted
  runtime.recordConsolidationStageError(
    ctx,
    "observer",
    new Error("Observer: all model candidates exhausted"),
  );
  return "abort";
}

/**
 * Greedy oldest-first partition of sized items into contiguous batches that
 * each fit `budget`. The first item always starts the first batch even when
 * oversized on its own (prefix-guard semantics, mirroring
 * capSourceEntriesToTokens) — the caller treats an over-budget first batch
 * as unplannable and aborts. Order is preserved. `tokenOf` must price the
 * dispatched rendering (summary/dropper line), not bare content: the planner
 * certifies fit, so unpriced wrappers send over-window batches that fail at
 * runtime and void the whole run into an identical retry every cycle.
 */
function planPrefixBatches<T>(
  items: readonly T[],
  tokenOf: (item: T) => number,
  budget: number,
): T[][] {
  const batches: T[][] = [];
  let batch: T[] = [];
  let used = 0;
  for (const item of items) {
    const tokens = tokenOf(item);
    if (batch.length > 0 && used + tokens > budget) {
      batches.push(batch);
      batch = [];
      used = 0;
    }
    batch.push(item);
    used += tokens;
  }
  if (batch.length > 0) batches.push(batch);
  return batches;
}

/**
 * Snapshot of everything one reflector run needs from the branch: computed
 * once per stage invocation (entries are fixed for the run) and shared by
 * the normal attempt loop and the shrink-to-fit batch pass.
 */
function computeReflectorInput(
  runtime: Runtime,
  entries: Entry[],
  sessionId: string,
  reflectionTokens: number,
) {
  const renderReflection = makeReflectionRenderer(renderOptionsFromConfig(runtime.config));
  const folded = foldLedger(entries);
  const pending = isManualMode(runtime.config) ? readPendingState(sessionId) : undefined;
  const lastReflectionIdx = pending ? -1 : latestCoverageIndex(entries, OM_REFLECTIONS_RECORDED);
  const newObservations = pending
    ? pendingObservationsCreatedAfter(pending, entries, pending.reflection?.coversUpToId)
    : observationsCreatedAfterIndex(entries, lastReflectionIdx);
  const newReflections = pending ? [] : reflectionsCreatedAfterIndex(entries, lastReflectionIdx);
  const newItemsTokens =
    // Rendered lines, not bare content: the agent sends
    // observationToSummaryLine / reflectionToSummaryLine per item, and the
    // fit-check must price what is dispatched (see planPrefixBatches).
    newObservations.reduce(
      (s: number, o: any) => s + estimateStringTokens(observationToSummaryLine(o)),
      0,
    ) +
    newReflections.reduce((s: number, r: any) => s + estimateStringTokens(renderReflection(r)), 0);
  const summaryBudget = Math.floor(runtime.config.reflectorInputMaxTokens * 0.15) * 2;
  const reflectorInputTokens = Math.min(
    newItemsTokens + summaryBudget,
    runtime.config.reflectorInputMaxTokens,
  );
  // Adjust accumulated for pending coverage in manual mode
  let effectiveReflectionTokens = reflectionTokens;
  if (isManualMode(runtime.config)) {
    if (pending?.reflection?.coversUpToId) {
      const idx = entryIndexForId(entries, pending.reflection.coversUpToId);
      if (idx >= 0) effectiveReflectionTokens = rawTokensAfterIndex(entries, idx);
    }
  }
  // Existing memory summaries for context (capped).
  // In manual mode, merge accumulated pending batches with
  // branch data (preserving pre-switch markers).
  const sourceReflections = pending
    ? [
        ...folded.reflections,
        ...(pending.reflectionBatches ?? []).flatMap(
          (b: any) => (b.data as any)?.reflections ?? [],
        ),
      ]
    : folded.reflections;
  const sourceObservations = pending
    ? livePoolObservations(entries, pending)
    : folded.activeObservations;
  const shownReflections = selectExistingReflections(
    sourceReflections,
    Math.floor(runtime.config.reflectorInputMaxTokens * 0.15),
    renderReflection,
  );
  // Already prefix-selected above; render without re-running the cap.
  const existingReflectionsSummary = shownReflections.map(renderReflection).join("\n");
  const existingObservationsSummary = buildExistingObservationsSummary(
    sourceObservations.filter((o: any) => !newObservations.some((no: any) => no.id === o.id)),
    Math.floor(runtime.config.reflectorInputMaxTokens * 0.15),
  );
  const summaryTokens = estimateStringTokens(
    `${existingReflectionsSummary}\n${existingObservationsSummary}`,
  );
  return {
    folded,
    pending,
    newObservations,
    newReflections,
    newItemsTokens,
    reflectorInputTokens,
    effectiveReflectionTokens,
    existingReflectionsSummary,
    supersedableReflectionIds: shownReflections.map((r) => r.id),
    existingObservationsSummary,
    summaryTokens,
  };
}

// ── Reflector stage (with fallback) ─────────────────────────────────────────

export function runReflectorStage(
  pi: ExtensionAPI,
  runtime: Runtime,
  ctx: ConsolidationCtx,
  generation: RuntimeGeneration,
  resolveModel: (stage: "reflector") => Promise<ResolvedModel | undefined>,
): Promise<ReflectorStageResult> {
  return withWorkerUsage("reflector", (usage) =>
    runReflectorStageBody(pi, runtime, ctx, generation, resolveModel, usage),
  );
}

async function runReflectorStageBody(
  pi: ExtensionAPI,
  runtime: Runtime,
  ctx: ConsolidationCtx,
  generation: RuntimeGeneration,
  resolveModel: (stage: "reflector") => Promise<ResolvedModel | undefined>,
  stageUsage: WorkerUsageTracker,
): Promise<ReflectorStageResult> {
  if (!runtime.isGenerationActive(generation)) return { outcome: "abort", sameRunReflections: [] };
  let entries: Entry[];
  let sessionId: string;
  try {
    entries = ctx.sessionManager.getBranch() as Entry[];
    sessionId = ctx.sessionManager.getSessionId();
  } catch (error) {
    if (isStaleExtensionContextError(error)) {
      debugLog("reflector.stale_ctx", { error: String(error) });
      return { outcome: "abort", sameRunReflections: [] };
    }
    throw error;
  }
  let reflectionTokens = 0;
  let observationCoverageId: string | undefined;
  if (isManualMode(runtime.config)) {
    const pending = readPendingState(sessionId);
    // Check any accumulated batch for unprocessed observations, not just the latest.
    // Unanchored-only pending does not launch a review: with no
    // pending.observation coverage point the commit tail below would discard
    // its reflections, burning a model call for nothing. Kept facts stay
    // visible (preamble, pool, recall) until the next recorded batch carries
    // them into a review, or /context compact flushes them.
    const hasPendingObs = (pending.observationBatches ?? []).some(
      (b: any) => (b.data as any)?.observations?.length,
    );
    if (!hasPendingObs) {
      runtime.advanceCursor("reflector", entries.at(-1)?.id ?? "unknown", "skipped");
      return { outcome: "continue", sameRunReflections: [] };
    }
    observationCoverageId = pending.observation?.coversUpToId;
    if (pending.reflection?.coversUpToId) {
      const obsIdx = entryIndexForId(entries, pending.observation?.coversUpToId ?? "");
      const refIdx = entryIndexForId(entries, pending.reflection.coversUpToId);
      if (obsIdx >= 0 && refIdx >= 0 && obsIdx <= refIdx) {
        runtime.advanceCursor("reflector", pending.reflection.coversUpToId, "skipped");
        return { outcome: "continue", sameRunReflections: [] };
      }
      if (refIdx >= 0) {
        reflectionTokens = rawTokensAfterIndex(entries, refIdx);
        if (reflectionTokens < runtime.config.reflectAfterTokens) {
          runtime.advanceCursor("reflector", pending.reflection.coversUpToId, "not_due");
          return { outcome: "continue", sameRunReflections: [] };
        }
      } else {
        reflectionTokens = rawTokensSinceObservationCoverage(entries);
      }
    } else {
      reflectionTokens = rawTokensSinceObservationCoverage(entries);
    }
  } else {
    reflectionTokens = rawTokensSinceReflectionCoverage(entries);
    if (reflectionTokens < runtime.config.reflectAfterTokens) {
      runtime.advanceCursor("reflector", entries.at(-1)?.id ?? "unknown", "not_due");
      return { outcome: "continue", sameRunReflections: [] };
    }
    observationCoverageId = latestCoverageMarkerId(entries, OM_OBSERVATIONS_RECORDED);
    if (!observationCoverageId) {
      runtime.advanceCursor("reflector", entries.at(-1)?.id ?? "unknown", "skipped");
      return { outcome: "continue", sameRunReflections: [] };
    }
  }

  // Snapshot the run input once: entries are fixed for this invocation, and
  // both the attempt loop and the shrink-to-fit batch pass share it.
  const input = computeReflectorInput(runtime, entries, sessionId, reflectionTokens);
  // Keep schema, system prompt and renderer tied to the budgeted snapshot even
  // if settings change while model resolution or a prior batch is awaited.
  const renderOptions = renderOptionsFromConfig(runtime.config);
  const renderReflection = makeReflectionRenderer(renderOptions);
  const reflectorStaticTokens = workerStaticPromptTokens("reflector", renderOptions);

  // Shared commit tail: normal and batched runs both advance the cursor at
  // most once, after all work for this invocation is done.
  const commitReflectorResult = (
    reflections: Reflection[] | undefined,
    errorText: string | undefined,
    resolved: ResolvedModel,
    runUsage: WorkerUsageTracker,
  ): ReflectorStageResult => {
    const stageModelForThinking =
      resolved.source === "candidate" ? resolved.candidateConfig : undefined;
    const thinking = stageThinkingLevel(runtime, "reflector", stageModelForThinking);
    const diagnostics = workerDiagnostics(resolved.model as any, thinking, runUsage);
    if (errorText) {
      handleWorkerErrorAfterClose({
        runtime,
        ctx,
        stage: "reflector",
        worker: "Reflector",
        keptNoun: "completed review",
        errorText,
        resolved,
        stageModelForThinking,
        coverageId: observationCoverageId,
        usage: runUsage.snapshot(),
      });
    }
    if (!reflections || reflections.length === 0) {
      runtime.advanceCursor(
        "reflector",
        observationCoverageId ?? entries.at(-1)?.id ?? "unknown",
        "empty",
      );
      return { outcome: "continue", sameRunReflections: [] };
    }
    if (!observationCoverageId) {
      runtime.advanceCursor("reflector", entries.at(-1)?.id ?? "unknown", "empty");
      return { outcome: "continue", sameRunReflections: [] };
    }
    const data = buildReflectionsRecordedData(reflections, observationCoverageId, diagnostics);
    if (!data) {
      runtime.advanceCursor("reflector", observationCoverageId, "empty");
      return { outcome: "continue", sameRunReflections: [] };
    }
    debugLog("reflector.records", {
      count: reflections.length,
      reflectionTokens: reflections.reduce((s, r) => s + r.tokenCount, 0),
      coversUpToId: observationCoverageId,
      ...diagnostics,
    });
    if (isManualMode(runtime.config)) {
      savePendingReflection(sessionId, {
        coversUpToId: data.coversUpToId,
        data,
      });
    } else {
      if (!appendEntry(pi, runtime, generation, OM_REFLECTIONS_RECORDED, data)) {
        return { outcome: "abort", sameRunReflections: [] };
      }
    }
    runtime.advanceCursor("reflector", data.coversUpToId, "recorded");
    return {
      outcome: "continue",
      sameRunReflections: reflections,
      effectiveReflectionCoverageId: data.coversUpToId,
    };
  };

  // Shrink-to-fit batching: partition the new observations into contiguous
  // batches that each fit the largest resolved window, run them all with that
  // model, merge, and commit once. A batch the input budget certified can
  // still overflow the output allowance; those batches bisect output-
  // adaptively (both halves are processed). Any other batch failure voids the
  // whole run with the cursor unmoved (a partial commit would advance coverage
  // over unreviewed observations). New reflections travel whole in every
  // batch: they are prior-cycle outputs, bounded in practice, and splitting
  // them would change review semantics.
  const runShrunkBatches = async (best: {
    resolved: ResolvedModel;
    ctx: number;
  }): Promise<ReflectorStageResult> => {
    const bestModel = best.resolved.model as any;
    const stageModelForBatch =
      best.resolved.source === "candidate" ? best.resolved.candidateConfig : undefined;
    const batchThinking = stageThinkingLevel(runtime, "reflector", stageModelForBatch);
    // Every batch contributes to the single entry committed below, so this
    // tracker aggregates the calls that produced that entry (including
    // split retries); stageUsage keeps the whole stage cycle for the log.
    const batchUsage = new WorkerUsageTracker();
    // New reflections travel whole in every batch, so they ride in the fixed
    // per-batch overhead alongside the summaries (mirroring the normal-path
    // fit-check, which prices them inside newItemsTokens).
    const newReflectionsTokens = input.newReflections.reduce(
      (s: number, r: any) => s + estimateStringTokens(renderReflection(r)),
      0,
    );
    const batchFixedOverhead =
      input.summaryTokens +
      newReflectionsTokens +
      reflectorStaticTokens +
      WORKER_TURN_HEADROOM_TOKENS;
    const batchBudget = workerInputBudget(best.ctx, bestModel);
    const itemBudget = batchBudget - batchFixedOverhead;
    if (itemBudget <= 0) return { outcome: "abort", sameRunReflections: [] };
    const batches = planPrefixBatches(
      input.newObservations,
      (o) => estimateStringTokens(observationToSummaryLine(o)),
      itemBudget,
    );
    if (input.newObservations.length > 0) {
      // Every batch must fit: planPrefixBatches always starts an oversized
      // item in its own batch, so a single huge observation anywhere in the
      // list — not just at the head — would otherwise send an over-window
      // batch, fail at runtime, and void the whole run into an identical
      // retry every cycle. Abort upfront when any batch overflows.
      const oversized = batches.find(
        (batch) =>
          batch.reduce((s, o) => s + estimateStringTokens(observationToSummaryLine(o)), 0) +
            batchFixedOverhead >
          batchBudget,
      );
      if (oversized) return { outcome: "abort", sameRunReflections: [] };
    }
    const planned = batches.length > 0 ? batches : [[] as Observation[]];
    // The [[]] fallback only fires on empty input (planBatches returns [] for
    // zero observations); the empty batch is skipped below, matching the
    // single-run path semantics. Kept rather than early-returning so the cap
    // check and commit logic stay single-pathed.
    // Bounded by design (see WORKER_SHRINK_MAX_BATCHES): past the cap the
    // pass aborts upfront with the cursor unmoved instead of burning a worker
    // call per batch and still advancing nothing.
    if (planned.length > WORKER_SHRINK_MAX_BATCHES) {
      debugLog("reflector.batch_cap", {
        batchCount: planned.length,
        maxBatches: WORKER_SHRINK_MAX_BATCHES,
        newObsCount: input.newObservations.length,
        model: `${bestModel.provider}/${bestModel.id}`,
      });
      runtime.tryEmitWorkerInfo(
        ctx.hasUI,
        ctx.ui,
        `Observational memory: reflector deferring ${input.newObservations.length} observations ` +
          `(${planned.length} fit-to-window batches exceeds the per-run limit of ${WORKER_SHRINK_MAX_BATCHES}; ` +
          `a larger reflector model would clear the backlog)`,
      );
      return { outcome: "abort", sameRunReflections: [] };
    }
    // Log the plan shape upfront: batch count × sizes is the cost
    // multiplier for this run (bounded by the cap above).
    debugLog("reflector.batch_plan", {
      batchCount: planned.length,
      batchSizes: planned.map((b) => b.length),
      newObsCount: input.newObservations.length,
      model: `${bestModel.provider}/${bestModel.id}`,
    });
    runtime.tryEmitWorkerInfo(
      ctx.hasUI,
      ctx.ui,
      `Observational memory: reflector batching ${input.newObservations.length} observations into ${planned.length} fit-to-window batches on ${bestModel.provider}/${bestModel.id}`,
    );
    let merged: Reflection[] = [];
    let firstError: string | undefined;
    // Output-adaptive queue: a batch the input budget certified can still
    // overflow the output allowance. Bisect it and process both halves (the
    // commit still covers the whole pool at most once — never a prefix).
    // Total executed batches stay bounded by WORKER_SHRINK_MAX_BATCHES.
    const queue: Observation[][] = [...planned];
    const isSessionBest = best.resolved.source !== "candidate";
    let batchRuns = 0;
    // Shared void tail for failures splitting cannot save: committing a
    // prefix would advance coverage over unreviewed observations, so the run
    // is abandoned with the cursor unmoved.
    const voidBatchedRun = (error: unknown): ReflectorStageResult => {
      const candidateConfig = stageModelForBatch;
      if (error instanceof WorkerStreamError && error.turnCapExhausted) {
        runtime.skipFailedForCycle(candidateConfig ?? bestModel, "turn_cap");
      } else if (error instanceof WorkerStreamError && error.lengthCut) {
        // The smallest batch still exceeded the output allowance. Like the
        // normal catch, this is an input-size skip, not model unavailability.
        runtime.skipOversizedForCycle(candidateConfig ?? bestModel);
      } else {
        runtime.recordRetryableError(candidateConfig, error, "reflector");
        if (!candidateConfig)
          runtime.recordDeterministicError(
            bestModel,
            error,
            "reflector",
            stageModelConfig(runtime, "reflector"),
          );
      }
      debugLog("reflector.error", {
        error: String(error),
        retryable: isRetryableError(error),
        deterministic: isDeterministicError(error),
        cooldownWorthy: isCooldownWorthyError(error),
        discardedCount: getDiscardedCount(error),
      });
      runtime.recordConsolidationStageError(ctx, "reflector", error);
      return { outcome: "abort", sameRunReflections: [] };
    };
    while (queue.length > 0) {
      const batch = queue.shift();
      // Empty batches are no-ops (runReflector returns early on empty
      // observations); skip the trivial call and commit empty below.
      if (!batch || batch.length === 0) continue;
      if (!runtime.isGenerationActive(generation))
        return { outcome: "abort", sameRunReflections: [] };
      batchRuns += 1;
      if (batchRuns > WORKER_SHRINK_MAX_BATCHES) {
        debugLog("reflector.batch_cap", {
          batchRuns,
          maxBatches: WORKER_SHRINK_MAX_BATCHES,
          newObsCount: input.newObservations.length,
          model: `${bestModel.provider}/${bestModel.id}`,
        });
        return { outcome: "abort", sameRunReflections: [] };
      }
      debugLog("reflector.batch_start", {
        batchIndex: batchRuns,
        batchCount: planned.length,
        batchObsCount: batch.length,
        model: `${bestModel.provider}/${bestModel.id}`,
        thinking: batchThinking,
      });
      try {
        stageUsage.recordModel(bestModel);
        batchUsage.recordModel(bestModel);
        const { runReflector } = await import("./agents/reflector/agent.js");
        const result = await runWorkerAttempt(
          "reflector",
          runtime.config.workerAttemptTimeoutMs,
          generation.signal,
          (signal) =>
            runReflector({
              renderReflection,
              timestampsEnabled: renderOptions.timestamps,
              supersedesEnabled: renderOptions.supersedes,
              supersedableReflectionIds: input.supersedableReflectionIds,
              model: bestModel,
              apiKey: best.resolved.apiKey,
              headers: withProviderAttributionHeaders(bestModel, best.resolved.headers, sessionId),
              env: best.resolved.env,
              maxOutputTokens: workerOutputAllowance(best.ctx, bestModel),
              reflections: input.newReflections,
              observations: batch,
              existingReflectionsSummary: input.existingReflectionsSummary || undefined,
              existingObservationsSummary: input.existingObservationsSummary || undefined,
              maxTurns: runtime.config.agentMaxTurns,
              thinkingLevel: stageThinkingLevel(runtime, "reflector", stageModelForBatch),
              providerIdleTimeoutMs: runtime.config.providerIdleTimeoutMs,
              signal,
              modelRegistry: ctx.modelRegistry,
              sessionId,
              cacheKey: workerCacheKey("reflector", sessionId),
              cacheRetention: runtime.config.cacheRetention,
              onUsage: (call) => {
                stageUsage.recordCall(call);
                batchUsage.recordCall(call);
              },
            }),
        );
        if (!runtime.isGenerationActive(generation))
          return { outcome: "abort", sameRunReflections: [] };
        if (result.errorAfterClose !== undefined && firstError === undefined) {
          firstError = result.errorAfterClose;
        }
        merged = mergeReflections(merged, result.reflections ?? []);
      } catch (error) {
        if (!runtime.isGenerationActive(generation))
          return { outcome: "abort", sameRunReflections: [] };
        if (isStaleExtensionContextError(error)) {
          debugLog("reflector.stale_ctx", { error: String(error) });
          return { outcome: "abort", sameRunReflections: [] };
        }
        // A turn/output-budget cut is input-size-dependent: bisect the batch
        // and queue both halves (coverage still commits once, over the whole
        // pool). Provider errors, a single item even the smallest batch
        // cannot emit, and a session model that must not spin all void the
        // run with the cursor unmoved — classified like a normal attempt
        // failure so cooldowns and the retry gate behave identically.
        if (
          !isSessionBest &&
          error instanceof WorkerStreamError &&
          (error.lengthCut || error.turnCapExhausted) &&
          batch.length > 1
        ) {
          const mid = Math.max(1, Math.floor(batch.length / 2));
          queue.unshift(batch.slice(0, mid), batch.slice(mid));
          debugLog("reflector.batch_split", {
            batchObsCount: batch.length,
            model: `${bestModel.provider}/${bestModel.id}`,
          });
          continue;
        }
        return voidBatchedRun(error);
      }
    }
    return commitReflectorResult(
      merged.length > 0 ? merged : undefined,
      firstError,
      best.resolved,
      batchUsage,
    );
  };

  // Largest-window model resolved so far (shrink target) and whether any
  // attempt ran a model and failed (which keeps error semantics owning the
  // outcome — the shrink pass only triggers on a pure size-mismatch record).
  let bestFit: { resolved: ResolvedModel; ctx: number } | undefined;
  let sawAttemptError = false;

  // Runs (model calls) are bounded by MAX_STAGE_ATTEMPTS; size-skips are
  // cheap resolution-only iterations with their own continuation budget, so
  // a long chain of too-small models cannot starve the shrink pass.
  let attempt = 0;
  let sizeSkips = 0;
  while (attempt < MAX_STAGE_ATTEMPTS) {
    const resolved = await resolveModel("reflector");
    if (!runtime.isGenerationActive(generation))
      return { outcome: "abort", sameRunReflections: [] };
    if (!resolved) {
      // Total exhaustion on a size-mismatch, turn-cap-only, or output-cut
      // record: batch the input to the largest resolved window and commit
      // once, instead of aborting.
      if (bestFit && !sawAttemptError) return runShrunkBatches(bestFit);
      return { outcome: "abort", sameRunReflections: [] };
    }

    // Candidate provenance is captured during resolution so a settings reload
    // cannot change which model config owns this attempt.
    const stageModelForThinking =
      resolved.source === "candidate" ? resolved.candidateConfig : undefined;
    const thinking = stageThinkingLevel(runtime, "reflector", stageModelForThinking);
    debugLog("model.resolved", {
      stage: "reflector",
      model: modelIdentity(resolved.model as any),
      source: resolved.source,
      thinking,
    });
    debugLog("reflector.start", {
      tokens: input.effectiveReflectionTokens,
      inputTokens: input.reflectorInputTokens,
      newObsCount: input.newObservations.length,
      newRefCount: input.newReflections.length,
      model: modelIdentity(resolved.model as any),
      thinking,
    });
    runtime.tryEmitWorkerInfo(
      ctx.hasUI,
      ctx.ui,
      `Observational memory: reflector running (~${input.effectiveReflectionTokens.toLocaleString()} tokens accumulated, ~${input.reflectorInputTokens.toLocaleString()}-token input)`,
    );

    // Check if the full estimated prompt fits in the model's context window:
    // new items + actual (capped) summaries + measured static overhead
    // (system, the one tool schema, framing) + headroom for later tool turns,
    // against the window minus the output allowance and a safety margin.
    const effectiveRefCtx = effectiveContextWindow(resolved.model as any, stageModelForThinking);
    if (!bestFit || effectiveRefCtx > bestFit.ctx) bestFit = { resolved, ctx: effectiveRefCtx };
    const reflectorEstimatedInput =
      input.newItemsTokens +
      input.summaryTokens +
      reflectorStaticTokens +
      WORKER_TURN_HEADROOM_TOKENS;
    const reflectorInputBudget = workerInputBudget(effectiveRefCtx, resolved.model as any);
    if (reflectorEstimatedInput > reflectorInputBudget) {
      debugLog("reflector.context_window_exceeded", {
        estimatedInput: reflectorEstimatedInput,
        inputBudget: reflectorInputBudget,
        newItemsTokens: input.newItemsTokens,
        summaryTokens: input.summaryTokens,
        staticTokens: reflectorStaticTokens,
        effectiveCtx: effectiveRefCtx,
        model: `${(resolved.model as any).provider}/${(resolved.model as any).id}`,
      });
      // Size-skip only: a too-small window is not a broken model, so this
      // never writes a persisted cooldown. The in-cycle skip advances the
      // fallback chain within this run.
      runtime.skipOversizedForCycle(oversizedIdentityForSkip(resolved));
      runtime.tryEmitInfo(
        ctx.hasUI,
        ctx.ui,
        `Observational memory: reflector skipping ${(resolved.model as any).provider}/${(resolved.model as any).id} (context window ${effectiveRefCtx.toLocaleString()} too small for ~${reflectorEstimatedInput.toLocaleString()}-token input)`,
      );
      sizeSkips += 1;
      if (sizeSkips > MAX_SIZE_SKIP_CONTINUATIONS) {
        // Skip budget spent: every candidate refused the full input. Settle
        // exactly like total exhaustion above — batching to the best window
        // may still fit.
        if (bestFit && !sawAttemptError) return runShrunkBatches(bestFit);
        return { outcome: "abort", sameRunReflections: [] };
      }
      continue;
    }

    const runUsage = new WorkerUsageTracker();
    stageUsage.recordModel(resolved.model as any);
    runUsage.recordModel(resolved.model as any);
    try {
      attempt += 1;
      const { runReflector } = await import("./agents/reflector/agent.js");
      const result = await runWorkerAttempt(
        "reflector",
        runtime.config.workerAttemptTimeoutMs,
        generation.signal,
        (signal) =>
          runReflector({
            renderReflection,
            timestampsEnabled: renderOptions.timestamps,
            supersedesEnabled: renderOptions.supersedes,
            supersedableReflectionIds: input.supersedableReflectionIds,
            model: resolved.model as any,
            apiKey: resolved.apiKey,
            headers: withProviderAttributionHeaders(
              resolved.model as any,
              resolved.headers,
              sessionId,
            ),
            env: resolved.env,
            maxOutputTokens: workerOutputAllowance(effectiveRefCtx, resolved.model as any),
            reflections: input.newReflections,
            observations: input.newObservations,
            existingReflectionsSummary: input.existingReflectionsSummary || undefined,
            existingObservationsSummary: input.existingObservationsSummary || undefined,
            maxTurns: runtime.config.agentMaxTurns,
            thinkingLevel: stageThinkingLevel(runtime, "reflector", stageModelForThinking),
            providerIdleTimeoutMs: runtime.config.providerIdleTimeoutMs,
            signal,
            modelRegistry: ctx.modelRegistry,
            sessionId,
            cacheKey: workerCacheKey("reflector", sessionId),
            cacheRetention: runtime.config.cacheRetention,
            onUsage: (call) => {
              stageUsage.recordCall(call);
              runUsage.recordCall(call);
            },
          }),
      );
      if (!runtime.isGenerationActive(generation))
        return { outcome: "abort", sameRunReflections: [] };

      return commitReflectorResult(result.reflections, result.errorAfterClose, resolved, runUsage);
    } catch (error) {
      if (!runtime.isGenerationActive(generation))
        return { outcome: "abort", sameRunReflections: [] };
      if (isStaleExtensionContextError(error)) {
        debugLog("reflector.stale_ctx", { error: String(error) });
        return { outcome: "abort", sameRunReflections: [] };
      }
      // Output-length cut on an input the preflight accepted: the output
      // allowance — not the model — is at fault, so this is a size miss, not
      // a model defect. Size-skip without any persisted cooldown (the next
      // cycle clears it) and keep shrink-to-fit open: smaller batches need
      // less output too. A session model has no fallback to advance to, so it
      // falls through to the break-glass below instead.
      if (error instanceof WorkerStreamError && error.lengthCut && !error.turnCapExhausted) {
        const candidateConfig = stageModelForThinking;
        if (candidateConfig) {
          const outputAllowance = workerOutputAllowance(effectiveRefCtx, resolved.model as any);
          debugLog("reflector.output_allowance_exceeded", {
            outputAllowance,
            model: `${(resolved.model as any).provider}/${(resolved.model as any).id}`,
            discardedCount: getDiscardedCount(error),
          });
          runtime.skipOversizedForCycle(candidateConfig);
          runtime.tryEmitInfo(
            ctx.hasUI,
            ctx.ui,
            `Observational memory: reflector skipping ${(resolved.model as any).provider}/${(resolved.model as any).id} (output allowance ~${outputAllowance.toLocaleString()} tokens too small for this input)`,
          );
          continue;
        }
      }
      // Any error reaching this point ran a model that fit. Provider errors
      // and timeouts keep error semantics owning the outcome, so the
      // shrink-to-fit pass stays out — but a turn-cap or output cut is
      // input-size-dependent rather than a broken model, so smaller batches
      // may still fit the turn budget or the output allowance and the pass
      // stays open for them.
      if (!(error instanceof WorkerStreamError && (error.turnCapExhausted || error.lengthCut)))
        sawAttemptError = true;
      const candidateConfig = stageModelForThinking;
      if (error instanceof WorkerStreamError && error.turnCapExhausted) {
        runtime.skipFailedForCycle(candidateConfig ?? resolved.model, "turn_cap");
      } else {
        runtime.recordRetryableError(candidateConfig, error, "reflector");
        if (!candidateConfig)
          runtime.recordDeterministicError(
            resolved.model,
            error,
            "reflector",
            stageModelConfig(runtime, "reflector"),
          );
      }
      debugLog("reflector.error", {
        error: String(error),
        retryable: isRetryableError(error),
        deterministic: isDeterministicError(error),
        cooldownWorthy: isCooldownWorthyError(error),
        // Reflections recorded before the run failed and discarded with it.
        discardedCount: getDiscardedCount(error),
        usage: runUsage.snapshot(),
      });
      // A timed-out session model has no candidate config to cool down, so
      // retrying would stall on the same model for the full deadline again. A
      // session model cut off by the agent turn cap — or by an output-length
      // cut on an input the preflight accepted — fails the same way: the turn
      // budget and the output cap derive from the same window, so a retry
      // spends another whole budget on an identical outcome. Candidates
      // differ — they are skipped in-cycle for turn caps (cooled for provider
      // failures), and the fallback chain takes over.
      if (
        !candidateConfig &&
        (error instanceof WorkerAttemptTimeoutError ||
          (error instanceof WorkerStreamError && (error.turnCapExhausted || error.lengthCut)))
      )
        break;
      continue;
    }
  }

  runtime.recordConsolidationStageError(
    ctx,
    "reflector",
    new Error("Reflector: all model candidates exhausted"),
  );
  return { outcome: "abort", sameRunReflections: [] };
}

// ── Dropper stage (with fallback) ───────────────────────────────────────────

/**
 * Snapshot of everything one dropper run needs from the branch: computed once
 * per stage invocation (entries are fixed for the run) and shared by the
 * normal attempt loop and the shrink-to-fit batch pass.
 */
function computeDropperInput(
  runtime: Runtime,
  entries: Entry[],
  sessionId: string,
  sameRunReflections: Reflection[],
  dropTokens: number,
  pressureRun: boolean,
  pendingOverride?: PendingOMState,
) {
  const folded = foldLedger(entries);
  const pending =
    pendingOverride ?? (isManualMode(runtime.config) ? readPendingState(sessionId) : undefined);
  const lastDropIdx = pending ? -1 : latestCoverageIndex(entries, OM_OBSERVATIONS_DROPPED);
  // Candidate scope: a pressure run gets the whole live pool (with an empty
  // post-drop delta there is nothing else to prune), cadence runs keep the
  // post-last-drop delta — pending batches in manual mode, branch markers
  // otherwise.
  const newObservations = pressureRun
    ? livePoolObservations(entries, pending)
    : pending
      ? pendingObservationsCreatedAfter(pending, entries, pending.dropped?.coversUpToId)
      : observationsCreatedAfterIndex(entries, lastDropIdx);
  // In manual mode, merge accumulated reflection batches with
  // branch data (preserving pre-switch markers), matching the
  // dropper's full autoCompact context. Computed before the token pricing
  // below: the per-item cost is the dispatched dropper line, whose coverage
  // tier comes from this same reflection set.
  const pendingReflections = pending
    ? [
        ...folded.reflections,
        ...(pending.reflectionBatches ?? []).flatMap(
          (b: any) => (b.data as any)?.reflections ?? [],
        ),
      ]
    : folded.reflections;
  const reflectionsForDropper = mergeReflections(pendingReflections, sameRunReflections);
  const coverageById = reflectionCoverageMap(newObservations, reflectionsForDropper);
  const dropperNewObsTokens = newObservations.reduce(
    // Rendered dropper lines, not bare content: the agent sends
    // observationToDropperLine per candidate, and the fit-check must price
    // what is dispatched (see planPrefixBatches).
    (s: number, o: any) =>
      s +
      estimateStringTokens(
        observationToDropperLine(o, coverageTierForObservation(o, coverageById)),
      ),
    0,
  );
  const dropperSummaryBudget = Math.floor(runtime.config.dropperInputMaxTokens * 0.2);
  // Deliberately uncapped: the prompt carries every candidate observation, so
  // this has to be the size that will actually be sent — capping it at
  // dropperInputMaxTokens would hide an oversized pressure prompt from the
  // context-window check below and hand it to a model that cannot hold it.
  const dropperInputTokens = dropperNewObsTokens + dropperSummaryBudget;
  // Adjust accumulated for pending coverage in manual mode
  let effectiveDropTokens = dropTokens;
  if (isManualMode(runtime.config)) {
    if (pending?.dropped?.coversUpToId) {
      const idx = entryIndexForId(entries, pending.dropped.coversUpToId);
      if (idx >= 0) effectiveDropTokens = rawTokensAfterIndex(entries, idx);
    }
  }
  // Existing active observations summary for context (capped).
  // In manual mode, merge accumulated pending batches with
  // branch data (preserving pre-switch markers).
  const sourceObsForDropper = pending
    ? livePoolObservations(entries, pending)
    : folded.activeObservations;
  const existingObservationsSummary = buildExistingObservationsSummary(
    sourceObsForDropper.filter((o: any) => !newObservations.some((no: any) => no.id === o.id)),
    Math.floor(runtime.config.dropperInputMaxTokens * 0.2),
  );
  const summaryTokens = estimateStringTokens(existingObservationsSummary);
  return {
    folded,
    pending,
    newObservations,
    dropperNewObsTokens,
    dropperInputTokens,
    effectiveDropTokens,
    existingObservationsSummary,
    summaryTokens,
    reflectionsForDropper,
  };
}

export function runDropperStage(
  pi: ExtensionAPI,
  runtime: Runtime,
  ctx: ConsolidationCtx,
  generation: RuntimeGeneration,
  resolveModel: (stage: "dropper") => Promise<ResolvedModel | undefined>,
  sameRunReflections: Reflection[],
  sameRunReflectionCoverageId: string | undefined,
): Promise<StageOutcome> {
  return withWorkerUsage("dropper", (usage) =>
    runDropperStageBody(
      pi,
      runtime,
      ctx,
      generation,
      resolveModel,
      sameRunReflections,
      sameRunReflectionCoverageId,
      usage,
    ),
  );
}

async function runDropperStageBody(
  pi: ExtensionAPI,
  runtime: Runtime,
  ctx: ConsolidationCtx,
  generation: RuntimeGeneration,
  resolveModel: (stage: "dropper") => Promise<ResolvedModel | undefined>,
  sameRunReflections: Reflection[],
  sameRunReflectionCoverageId: string | undefined,
  stageUsage: WorkerUsageTracker,
): Promise<StageOutcome> {
  if (!runtime.isGenerationActive(generation)) return "abort";
  let entries: Entry[];
  let sessionId: string;
  try {
    entries = ctx.sessionManager.getBranch() as Entry[];
    sessionId = ctx.sessionManager.getSessionId();
  } catch (error) {
    if (isStaleExtensionContextError(error)) {
      debugLog("dropper.stale_ctx", { error: String(error) });
      return "abort";
    }
    throw error;
  }
  let dropTokens = 0;
  let observationCoverageId: string | undefined;
  // One pressure snapshot, taken before the mode-specific gates below and reused
  // by the candidate selection, so the due-check the cursor records and the pool
  // the dropper actually sees all describe the same pool. Manual mode reads the
  // pending file once here and shares it with the gate below.
  const pressurePending = isManualMode(runtime.config) ? readPendingState(sessionId) : undefined;
  const pressurePoolSignature = activePoolSignature(entries, pressurePending);
  const pressureReached = dropperPressureReached(
    runtime.config,
    observationPoolTokens(entries, pressurePending).tokens,
  );
  const pressureAlreadyChecked =
    pressureReached && matchesEmptyPressurePool(runtime, pressurePoolSignature);
  // Pressure bypasses the cadence and new-data gates only while this pool has
  // not already been evaluated under pressure and left unchanged.
  const pressureRun = pressureReached && !pressureAlreadyChecked;
  // Advancing to "skipped"/"not_due" would replace the empty cursor and its
  // signature, re-arming pressure against a pool the dropper already declined —
  // so a pending pressure binding wins over bookkeeping advances.
  const advanceDropperCursor = (entryId: string, state: "skipped" | "not_due"): void => {
    if (!pressureAlreadyChecked) runtime.advanceCursor("dropper", entryId, state);
  };
  if (isManualMode(runtime.config)) {
    const pending = pressurePending ?? readPendingState(sessionId);
    // Check any accumulated batch for unprocessed observations, not just the latest.
    // Unanchored-only pending does not launch a cadence run (same
    // no-coverage-point reason as the reflector gate): kept facts join the
    // next cadence or pressure run's candidate set instead.
    const hasPendingObs = (pending.observationBatches ?? []).some(
      (b: any) => (b.data as any)?.observations?.length,
    );
    if (!hasPendingObs && !pressureRun) {
      advanceDropperCursor(entries.at(-1)?.id ?? "unknown", "skipped");
      return "continue";
    }
    observationCoverageId = pending.observation?.coversUpToId;
    if (pending.dropped?.coversUpToId) {
      const obsIdx = entryIndexForId(entries, pending.observation?.coversUpToId ?? "");
      const dropIdx = entryIndexForId(entries, pending.dropped.coversUpToId);
      if (obsIdx >= 0 && dropIdx >= 0 && obsIdx <= dropIdx && !pressureRun) {
        advanceDropperCursor(pending.dropped.coversUpToId, "skipped");
        return "continue";
      }
      if (dropIdx >= 0) {
        dropTokens = rawTokensAfterIndex(entries, dropIdx);
        if (dropTokens < runtime.config.reflectAfterTokens && !pressureRun) {
          advanceDropperCursor(pending.dropped.coversUpToId, "not_due");
          return "continue";
        }
      } else {
        dropTokens = rawTokensSinceDropCoverage(entries);
      }
    } else {
      dropTokens = rawTokensSinceDropCoverage(entries);
    }
  } else {
    dropTokens = rawTokensSinceDropCoverage(entries);
    if (dropTokens < runtime.config.reflectAfterTokens && !pressureRun) {
      advanceDropperCursor(entries.at(-1)?.id ?? "unknown", "not_due");
      return "continue";
    }
    observationCoverageId = latestCoverageMarkerId(entries, OM_OBSERVATIONS_RECORDED);
    if (!observationCoverageId && !pressureRun) {
      advanceDropperCursor(entries.at(-1)?.id ?? "unknown", "skipped");
      return "continue";
    }
  }
  // A pressure run must still be able to write its drop result somewhere: with
  // the coverage gates bypassed there may be no observation marker to cover,
  // so fall back to the branch tip rather than skipping the run.
  if (!observationCoverageId) observationCoverageId = entries.at(-1)?.id ?? "unknown";

  // Snapshot the run input once: entries are fixed for this invocation, and
  // both the attempt loop and the shrink-to-fit batch pass share it. The
  // manual-mode pending snapshot is the gate's, not a fresh read.
  const input = computeDropperInput(
    runtime,
    entries,
    sessionId,
    sameRunReflections,
    dropTokens,
    pressureRun,
    pressurePending,
  );
  const renderReflection = makeReflectionRenderer(renderOptionsFromConfig(runtime.config));
  const dropperStaticTokens = workerStaticPromptTokens("dropper");
  // Reflections travel whole in every prompt (normal and batched), so they
  // ride in the estimated input alongside the candidates — mirroring the
  // reflector's newItemsTokens, which prices both. All terms price the
  // dispatched rendering with the same CJK-aware estimator as the static side.
  const dropperReflectionsTokens = input.reflectionsForDropper.reduce(
    (s: number, r: any) => s + estimateStringTokens(renderReflection(r)),
    0,
  );

  // Shared commit tail: normal and batched runs both advance the cursor at
  // most once, after all work for this invocation is done.
  const commitDropperResult = (
    droppedIds: string[] | undefined,
    resolved: ResolvedModel,
    runUsage: WorkerUsageTracker,
  ): StageOutcome => {
    const stageModelForThinking =
      resolved.source === "candidate" ? resolved.candidateConfig : undefined;
    const thinking = stageThinkingLevel(runtime, "dropper", stageModelForThinking);
    const diagnostics = workerDiagnostics(resolved.model as any, thinking, runUsage);
    const latestReflectionCoverageId = isManualMode(runtime.config)
      ? input.pending?.reflection?.coversUpToId
      : latestCoverageMarkerId(entries, OM_REFLECTIONS_RECORDED);
    const effectiveReflectionCoverageId = sameRunReflectionCoverageId ?? latestReflectionCoverageId;
    const coversUpToId = earlierCoverageMarkerId(
      entries,
      observationCoverageId,
      effectiveReflectionCoverageId,
    );
    const data =
      coversUpToId && droppedIds
        ? buildObservationsDroppedData(droppedIds, coversUpToId, diagnostics)
        : undefined;
    if (data && coversUpToId) {
      debugLog("dropper.records", {
        count: data.observationIds.length,
        coversUpToId,
        ...diagnostics,
      });
      if (isManualMode(runtime.config)) {
        savePendingDropped(sessionId, { coversUpToId, data });
      } else {
        if (!appendEntry(pi, runtime, generation, OM_OBSERVATIONS_DROPPED, data)) return "abort";
      }
      runtime.advanceCursor("dropper", coversUpToId, "recorded");
    } else {
      // No drops selected (maxDropsAllowed=0 or the model returned no
      // candidates). Under pressure, bind that empty result to the branch tip
      // and to this pool's id signature, so the next due-check skips an
      // unchanged pool instead of repeating the same model call — a pool
      // change rewrites the signature and re-arms pressure.
      runtime.advanceCursor(
        "dropper",
        pressureReached
          ? (entries.at(-1)?.id ?? "unknown")
          : (coversUpToId ?? observationCoverageId ?? entries.at(-1)?.id ?? "unknown"),
        "empty",
        pressureReached ? pressurePoolSignature : undefined,
      );
    }
    return "continue";
  };

  // Shrink-to-fit batching: partition the candidate pool into contiguous
  // batches that each fit the largest resolved window, evaluate every batch
  // with the same pool-wide pressure numbers, merge the raw proposals, and
  // apply the deterministic ranker + global cap once before the single
  // advance. A batch the input budget certified can still overflow the output
  // allowance; those batches bisect output-adaptively (both halves are
  // processed). Any other batch failure voids the run: a partial evaluation
  // is never published, so the cursor stays unmoved.
  const runShrunkBatches = async (best: {
    resolved: ResolvedModel;
    ctx: number;
  }): Promise<StageOutcome> => {
    const bestModel = best.resolved.model as any;
    const stageModelForBatch =
      best.resolved.source === "candidate" ? best.resolved.candidateConfig : undefined;
    const batchThinking = stageThinkingLevel(runtime, "dropper", stageModelForBatch);
    // Every batch contributes to the single entry committed below, so this
    // tracker aggregates the calls that produced that entry; stageUsage keeps
    // the whole stage cycle for the log.
    const batchUsage = new WorkerUsageTracker();
    // Pool-wide pressure basis (stored counts, the same basis the trigger
    // and the agent use): every batch quotes these numbers.
    const poolTokens = input.newObservations.reduce(
      (s: number, o: any) => s + (typeof o.tokenCount === "number" ? o.tokenCount : 0),
      0,
    );
    const globalMaxDrops = maxDropCountForPool(
      input.newObservations,
      poolTokens,
      runtime.config.observationsPoolMaxTokens,
      runtime.config.dropperPoolFullnessThreshold,
    );
    // Fast path: nothing in the pool is droppable (all-critical, or an
    // under-target cadence delta). Commit the empty result without spending
    // model calls — batching a no-drop pool would only re-prove the cap.
    // This binds no model-dependent verdict: globalMaxDrops derives from the
    // pool and config alone (stored counts, pool budget, threshold), never
    // from a window, so a later larger model cannot change it — only a pool
    // change (new signature) re-arms the run.
    if (globalMaxDrops <= 0) return commitDropperResult(undefined, best.resolved, batchUsage);
    const batchFixedOverhead =
      input.summaryTokens +
      dropperReflectionsTokens +
      dropperStaticTokens +
      WORKER_TURN_HEADROOM_TOKENS;
    const batchBudget = workerInputBudget(best.ctx, bestModel);
    const itemBudget = batchBudget - batchFixedOverhead;
    if (itemBudget <= 0) return "abort";
    // Priced as dispatched dropper lines against the pool-wide coverage map
    // (the per-batch agent map agrees per id: tiers derive from reflections
    // alone), so a certified batch cannot overflow at runtime.
    const batchCoverageById = reflectionCoverageMap(
      input.newObservations,
      input.reflectionsForDropper,
    );
    const batchItemTokens = (o: any) =>
      estimateStringTokens(
        observationToDropperLine(o, coverageTierForObservation(o, batchCoverageById)),
      );
    const batches = planPrefixBatches(input.newObservations, batchItemTokens, itemBudget);
    if (input.newObservations.length > 0) {
      // Every batch must fit: a single huge candidate anywhere in the pool
      // would otherwise send an over-window batch, fail at runtime, and void
      // the whole run into an identical retry every cycle. Abort upfront.
      const oversized = batches.find(
        (batch) =>
          batch.reduce((s, o) => s + batchItemTokens(o), 0) + batchFixedOverhead > batchBudget,
      );
      if (oversized) return "abort";
    }
    const planned = batches.length > 0 ? batches : [[] as typeof input.newObservations];
    // The [[]] fallback only fires on an empty pool; the empty batch is
    // skipped below, matching the single-run path. Kept rather than
    // early-returning so the cap check and commit logic stay single-pathed.
    // Bounded by design (see WORKER_SHRINK_MAX_BATCHES): past the cap the
    // pass aborts upfront with the cursor unmoved instead of burning a worker
    // call per batch and still advancing nothing.
    if (planned.length > WORKER_SHRINK_MAX_BATCHES) {
      debugLog("dropper.batch_cap", {
        batchCount: planned.length,
        maxBatches: WORKER_SHRINK_MAX_BATCHES,
        candidateCount: input.newObservations.length,
        model: `${bestModel.provider}/${bestModel.id}`,
      });
      runtime.tryEmitWorkerInfo(
        ctx.hasUI,
        ctx.ui,
        `Observational memory: dropper deferring ${input.newObservations.length} candidates ` +
          `(${planned.length} fit-to-window batches exceeds the per-run limit of ${WORKER_SHRINK_MAX_BATCHES}; ` +
          `a larger dropper model would clear the pool)`,
      );
      return "abort";
    }
    // Log the plan shape upfront: batch count × sizes is the cost
    // multiplier for this run (bounded by the cap above).
    debugLog("dropper.batch_plan", {
      batchCount: planned.length,
      batchSizes: planned.map((b) => b.length),
      candidateCount: input.newObservations.length,
      model: `${bestModel.provider}/${bestModel.id}`,
    });
    runtime.tryEmitWorkerInfo(
      ctx.hasUI,
      ctx.ui,
      `Observational memory: dropper batching ${input.newObservations.length} candidates into ${planned.length} fit-to-window batches on ${bestModel.provider}/${bestModel.id}`,
    );
    const seen = new Set<string>();
    const mergedProposals: string[] = [];
    // Output-adaptive queue (see the reflector pass): bisect turn/output-cut
    // batches and process both halves; the deterministic ranker + global cap
    // still apply once over the merged union. Total executed batches stay
    // bounded by WORKER_SHRINK_MAX_BATCHES.
    const queue = [...planned];
    const isSessionBest = best.resolved.source !== "candidate";
    let batchRuns = 0;
    // Shared void tail for failures splitting cannot save: a partial
    // evaluation is never published, so the run is abandoned with the cursor
    // unmoved.
    const voidBatchedRun = (error: unknown): StageOutcome => {
      const candidateConfig = stageModelForBatch;
      if (error instanceof WorkerStreamError && error.turnCapExhausted) {
        runtime.skipFailedForCycle(candidateConfig ?? bestModel, "turn_cap");
      } else if (error instanceof WorkerStreamError && error.lengthCut) {
        // The smallest batch still exceeded the output allowance. Like the
        // normal catch, this is an input-size skip, not model unavailability.
        runtime.skipOversizedForCycle(candidateConfig ?? bestModel);
      } else {
        runtime.recordRetryableError(candidateConfig, error, "dropper");
        if (!candidateConfig)
          runtime.recordDeterministicError(
            bestModel,
            error,
            "dropper",
            stageModelConfig(runtime, "dropper"),
          );
      }
      debugLog("dropper.error", {
        error: String(error),
        retryable: isRetryableError(error),
        deterministic: isDeterministicError(error),
        cooldownWorthy: isCooldownWorthyError(error),
        discardedCount: getDiscardedCount(error),
      });
      runtime.recordConsolidationStageError(ctx, "dropper", error);
      return "abort";
    };
    while (queue.length > 0) {
      const batch = queue.shift();
      if (!batch || batch.length === 0) continue;
      if (!runtime.isGenerationActive(generation)) return "abort";
      batchRuns += 1;
      if (batchRuns > WORKER_SHRINK_MAX_BATCHES) {
        debugLog("dropper.batch_cap", {
          batchRuns,
          maxBatches: WORKER_SHRINK_MAX_BATCHES,
          candidateCount: input.newObservations.length,
          model: `${bestModel.provider}/${bestModel.id}`,
        });
        return "abort";
      }
      debugLog("dropper.batch_start", {
        batchIndex: batchRuns,
        batchCount: planned.length,
        batchCandidateCount: batch.length,
        model: `${bestModel.provider}/${bestModel.id}`,
        thinking: batchThinking,
      });
      try {
        stageUsage.recordModel(bestModel);
        batchUsage.recordModel(bestModel);
        const { runDropper } = await import("./agents/dropper/agent.js");
        const proposed = await runWorkerAttempt(
          "dropper",
          runtime.config.workerAttemptTimeoutMs,
          generation.signal,
          (signal) =>
            runDropper({
              renderReflection,
              model: bestModel,
              apiKey: best.resolved.apiKey,
              headers: withProviderAttributionHeaders(bestModel, best.resolved.headers, sessionId),
              env: best.resolved.env,
              reflections: input.reflectionsForDropper,
              observations: batch,
              existingObservationsSummary: input.existingObservationsSummary || undefined,
              budgetTokens: runtime.config.observationsPoolMaxTokens,
              skipFullness: runtime.config.dropperPoolFullnessThreshold,
              pressure: { tokens: poolTokens, maxDrops: globalMaxDrops },
              rawProposals: true,
              maxOutputTokens: workerOutputAllowance(best.ctx, bestModel),
              maxTurns: runtime.config.agentMaxTurns,
              thinkingLevel: stageThinkingLevel(runtime, "dropper", stageModelForBatch),
              providerIdleTimeoutMs: runtime.config.providerIdleTimeoutMs,
              signal,
              modelRegistry: ctx.modelRegistry,
              sessionId,
              cacheKey: workerCacheKey("dropper", sessionId),
              cacheRetention: runtime.config.cacheRetention,
              onUsage: (call) => {
                stageUsage.recordCall(call);
                batchUsage.recordCall(call);
              },
            }),
        );
        if (!runtime.isGenerationActive(generation)) return "abort";
        for (const id of proposed ?? []) {
          if (!seen.has(id)) {
            seen.add(id);
            mergedProposals.push(id);
          }
        }
      } catch (error) {
        if (!runtime.isGenerationActive(generation)) return "abort";
        if (isStaleExtensionContextError(error)) {
          debugLog("dropper.stale_ctx", { error: String(error) });
          return "abort";
        }
        // A turn/output-budget cut is input-size-dependent: bisect the batch
        // and queue both halves (the union still merges everything before
        // the single global selection). Provider errors, a single candidate
        // even the smallest batch cannot emit, and a session model that must
        // not spin all void the run with the cursor unmoved.
        if (
          !isSessionBest &&
          error instanceof WorkerStreamError &&
          (error.lengthCut || error.turnCapExhausted) &&
          batch.length > 1
        ) {
          const mid = Math.max(1, Math.floor(batch.length / 2));
          queue.unshift(batch.slice(0, mid), batch.slice(mid));
          debugLog("dropper.batch_split", {
            batchCandidateCount: batch.length,
            model: `${bestModel.provider}/${bestModel.id}`,
          });
          continue;
        }
        return voidBatchedRun(error);
      }
    }
    const selected = selectDropCandidates(
      mergedProposals,
      input.newObservations,
      globalMaxDrops,
      input.reflectionsForDropper,
    );
    return commitDropperResult(
      selected.length > 0 ? selected : undefined,
      best.resolved,
      batchUsage,
    );
  };

  // Largest-window model resolved so far (shrink target) and whether any
  // attempt ran a model and failed (which keeps error semantics owning the
  // outcome — the shrink pass only triggers on a pure size-mismatch record).
  let bestFit: { resolved: ResolvedModel; ctx: number } | undefined;
  let sawAttemptError = false;

  // Runs (model calls) are bounded by MAX_STAGE_ATTEMPTS; size-skips are
  // cheap resolution-only iterations with their own continuation budget, so
  // a long chain of too-small models cannot starve the shrink pass.
  let attempt = 0;
  let sizeSkips = 0;
  while (attempt < MAX_STAGE_ATTEMPTS) {
    const resolved = await resolveModel("dropper");
    if (!runtime.isGenerationActive(generation)) return "abort";
    if (!resolved) {
      // Total exhaustion on a size-mismatch, turn-cap-only, or output-cut
      // record: batch the pool to the largest resolved window and commit
      // once, instead of aborting.
      if (bestFit && !sawAttemptError) return runShrunkBatches(bestFit);
      return "abort";
    }

    // Candidate provenance is captured during resolution so a settings reload
    // cannot change which model config owns this attempt.
    const stageModelForThinking =
      resolved.source === "candidate" ? resolved.candidateConfig : undefined;
    const thinking = stageThinkingLevel(runtime, "dropper", stageModelForThinking);
    debugLog("model.resolved", {
      stage: "dropper",
      model: modelIdentity(resolved.model as any),
      source: resolved.source,
      thinking,
    });
    debugLog("dropper.start", {
      tokens: input.effectiveDropTokens,
      inputTokens: input.dropperInputTokens,
      candidateCount: input.newObservations.length,
      model: modelIdentity(resolved.model as any),
      thinking,
    });
    runtime.tryEmitWorkerInfo(
      ctx.hasUI,
      ctx.ui,
      `Observational memory: dropper running (~${input.effectiveDropTokens.toLocaleString()} tokens accumulated, ~${input.dropperInputTokens.toLocaleString()}-token input)`,
    );

    // Check if the full estimated prompt fits in the model's context window:
    // candidates + reflections + actual (capped) summary + measured static
    // overhead (system, the one tool schema, framing) + headroom for later
    // tool turns, against the window minus the output allowance and a safety
    // margin.
    const effectiveDropCtx = effectiveContextWindow(resolved.model as any, stageModelForThinking);
    if (!bestFit || effectiveDropCtx > bestFit.ctx) bestFit = { resolved, ctx: effectiveDropCtx };
    const dropperEstimatedInput =
      input.dropperNewObsTokens +
      dropperReflectionsTokens +
      input.summaryTokens +
      dropperStaticTokens +
      WORKER_TURN_HEADROOM_TOKENS;
    const dropperInputBudget = workerInputBudget(effectiveDropCtx, resolved.model as any);
    if (dropperEstimatedInput > dropperInputBudget) {
      debugLog("dropper.context_window_exceeded", {
        estimatedInput: dropperEstimatedInput,
        inputBudget: dropperInputBudget,
        newObsTokens: input.dropperNewObsTokens,
        reflectionsTokens: dropperReflectionsTokens,
        summaryTokens: input.summaryTokens,
        staticTokens: dropperStaticTokens,
        effectiveCtx: effectiveDropCtx,
        model: `${(resolved.model as any).provider}/${(resolved.model as any).id}`,
      });
      // Size-skip only: a too-small window is not a broken model, so this
      // never writes a persisted cooldown. The in-cycle skip advances the
      // fallback chain within this run.
      runtime.skipOversizedForCycle(oversizedIdentityForSkip(resolved));
      runtime.tryEmitInfo(
        ctx.hasUI,
        ctx.ui,
        `Observational memory: dropper skipping ${(resolved.model as any).provider}/${(resolved.model as any).id} (context window ${effectiveDropCtx.toLocaleString()} too small for ~${dropperEstimatedInput.toLocaleString()}-token input)`,
      );
      sizeSkips += 1;
      if (sizeSkips > MAX_SIZE_SKIP_CONTINUATIONS) {
        // Skip budget spent: every candidate refused the full pool. Settle
        // exactly like total exhaustion above — batching to the best window
        // may still fit.
        if (bestFit && !sawAttemptError) return runShrunkBatches(bestFit);
        return "abort";
      }
      continue;
    }

    const runUsage = new WorkerUsageTracker();
    stageUsage.recordModel(resolved.model as any);
    runUsage.recordModel(resolved.model as any);
    try {
      attempt += 1;
      const { runDropper } = await import("./agents/dropper/agent.js");
      const droppedIds = await runWorkerAttempt(
        "dropper",
        runtime.config.workerAttemptTimeoutMs,
        generation.signal,
        (signal) =>
          runDropper({
            renderReflection,
            model: resolved.model as any,
            apiKey: resolved.apiKey,
            headers: withProviderAttributionHeaders(
              resolved.model as any,
              resolved.headers,
              sessionId,
            ),
            env: resolved.env,
            maxOutputTokens: workerOutputAllowance(effectiveDropCtx, resolved.model as any),
            reflections: input.reflectionsForDropper,
            observations: input.newObservations,
            existingObservationsSummary: input.existingObservationsSummary || undefined,
            budgetTokens: runtime.config.observationsPoolMaxTokens,
            skipFullness: runtime.config.dropperPoolFullnessThreshold,
            maxTurns: runtime.config.agentMaxTurns,
            thinkingLevel: stageThinkingLevel(runtime, "dropper", stageModelForThinking),
            providerIdleTimeoutMs: runtime.config.providerIdleTimeoutMs,
            signal,
            modelRegistry: ctx.modelRegistry,
            sessionId,
            cacheKey: workerCacheKey("dropper", sessionId),
            cacheRetention: runtime.config.cacheRetention,
            onUsage: (call) => {
              stageUsage.recordCall(call);
              runUsage.recordCall(call);
            },
          }),
      );
      if (!runtime.isGenerationActive(generation)) return "abort";
      return commitDropperResult(droppedIds, resolved, runUsage);
    } catch (error) {
      if (!runtime.isGenerationActive(generation)) return "abort";
      if (isStaleExtensionContextError(error)) {
        debugLog("dropper.stale_ctx", { error: String(error) });
        return "abort";
      }
      // Output-length cut on an input the preflight accepted: the output
      // allowance — not the model — is at fault, so this is a size miss, not
      // a model defect. Size-skip without any persisted cooldown (the next
      // cycle clears it) and keep shrink-to-fit open: smaller batches need
      // less output too. A session model has no fallback to advance to, so it
      // falls through to the break-glass below instead.
      if (error instanceof WorkerStreamError && error.lengthCut && !error.turnCapExhausted) {
        const candidateConfig = stageModelForThinking;
        if (candidateConfig) {
          const outputAllowance = workerOutputAllowance(effectiveDropCtx, resolved.model as any);
          debugLog("dropper.output_allowance_exceeded", {
            outputAllowance,
            model: `${(resolved.model as any).provider}/${(resolved.model as any).id}`,
            discardedCount: getDiscardedCount(error),
          });
          runtime.skipOversizedForCycle(candidateConfig);
          runtime.tryEmitInfo(
            ctx.hasUI,
            ctx.ui,
            `Observational memory: dropper skipping ${(resolved.model as any).provider}/${(resolved.model as any).id} (output allowance ~${outputAllowance.toLocaleString()} tokens too small for this input)`,
          );
          continue;
        }
      }
      // Any error reaching this point ran a model that fit. Provider errors
      // and timeouts keep error semantics owning the outcome, so the
      // shrink-to-fit pass stays out — but a turn-cap or output cut is
      // input-size-dependent rather than a broken model, so smaller batches
      // may still fit the turn budget or the output allowance and the pass
      // stays open for them.
      if (!(error instanceof WorkerStreamError && (error.turnCapExhausted || error.lengthCut)))
        sawAttemptError = true;
      const candidateConfig = stageModelForThinking;
      if (error instanceof WorkerStreamError && error.turnCapExhausted) {
        runtime.skipFailedForCycle(candidateConfig ?? resolved.model, "turn_cap");
      } else {
        runtime.recordRetryableError(candidateConfig, error, "dropper");
        if (!candidateConfig)
          runtime.recordDeterministicError(
            resolved.model,
            error,
            "dropper",
            stageModelConfig(runtime, "dropper"),
          );
      }
      debugLog("dropper.error", {
        error: String(error),
        retryable: isRetryableError(error),
        deterministic: isDeterministicError(error),
        cooldownWorthy: isCooldownWorthyError(error),
        // Drop candidates recorded before the run failed and discarded with it.
        discardedCount: getDiscardedCount(error),
        usage: runUsage.snapshot(),
      });
      // A timed-out session model has no candidate config to cool down, so
      // retrying would stall on the same model for the full deadline again. A
      // session model cut off by the agent turn cap — or by an output-length
      // cut on an input the preflight accepted — fails the same way: the turn
      // budget and the output cap derive from the same window, so a retry
      // spends another whole budget on an identical outcome. Candidates
      // differ — they are skipped in-cycle for turn caps (cooled for provider
      // failures), and the fallback chain takes over.
      if (
        !candidateConfig &&
        (error instanceof WorkerAttemptTimeoutError ||
          (error instanceof WorkerStreamError && (error.turnCapExhausted || error.lengthCut)))
      )
        break;
      continue;
    }
  }

  runtime.recordConsolidationStageError(
    ctx,
    "dropper",
    new Error("Dropper: all model candidates exhausted"),
  );
  return "abort";
}
