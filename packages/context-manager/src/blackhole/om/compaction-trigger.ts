// Forked from pi-blackhole v0.5.20 src/om/compaction-trigger.ts (MIT, © 2026 k0valik).
/**
 * Threshold auto-compaction as a boundary consumer (design B5, task 4.28).
 *
 * Upstream polled `ctx.isIdle()` after `agent_end` and called `ctx.compact()` (or, mid-run, the
 * private inline-compaction adapter). The fork delivers the compaction on pi's boundary API
 * instead: the consumer returns a `compaction` entry draft from `agent_before_settle` (default),
 * also from `turn_end` for `midRunCompaction: "resume"` and for every non-persisted session, and
 * never sets `continue`. Persisted `"pause"` keeps upstream's public `ctx.compact()` at `turn_end`.
 *
 * Gates (all evaluated from persisted entries, never from drafts returned earlier): compaction
 * mode, skip-for-providers, `compactInFlight`, aborted signal, retry backoff, threshold,
 * unpaired trailing tool call (over `event.context.contextMessages`), no compaction draft in the
 * incoming entries, none at a boundary directly after a compacting one, no settle draft when the
 * run already compacted, an undefined vendored preparation, invalid pi compaction settings.
 * A draft carries `details["context-manager.boundary"] = true`; the builder is the same
 * `buildCompactionResult` that serves `session_before_compact`.
 *
 * Registration: `agent_start`, `agent_end`, `turn_end`, `agent_before_settle`. The two boundary
 * handlers must run before every other boundary consumer (lowest order, design B4).
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getModelProvider, matchesSkippedProvider } from "../core/provider-skip.js";
import { buildCompactionResult } from "../hooks/before-compact.js";
import { BOUNDARY_MARKER } from "../hooks/boundary-compactions.js";
import { getCompactionSettings } from "../pi-vendor/compaction-settings.js";
import { prepareCompaction } from "../pi-vendor/prepare-compaction.js";
import { debugLog } from "./debug-log.js";
import { type Entry, rawTokensSinceLastCompaction } from "./ledger/index.js";
import { autoCompactThreshold } from "./model-budget.js";
import { AUTO_RETRY_ERROR_RE } from "./retryable-error.js";
import type { Runtime } from "./runtime.js";
import { hasTrailingUnpairedToolCall } from "./unpaired.js";

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  return String(error);
}

function isStaleExtensionContextError(error: unknown): boolean {
  const message = getErrorMessage(error);
  return message.includes("extension ctx is stale") || message.includes("ctx is stale");
}

/** Cap for the per-session stale-skip warn set (bounds memory on long-lived
 * processes hosting many subagent sessions). When the cap is hit the whole
 * set is cleared, so all sessions become warn-eligible again. */
export const STALE_SKIP_WARN_MAX_SESSIONS = 100;

/** Record an auto-compaction that was skipped because the extension ctx went
 * stale at the compaction boundary (issue #92).
 * Always bumps the process-wide counter; warns once per session — via the UI
 * when one exists, console.warn otherwise (headless sessions have no other
 * channel). */
export function recordStaleCtxSkip(
  runtime: {
    staleCtxSkippedCompactions?: number;
    staleCtxWarnedSessions?: Set<string>;
  },
  hasUI: boolean,
  ui: { notify: (message: string, level: string) => void } | undefined,
  sessionId: string,
): void {
  runtime.staleCtxSkippedCompactions = (runtime.staleCtxSkippedCompactions ?? 0) + 1;
  const warned = (runtime.staleCtxWarnedSessions ??= new Set<string>());
  if (warned.has(sessionId)) return;
  if (warned.size >= STALE_SKIP_WARN_MAX_SESSIONS) warned.clear();
  warned.add(sessionId);
  const message =
    `Observational memory: auto-compaction skipped — the extension ctx went stale at the compaction ` +
    `boundary (the session was replaced or disposed); ` +
    `see /context memory status`;
  notifySafely(hasUI, ui, message, "warning");
  if (!hasUI) console.warn(message);
}

function notifySafely(
  hasUI: boolean,
  ui: any,
  message: string,
  level: "info" | "warning" | "error",
): void {
  if (!hasUI) return;
  try {
    ui?.notify(message, level);
  } catch (error) {
    if (!isStaleExtensionContextError(error)) throw error;
  }
}

/**
 * Shared config gating for auto-compaction (agent_end and turn_end paths).
 * Returns null when compaction may proceed, or a skip reason string.
 */
function autoCompactionSkipReason(runtime: Runtime): string | null {
  if (runtime.config.compaction === "off") return "compaction_off";
  if (runtime.config.compaction === "manual") return "compaction_manual";
  if (runtime.config.compactionEngine === "pi-default") return "compactionEngine_pi_default";
  // NOTE: memory does not gate compaction — memory:false + compaction:auto = compact without OM

  // LEGACY: old config key guards — only apply when new keys are absent (unmigrated config)
  if (runtime.config.compaction === undefined && runtime.config.compactionEngine === undefined) {
    if (runtime.config.passive === true) return "passive";
    if (runtime.config.noAutoCompact === true) return "manual";
    // Don't force Pi to compact unless the user explicitly opted into blackhole's pipeline.
    if (runtime.config.overrideDefaultCompaction === false)
      return "overrideDefaultCompaction_false";
  }
  return null;
}

export const MID_RUN_RETRY_MAX_DELAY_MS = 30_000;

type RetryRuntime = {
  midRunCompactionRetry: { failures: number; retryAfter: number };
};

/** Clear backoff state after a successful compaction or pressure relief. */
export function resetMidRunRetry(runtime: RetryRuntime): void {
  runtime.midRunCompactionRetry = { failures: 0, retryAfter: 0 };
}

/** Arm the next retry after `delay` ms (1s, 2s, … capped at 30s). Returns the delay. */
export function recordMidRunFailure(runtime: RetryRuntime): number {
  const failures = runtime.midRunCompactionRetry.failures + 1;
  const delay = Math.min(MID_RUN_RETRY_MAX_DELAY_MS, 1000 * 2 ** (failures - 1));
  runtime.midRunCompactionRetry = {
    failures,
    retryAfter: Date.now() + delay,
  };
  return delay;
}

const retryInSeconds = (delayMs: number) => `; retrying in ${Math.ceil(delayMs / 1000)}s`;


/** Why a boundary compaction was skipped because of an error (one `[context-manager]` warning per session per cause). */
export type SkipCause = "builder_failed" | "invalid_settings";

/** Per-session boundary state (in memory only). */
interface BoundaryState {
  /** Latest compaction entry id on the branch when the current run started; `undefined` = no run seen yet. */
  runStartCompactionId: string | null | undefined;
  /** Latest compaction entry id at the previous boundary evaluation; `undefined` = none yet. */
  lastSeenCompactionId: string | null | undefined;
  /** Set when the fork itself called `ctx.compact()` in the current run (it may not be persisted yet). */
  compactCalledInRun: boolean;
  /** Causes already warned about in this session. */
  warned: Set<SkipCause>;
}

const sessions = new WeakMap<object, BoundaryState>();

function stateFor(ctx: any): BoundaryState {
  const key: object = ctx?.sessionManager ?? ctx ?? sessions;
  let state = sessions.get(key);
  if (!state) {
    state = { runStartCompactionId: undefined, lastSeenCompactionId: undefined, compactCalledInRun: false, warned: new Set() };
    sessions.set(key, state);
  }
  return state;
}

/** Id of the newest `compaction` entry on the branch (backwards scan), or null. */
function latestCompactionId(entries: readonly Entry[]): string | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i] as { type?: string; id?: string };
    if (entry.type === "compaction") return entry.id ?? null;
  }
  return null;
}

const errorClass = (error: unknown): string =>
  error instanceof Error ? error.constructor.name || error.name || "Error" : typeof error;

/** One `[context-manager]` warning per session per cause, so one cause cannot silence another (K11). */
function warnOnce(state: BoundaryState, cause: SkipCause, detail: string): void {
  if (state.warned.has(cause)) return;
  state.warned.add(cause);
  console.warn(`[context-manager] compaction skipped: ${cause} (${detail})`);
}

type BoundaryHook = "turn_end" | "agent_before_settle";

/** The `{ entries }` result pi merges (`BoundaryResult`); drafts are pi's `SessionBoundaryDraft`s. */
type BoundaryOut = { entries: any[] } | undefined;

export function registerCompactionTrigger(pi: ExtensionAPI, runtime: Runtime): void {
  pi.on("agent_start", (_event: any, ctx: any) => {
    // Reset the info gate — allow one info notification during the new turn.
    runtime.resetInfoGate();

    // agent_start fires before the first boundary, so load the current config here.
    if (ctx?.cwd) {
      runtime.ensureConfig(ctx.cwd, (msg: string) => ctx.ui?.notify?.(msg, "warning"));
    }

    // Leftover idle-wait controller of an older run: abort and drop it.
    if (runtime.autoCompactionController) {
      runtime.autoCompactionController.abort();
      runtime.autoCompactionController = null;
      runtime.compactInFlight = false;
    }

    // A new run: remember where the compaction history stood ("the run already compacted" gate). It is also
    // the baseline of the "directly after a compacting boundary" gate, which concerns adjacent boundaries of
    // one run: in `off` mode `turn_end` never evaluates, so without this a compaction of run N would be seen
    // as "new" at run N+1's first settle and suppress it (review r1 B1).
    const state = stateFor(ctx);
    state.compactCalledInRun = false;
    try {
      state.runStartCompactionId = latestCompactionId(ctx.sessionManager.getBranch() as Entry[]);
      state.lastSeenCompactionId = state.runStartCompactionId;
    } catch (error) {
      if (!isStaleExtensionContextError(error)) throw error;
    }
  });

  pi.on("agent_end", (_event: any, ctx: any) => {
    try {
      handleAgentEnd(ctx, runtime);
    } catch (error) {
      if (isStaleExtensionContextError(error)) return;
      throw error;
    }
  });

  // The boundary consumers. Mid-run (`turn_end`) only for `resume` and non-persisted sessions
  // (persisted `pause` calls `ctx.compact()`); `agent_before_settle` for every mode.
  pi.on("turn_end", async (event: any, ctx: any) => boundary(pi, runtime, "turn_end", event, ctx));
  pi.on("agent_before_settle", async (event: any, ctx: any) => boundary(pi, runtime, "agent_before_settle", event, ctx));
}

async function boundary(
  pi: ExtensionAPI,
  runtime: Runtime,
  hook: BoundaryHook,
  event: any,
  ctx: any,
): Promise<BoundaryOut> {
  // Captured up front: a stale ctx throws on every session-bound read (issue #92).
  let sessionId = "<unknown>";
  let hasUI = false;
  let ui: any;
  try {
    sessionId = ctx.sessionManager.getSessionId();
    hasUI = ctx.hasUI === true;
    ui = ctx.ui;
  } catch (error) {
    if (!isStaleExtensionContextError(error)) throw error;
  }
  try {
    return await evaluateBoundary(pi, runtime, hook, event, ctx);
  } catch (error) {
    if (!isStaleExtensionContextError(error)) throw error;
    // The session went away under the boundary handler: count it and say so once per session.
    recordStaleCtxSkip(runtime, hasUI, ui, sessionId);
    return undefined;
  }
}

async function evaluateBoundary(
  pi: ExtensionAPI,
  runtime: Runtime,
  hook: BoundaryHook,
  event: any,
  ctx: any,
): Promise<BoundaryOut> {
  runtime.ensureConfig(ctx.cwd, (msg) => ctx.ui?.notify?.(msg, "warning"));
  const dbg = (ev: string, d?: Record<string, unknown>) =>
    debugLog(`compaction_trigger.${hook}.${ev}`, d, runtime.config.debugLog === true);

  const mode = runtime.config.midRunCompaction ?? "off";
  // Non-persisted sessions (SessionManager.inMemory(): SDK/flow runners) take the boundary draft
  // at both hooks in every mode and never call `ctx.compact()` (their parent disposes them right
  // after agent_end, issue #92). Persisted sessions keep the configured semantics.
  const nonPersisted = ctx?.sessionManager?.isPersisted?.() === false;
  const pausePersisted = mode === "pause" && !nonPersisted;
  if (hook === "turn_end" && mode === "off" && !nonPersisted) {
    dbg("skip", { reason: "midRunCompaction_off" });
    return undefined;
  }
  const skipReason = autoCompactionSkipReason(runtime);
  if (skipReason) {
    dbg("skip", { reason: skipReason });
    return undefined;
  }
  if (matchesSkippedProvider(runtime.config, ctx.model)) {
    dbg("skip", { reason: "provider_skipped", provider: getModelProvider(ctx.model) });
    return undefined;
  }
  if (runtime.compactInFlight) {
    dbg("skip", { reason: "compactInFlight" });
    return undefined;
  }
  if (ctx.signal?.aborted === true) {
    dbg("skip", { reason: "active_run_aborted" });
    return undefined;
  }

  const state = stateFor(ctx);
  const entries = ctx.sessionManager.getBranch() as Entry[];
  const latestId = latestCompactionId(entries);
  const previousId = state.lastSeenCompactionId;
  state.lastSeenCompactionId = latestId;
  // A compaction appeared since the previous boundary: the one that compacted (ours, once committed, or pi's).
  const directlyAfterCompaction = previousId !== undefined && latestId !== previousId;

  // Effective threshold derived from the session model's context window when
  // compactAfterRatio / compactReserveTokens are configured; fixed token
  // count otherwise (issue #60). Evaluated per event, so a mid-session
  // /model switch is picked up on the next check.
  const threshold = autoCompactThreshold(runtime.config, ctx.model);
  const tokens = rawTokensSinceLastCompaction(entries);
  if (tokens < threshold) {
    // Pressure relieved (a compaction ran) — clear any failure backoff.
    resetMidRunRetry(runtime);
    return undefined;
  }
  if (Date.now() < runtime.midRunCompactionRetry.retryAfter) {
    // A previous attempt failed recently; retrying every boundary would thrash the same failure.
    dbg("skip", {
      reason: "retry_backoff",
      tokens,
      failures: runtime.midRunCompactionRetry.failures,
      retryAfter: runtime.midRunCompactionRetry.retryAfter,
    });
    return undefined;
  }
  if ((event.entries as { type?: string }[] | undefined)?.some((draft) => draft?.type === "compaction")) {
    dbg("skip", { reason: "compaction_draft_present" });
    return undefined;
  }
  const contextMessages = event.context?.contextMessages as unknown[] | undefined;
  if (contextMessages && hasTrailingUnpairedToolCall(contextMessages)) {
    dbg("skip", { reason: "unpaired_tool_call", tokens, threshold });
    return undefined;
  }
  if (directlyAfterCompaction) {
    dbg("skip", { reason: "after_compacting_boundary", tokens, threshold });
    return undefined;
  }
  if (hook === "agent_before_settle") {
    // The run already compacted: a draft or pi's own compaction (a new entry since the run
    // started), or a `ctx.compact()` this fork called (may not be persisted yet).
    const runCompacted =
      state.compactCalledInRun ||
      (state.runStartCompactionId !== undefined && latestId !== state.runStartCompactionId);
    if (runCompacted) {
      dbg("skip", { reason: "run_already_compacted", tokens, threshold });
      return undefined;
    }
    // Don't compact if pi will auto-retry — the agent hasn't truly finished.
    const lastAssistant = [...(contextMessages ?? [])]
      .reverse()
      .find((m): m is { role: "assistant"; stopReason?: string; errorMessage?: string } => (m as { role?: string })?.role === "assistant");
    if (lastAssistant?.stopReason === "error" && lastAssistant.errorMessage && AUTO_RETRY_ERROR_RE.test(lastAssistant.errorMessage)) {
      dbg("skip", { reason: "auto_retry_pending" });
      return undefined;
    }
  }

  // pi's own preparation, vendored (design B5): undefined when the branch ends with a compaction
  // or nothing can be summarized (upstream's `isCompactionEligible` gate).
  let preparation: ReturnType<typeof prepareCompaction>;
  try {
    const settings = getCompactionSettings(pi.getSettings(), ctx.model);
    preparation = prepareCompaction(entries as never, settings);
  } catch (error) {
    dbg("skip", { reason: "invalid_settings", message: getErrorMessage(error) });
    warnOnce(state, "invalid_settings", getErrorMessage(error));
    return undefined;
  }
  if (!preparation) {
    dbg("skip", { reason: "not_eligible", tokens, threshold });
    return undefined;
  }

  const hasUI = ctx.hasUI;
  const ui = ctx.ui;
  dbg("threshold_reached", { tokens, threshold, mode, nonPersisted });
  runtime.tryEmitInfo(
    hasUI,
    ui,
    `Observational memory: compaction threshold reached${hook === "turn_end" ? " mid-run" : ""} (~${tokens.toLocaleString()} tokens); compacting${pausePersisted ? " and pausing" : ""}`,
  );

  // Persisted "pause": upstream's public `ctx.compact()` (aborts the run; pi announces it).
  if (hook === "turn_end" && pausePersisted) {
    runtime.compactInFlight = true;
    state.compactCalledInRun = true;
    ctx.compact({
      onComplete: () => {
        runtime.compactInFlight = false;
        resetMidRunRetry(runtime);
        dbg("pause_complete");
        runtime.tryEmitInfo(hasUI, ui, "Observational memory: mid-run compaction complete; agent paused");
      },
      onError: (error: { message: string }) => {
        runtime.compactInFlight = false;
        const delay = recordMidRunFailure(runtime);
        const message = error?.message ?? String(error);
        dbg("pause_error", {
          message,
          failures: runtime.midRunCompactionRetry.failures,
          retryAfter: runtime.midRunCompactionRetry.retryAfter,
        });
        if (message !== "Compaction cancelled") {
          notifySafely(hasUI, ui, `Observational memory: mid-run compaction failed: ${message}${retryInSeconds(delay)}`, "error");
        }
      },
    });
    return undefined;
  }

  // Boundary draft: same attribution state a `session_before_compact` attempt establishes.
  runtime.compactWasPiVcc = false;
  runtime.lastCompactCancelled = false;
  let built: ReturnType<typeof buildCompactionResult>;
  try {
    built = buildCompactionResult({
      preparation,
      branch: entries as never,
      reason: "threshold",
      signal: ctx.signal,
      config: runtime.config,
      ctx: {
        model: ctx.model,
        ui: ctx.ui,
        cwd: ctx.cwd,
        getSystemPrompt: typeof ctx.getSystemPrompt === "function" ? () => ctx.getSystemPrompt() : undefined,
        sessionManager: ctx.sessionManager,
        isMemoryEnabled: runtime.isMemoryEnabled(ctx),
      },
      runtime,
      source: "boundary",
    });
  } catch (error) {
    if (isStaleExtensionContextError(error)) throw error;
    const delay = recordMidRunFailure(runtime);
    const message = getErrorMessage(error);
    debugLog(
      "compaction.boundary.failed",
      { class: errorClass(error), message, hook, failures: runtime.midRunCompactionRetry.failures, retryAfter: runtime.midRunCompactionRetry.retryAfter },
      runtime.config.debugLog === true,
    );
    warnOnce(state, "builder_failed", `${errorClass(error)}: ${message}`);
    notifySafely(hasUI, ui, `Observational memory: boundary compaction failed: ${message}${retryInSeconds(delay)}`, "error");
    return undefined;
  }
  if (!built || !("compaction" in built)) {
    // `{ cancel: true }` (the builder already told the user why) or a yield: no draft. The same
    // inputs give the same answer, so back off quietly instead of rebuilding at every boundary.
    recordMidRunFailure(runtime);
    dbg("no_draft", { result: built ? "cancel" : "yield", failures: runtime.midRunCompactionRetry.failures });
    return undefined;
  }

  const { compaction } = built;
  resetMidRunRetry(runtime);
  dbg("draft", { firstKeptEntryId: compaction.firstKeptEntryId, summaryLength: compaction.summary.length });
  return {
    entries: [
      ...((event.entries as unknown[] | undefined) ?? []),
      {
        type: "compaction",
        summary: compaction.summary,
        // Upstream's "compact everything" (`""`) is the draft's self-retaining `null`.
        firstKeptEntryId: compaction.firstKeptEntryId === "" ? null : compaction.firstKeptEntryId,
        details: { ...compaction.details, [BOUNDARY_MARKER]: true },
      },
    ],
  };
}

function handleAgentEnd(ctx: any, runtime: Runtime): void {
  runtime.ensureConfig(ctx.cwd, (msg) => ctx.ui?.notify?.(msg, "warning"));
  // Reset the info gate — allow one notification during agent_end.
  runtime.resetInfoGate();
  // Re-surface this run's repeated resolve-time notices once, deduped. The
  // first hit already scrolled away mid-run; the summary restores it at the
  // boundary where the user is looking. No-op without a UI (RPC mode).
  runtime.flushNoticeSummary(ctx?.hasUI ?? false, ctx?.ui);

  // Pass the config flag explicitly — this handler runs outside ALS context.
  debugLog(
    "compaction_trigger.agent_end",
    {
      passive: runtime.config.passive,
      memory: runtime.isMemoryEnabled(ctx),
      manualMode: runtime.config.compaction === "manual" || runtime.config.noAutoCompact === true,
      overrideDefaultCompaction: runtime.config.overrideDefaultCompaction,
      compactInFlight: runtime.compactInFlight,
      compactAfterTokens: runtime.config.compactAfterTokens,
      threshold: autoCompactThreshold(runtime.config, ctx.model),
    },
    runtime.config.debugLog === true,
  );
}
