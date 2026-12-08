// Forked from pi-blackhole v0.5.20 src/om/runtime.ts (MIT, © 2026 k0valik).
/**
 * Observational memory runtime — model resolution, consolidation lifecycle,
 * cooldown integration, error tracking.
 *
 * Upstream: https://github.com/elpapi42/pi-observational-memory (src/runtime.ts)
 * Modified by pi-vcc-om:
 * - resolveModel iterates fallback chain (stage → fallbacks → base → session).
 * - Skips cooled-down models (cooldown.ts).
 * - recordRetryableError persists cooldown on API errors.
 * - markConsolidationError sets 30s retry gate for failed runs.
 */

import type { AuthResult } from "@earendil-works/pi-ai";
import type { ModelRegistry, SessionShutdownEvent } from "@earendil-works/pi-coding-agent";
import {
  detectSubagentSession,
  isSubagentMemoryDisabled,
  probeFromContext,
  registerRootSession,
  type SubagentContextLike,
  type SubagentDecision,
  type SubagentStartReason,
  unregisterRootSession,
} from "../core/subagent-detector.js";
import type { CompactionStats } from "../hooks/before-compact.js";
import { type Config, type ConfiguredModel, DEFAULTS, loadConfig } from "./config.js";
import {
  cooldownDurationMs,
  expireCooldowns,
  getCooldownEntry,
  isCooldownActive,
  modelKey,
  recordCooldown,
  sanitizeCooldownReason,
} from "./cooldown.js";
import { debugLog } from "./debug-log.js";
import type { PendingOMState } from "./pending.js";
import { readPendingCursors, writePendingCursors } from "./pending.js";
import { classifyCooldownCause, isDeterministicError } from "./retryable-error.js";

/** A model entry with a resolvable identity (provider+id). Thinking-only
 *  modifiers (`{ thinking }`) lack this and are skipped as candidates. */
function hasModelIdentity(
  model: ConfiguredModel | undefined,
): model is ConfiguredModel & { provider: string; id: string } {
  return (
    !!model &&
    typeof model.provider === "string" &&
    model.provider.length > 0 &&
    typeof model.id === "string" &&
    model.id.length > 0
  );
}

interface ResolvedModelBase {
  ok: true;
  model: any;
  apiKey: string;
  headers?: Record<string, string>;
  env?: Record<string, string>;
  cooldownApplied?: boolean;
}

export type ResolveResult =
  | (ResolvedModelBase & {
      source: "candidate";
      candidateConfig: ConfiguredModel;
    })
  | (ResolvedModelBase & { source: "session" })
  | { ok: false; reason: string };

type NotifyLevel = "warning" | "info" | "error";
type Notify = (message: string, type?: NotifyLevel) => void;
export type ConsolidationPhase = "observer" | "reflector" | "dropper";

/** Captures the extension/session generation that owns a unit of deferred work. */
export interface RuntimeGeneration {
  readonly generation: number;
  readonly sessionIdentity: string | undefined;
  readonly signal: AbortSignal;
}

export type CursorState = "initial" | "recorded" | "empty" | "error" | "skipped" | "not_due";

export interface PipelineCursor {
  entryId: string;
  state: CursorState;
  /** Signature (sorted observation-id list) of the pool an empty pressure run
   *  evaluated — dropper only, and only on `"empty"` cursors. It suppresses
   *  repeat pressure runs until the pool changes; see `consolidation.ts`. */
  activePoolSignature?: string;
}

export interface PipelineCursors {
  observer?: PipelineCursor;
  reflector?: PipelineCursor;
  dropper?: PipelineCursor;
}

export interface ResolveCtx {
  model: unknown;
  modelRegistry: any;
  hasUI: boolean;
  ui?: { notify: Notify };
  /** Primary stage model (from config). */
  stageModel?: ConfiguredModel;
  /** Fallback models for this stage (from config). */
  stageFallbacks?: ConfiguredModel[];
}

type AuthWithBaseUrl = {
  baseUrl?: string;
};

/**
 * Preserve the endpoint selected by Pi's credential resolver.
 *
 * Pi's `getApiKeyAndHeaders()` returns `ResolvedRequestAuth`, which carries
 * `apiKey`, `headers`, and `env` but NOT `baseUrl` in supported pi versions
 * (>=0.81.1).  The only working source for the credential-resolved endpoint
 * is `getProviderAuth()` (via Pi's `getAuth`), whose `AuthResult.auth.baseUrl`
 * is populated for OAuth providers like GitHub Copilot.
 *
 * The `directBaseUrl` check below is future-proofing: no supported pi
 * version currently populates it, but if a future version does, we pick
 * it up without an extra `getProviderAuth` round-trip.
 */
async function resolveAuthBaseUrl(
  modelRegistry: ModelRegistry,
  model: { provider: string; baseUrl?: string },
  auth: AuthWithBaseUrl,
): Promise<string | undefined> {
  // Future-proofing: if pi ever adds baseUrl to getApiKeyAndHeaders(),
  // use it directly. No supported version currently does.
  const directBaseUrl = typeof auth.baseUrl === "string" ? auth.baseUrl.trim() : "";
  if (directBaseUrl) return directBaseUrl;

  if (typeof modelRegistry.getProviderAuth !== "function") return undefined;

  try {
    const resolved: AuthResult | undefined = await modelRegistry.getProviderAuth(model.provider);
    const baseUrl = resolved?.auth?.baseUrl;
    return typeof baseUrl === "string" && baseUrl.trim() ? baseUrl.trim() : undefined;
  } catch {
    // Older registries may not expose provider auth resolution.
    return undefined;
  }
}

async function withResolvedAuthEndpoint(
  modelRegistry: any,
  model: any,
  auth: AuthWithBaseUrl,
): Promise<any> {
  const baseUrl = await resolveAuthBaseUrl(modelRegistry, model, auth);
  return baseUrl && baseUrl !== model.baseUrl ? { ...model, baseUrl } : model;
}

export interface LaunchCtx {
  hasUI: boolean;
  ui?: { notify: Notify };
}

/** Default cooldown interval between failed consolidation runs (ms). */
const CONSOLIDATION_RETRY_COOLDOWN_MS = 30_000;
const AVAILABILITY_RECHECK_TIMEOUT_MS = 5_000;
const AVAILABILITY_RECHECK_REARM_MS = 60_000;

function hasUsableAuth(auth: { apiKey?: unknown; headers?: unknown }): boolean {
  if (typeof auth.apiKey === "string" && auth.apiKey.length > 0) return true;
  if (!auth.headers || typeof auth.headers !== "object") return false;
  return Object.values(auth.headers as Record<string, unknown>).some(
    (value) => typeof value === "string" && value.length > 0,
  );
}

export class Runtime {
  config: Config = { ...DEFAULTS };
  configLoaded = false;
  consolidationInFlight = false;
  consolidationPromise: Promise<void> | null = null;
  consolidationPhase: ConsolidationPhase | undefined;
  /**
   * Models that failed in the current consolidation stage (in-memory only).
   * Used when cooldownHours is 0 — avoids disk writes while still letting
   * the retry loop advance past the failed model within this stage.
   * Cleared between stages at the pipeline level.
   */
  failedInCycle: Set<string> = new Set();
  /**
   * Subset of `failedInCycle` skipped for hitting the agent turn cap rather
   * than erroring: an input-size limit, not a broken model. Kept separately
   * so the skip toast can say so instead of reusing the generic failed-model
   * text. Populated only via `skipFailedForCycle(..., "turn_cap")`; cleared
   * alongside `failedInCycle` between stages.
   */
  turnCapSkippedInCycle: Set<string> = new Set();
  /**
   * Models skipped in the current consolidation stage because the sized input
   * does not fit their context window (in-memory only). A too-small window is
   * not a broken model, so — unlike recordRetryableError — this never writes
   * a persisted cooldown: the model stays available for smaller inputs and
   * for the shrink-to-fit pass. Cleared between stages alongside failedInCycle.
   */
  sizeSkippedInCycle: Set<string> = new Set();
  compactInFlight = false;
  compactHookInFlight = false;
  /** AbortController for the pending auto-compaction wait loop, or null if none.
   * Set when handleAgentEnd schedules a wait; cleared on abort, success, or terminal bail.
   * agent_start handlers read this to abort the pending wait when a new turn starts. */
  autoCompactionController: AbortController | null = null;
  /** Exponential backoff state for failed/cancelled mid-run compaction attempts.
   * `retryAfter` gates re-triggering; failures reset when a compaction succeeds,
   * pressure drops below the threshold, or an auto-compaction completes.
   * Replaces the earlier permanent-suspension latch (PR #38) so transient
   * failures self-heal instead of wedging compaction until pressure drops. */
  midRunCompactionRetry: { failures: number; retryAfter: number } = {
    failures: 0,
    retryAfter: 0,
  };
  /** Count of scheduled auto-compactions skipped because the extension ctx went
   * stale before the deferred microtask could run — typically in-memory
   * subagent/flow sessions disposed right after `agent_end` (issue #92).
   * Process-wide: nested sessions share this runtime, so the parent's
   * /context memory status surfaces child-session skips. */
  staleCtxSkippedCompactions = 0;
  /** Session ids already warned about a stale-ctx skip (warn once per session,
   * bounded — see STALE_SKIP_WARN_MAX_SESSIONS). */
  staleCtxWarnedSessions: Set<string> = new Set();
  resolveFailureNotified = false;
  lastObserverError: string | undefined;
  lastReflectorError: string | undefined;
  lastDropperError: string | undefined;
  /** Provider -> epoch ms of the last stale availability re-check. */
  availabilityRecheckedAt = new Map<string, number>();
  /** Epoch ms of the last failed consolidation run (any stage). */
  lastConsolidationErrorAt: number | undefined;
  /** Stats from the most recent compaction run (session-scoped via handler closure). */
  compactionStats: CompactionStats | null = null;
  /** Whether the current compaction attempt was triggered by /context compact.
   *  Overwritten at every session_before_compact and consumed by either the
   *  session_compact or session_compact_failed handler, preventing stale
   *  attribution from leaking into a later pi-default attempt. */
  compactWasPiVcc = false;
  /** True when the current session_before_compact returned { cancel: true } from
   *  blackhole's own-cut guards. Set immediately before the cancel return and reset
   *  at the start of every session_before_compact; consumed by the
   *  session_compact_failed handler to attribute aborted compactions that pi
   *  mislabels as fromExtension: false (pi only flags content-bearing compactions). */
  lastCompactCancelled = false;
  /** Set after the first append-mode fallback warning; one signal per session. */
  appendFallbackNotified = false;
  /** Issue #207: notice key of the last yield-to-Pi cooldown warning. One toast
   *  per cooldown window instead of one per compaction attempt; a fresh window
   *  (new expiry) announces again. */
  yieldCooldownNoticeKey: string | undefined = undefined;
  /** In‑memory pipeline cursors — authoritative copy for gating decisions. */
  cursors: PipelineCursors = {};
  /** Session ID for which cursors have been loaded/validated.  Undefined until first load. */
  cursorsLoadedSessionId: string | undefined = undefined;
  /** Info-notification gate: only the first info-level notification per turn/phase is emitted. */
  hasEmittedInfoThisTurn = false;
  /**
   * Per-run notice dedupe/collection: keys whose first occurrence was already
   * emitted this run, and the collapsed summary flushed at agent_end.
   *
   * Resolve-time problems (removed model, missing auth, active cooldown) repeat
   * on every candidate walk of every cycle. Emitting each one floods the
   * terminal and scrolls the first hit out of view; suppressing all of them
   * hides the problem. The compromise: the first occurrence of each distinct
   * key emits immediately, repeats are only counted, and agent_end re-surfaces
   * a single deduped summary so the user still sees it after the run.
   */
  private noticesThisRun = new Set<string>();
  private noticeSummary = new Map<
    string,
    { message: string; level: "info" | "warning"; count: number }
  >();

  // ── Session generation lifecycle (PR #58: stale-runtime append protection) ──
  private generation = 0;
  private sessionIdentity: string | undefined;
  private disposed = false;
  // Shutdown may outlive the host's own deadline. Its live-context check must
  // also guard already-running stages, which captured a detached context.
  // The predicate includes the deadline signal, before disposal can run.
  private shutdownContextIsActive: (() => boolean) | undefined;
  private lifecycleController = new AbortController();
  private compactionTimer: ReturnType<typeof setTimeout> | undefined;
  /**
   * Subagent decisions keyed by session id. In-process children share this
   * Runtime with the parent, so a single boolean would flip the parent's
   * gating too. Detection is cached because the entry/path probe is not free.
   */
  private subagentDecisions = new Map<string, SubagentDecision>();
  private subagentSkipLogged = new Set<string>();
  /** Fallback for call sites without a ctx (shutdown, status bar). */
  private lastSubagentDecision: SubagentDecision = {
    isSubagent: false,
    reason: "session:main",
  };

  // ── Coalesced consolidation recheck (openspec fix-consolidation-lost-wakeup) ──
  // One runtime-owned slot remembering that a due lifecycle trigger arrived
  // while a pipeline was busy, so the trigger is not lost when that pipeline
  // finishes. The slot is scoped to the session generation the request was
  // made for; a fresh launch, session change, disposal or shutdown
  // invalidates it. It grants exactly one re-entry through the launch policy —
  // not an automatic retry loop.
  private pendingConsolidationRecheck: {
    generation: RuntimeGeneration;
    run: () => void;
  } | null = null;
  // Set synchronously at session_shutdown entry, before the dedicated
  // bounded shutdown observation runs, so a coalesced recheck can never race
  // it (the shutdown observer does not set the busy flag). Cleared by the
  // next startSession.
  private consolidationShutdownSuppressed = false;

  guardShutdownContext(isActive: () => boolean): void {
    this.shutdownContextIsActive = isActive;
  }

  private isShutdownContextActive(): boolean {
    if (!this.shutdownContextIsActive) return true;
    try {
      return this.shutdownContextIsActive();
    } catch {
      return false;
    }
  }

  /**
   * Called on session_start. Increments the generation counter and aborts the
   * lifecycle signal when the session identity changes.  Cancels any pending
   * deferred compaction timer.  The old extension's deferred work is thereby
   * invalidated.
   *
   * Revives after a shutdown dispose: new/resume/fork tear down the old
   * session and start a new one in the same process with the same Runtime
   * object, so a permanent dispose would wedge every later session. The
   * shutdown guard is scoped to the session that installed it and is cleared
   * here (dispose intentionally keeps it so queued cursor flushes from the
   * torn-down session stay blocked).
   */
  startSession(sessionIdentity: string | undefined): void {
    // A new session owns the runtime again: a coalesced recheck from the
    // previous session is void, and regular scheduling is revived.
    this.pendingConsolidationRecheck = null;
    this.consolidationShutdownSuppressed = false;
    if (this.disposed) {
      this.disposed = false;
      this.lifecycleController = new AbortController();
    }
    this.shutdownContextIsActive = undefined;
    // A new session gets a fresh notice collection so the previous session's
    // dedupe cannot suppress the new session's first announcements. Same-id
    // repeats keep the collection (per-run reset stays on agent_start).
    if (this.sessionIdentity !== sessionIdentity) this.resetNoticeGate();
    if (this.sessionIdentity !== undefined && this.sessionIdentity !== sessionIdentity) {
      this.lifecycleController.abort();
      this.lifecycleController = new AbortController();
      this.generation += 1;
      this.clearCompactionTimer();
      this.compactInFlight = false;
    }
    this.sessionIdentity = sessionIdentity;
  }

  private sessionIdOf(ctx: SubagentContextLike | undefined): string | undefined {
    try {
      return ctx?.sessionManager?.getSessionId?.();
    } catch {
      return undefined;
    }
  }

  private cacheSubagentDecision(sessionId: string | undefined, decision: SubagentDecision): void {
    this.lastSubagentDecision = decision;
    if (sessionId) this.subagentDecisions.set(sessionId, decision);
  }

  /**
   * Decide once per session at session_start. Every main session registers its
   * id in the ancestry env var so any child spawned afterwards — in-process or
   * detached — can be recognised without runner-specific knowledge.
   */
  noteSessionStart(
    ctx: SubagentContextLike | undefined,
    start?: { reason?: SubagentStartReason; previousSessionFile?: string },
  ): SubagentDecision {
    const probe = probeFromContext(ctx, start);
    const decision = detectSubagentSession(probe);
    this.cacheSubagentDecision(probe.sessionId, decision);
    if (!decision.isSubagent) registerRootSession(probe.sessionId);
    debugLog(
      "subagent.detect",
      { sessionId: probe.sessionId, isSubagent: decision.isSubagent, reason: decision.reason },
      this.config.debugLog === true,
    );
    return decision;
  }

  /**
   * Drop the ending session's ancestry id so a later main session in the same
   * host cannot be misread as a child. Reload keeps the id: the same session
   * continues and its `session_start` reason is "reload".
   */
  noteSessionShutdown(
    ctx: SubagentContextLike | undefined,
    reason: SessionShutdownEvent["reason"],
  ): void {
    if (reason === "reload") return;
    const sessionId = this.sessionIdOf(ctx);
    if (!sessionId) return;
    this.subagentDecisions.delete(sessionId);
    this.subagentSkipLogged.delete(sessionId);
    unregisterRootSession(sessionId);
  }

  /** Cached per-session decision, probing on first use if session_start missed it. */
  getSubagentDecision(ctx?: SubagentContextLike): SubagentDecision {
    const sessionId = this.sessionIdOf(ctx);
    if (sessionId) {
      const cached = this.subagentDecisions.get(sessionId);
      if (cached) {
        this.lastSubagentDecision = cached;
        return cached;
      }
    }
    if (!ctx) return this.lastSubagentDecision;
    const decision = detectSubagentSession(probeFromContext(ctx));
    this.cacheSubagentDecision(sessionId, decision);
    // Self-heal a host that did not deliver session_start before the first
    // worker trigger: a main session still needs its ancestry marker.
    if (!decision.isSubagent) registerRootSession(sessionId);
    return decision;
  }

  /**
   * Effective observational-memory switch for THIS event's session. Never
   * mutates `config`: in-process subagents share one Runtime, so a write would
   * disable OM for the parent as well.
   */
  isMemoryEnabled(ctx?: SubagentContextLike, config: Runtime["config"] = this.config): boolean {
    if (config.memory === false) return false;
    if ((config.subagentMemory ?? "off") !== "off") return true;
    return !isSubagentMemoryDisabled(config.subagentMemory, this.getSubagentDecision(ctx));
  }

  /** Debug-log the first skipped OM launch per session. */
  noteSubagentMemorySkip(ctx?: SubagentContextLike): void {
    const decision = this.getSubagentDecision(ctx);
    const sessionId = this.sessionIdOf(ctx) ?? "<unknown>";
    if (this.subagentSkipLogged.has(sessionId)) return;
    this.subagentSkipLogged.add(sessionId);
    debugLog(
      "subagent.memory_skipped",
      { sessionId, reason: decision.reason },
      this.config.debugLog === true,
    );
  }

  /**
   * Captures the current generation for use in deferred work.
   * The returned RuntimeGeneration carries a generation number,
   * session identity, and an AbortSignal that fires on session change.
   */
  captureGeneration(sessionIdentity: string | undefined): RuntimeGeneration {
    return {
      generation: this.generation,
      sessionIdentity,
      signal: this.lifecycleController.signal,
    };
  }

  /**
   * Checks whether a captured generation is still active.
   * Returns false when the runtime is disposed, the signal is aborted,
   * the generation counter has advanced, or the session identity changed.
   *
   * When `startSession` was never called (`this.sessionIdentity` is undefined),
   * the identity check is skipped — this allows tests and direct pipeline
   * calls to work without explicitly calling `startSession` first.
   */
  isGenerationActive(captured: RuntimeGeneration): boolean {
    return (
      !this.disposed &&
      this.isShutdownContextActive() &&
      !captured.signal.aborted &&
      captured.generation === this.generation &&
      (this.sessionIdentity === undefined || captured.sessionIdentity === this.sessionIdentity)
    );
  }

  /**
   * Stores the compaction timer handle so dispose() can cancel it.
   */
  setCompactionTimer(timer: ReturnType<typeof setTimeout>): void {
    if (this.disposed) {
      clearTimeout(timer);
      return;
    }
    this.compactionTimer = timer;
  }

  /**
   * Clears the stored compaction timer.  If `timer` is provided and differs
   * from the stored timer, this is a no-op (defensive: prevents clearing a
   * timer that was already replaced by a newer one).
   */
  clearCompactionTimer(timer?: ReturnType<typeof setTimeout>): void {
    if (timer !== undefined && this.compactionTimer !== timer) return;
    if (this.compactionTimer !== undefined) clearTimeout(this.compactionTimer);
    this.compactionTimer = undefined;
  }

  /**
   * Called on session_shutdown.  Aborts the lifecycle signal, increments
   * the generation counter, and clears the compaction timer.  All deferred
   * work is thereby invalidated.
   *
   * The shutdown guard is intentionally kept (cleared by the next
   * startSession): queued cursor flushes from the torn-down session must
   * still see it after disposal. A later startSession revives the runtime
   * for new/resume/fork in the same process.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.generation += 1;
    this.lifecycleController.abort();
    this.pendingConsolidationRecheck = null;
    this.clearCompactionTimer();
    this.compactInFlight = false;
  }

  /**
   * Emit an info-level notification if none has been emitted this turn/phase yet.
   * Returns true if emitted, false if suppressed (already emitted earlier).
   */
  tryEmitInfo(hasUI: boolean, ui: { notify: Notify } | undefined, message: string): boolean {
    if (!hasUI || !ui || typeof ui.notify !== "function") return false;
    if (this.hasEmittedInfoThisTurn) return false;
    this.hasEmittedInfoThisTurn = true;
    try {
      ui.notify(message, "info");
    } catch {
      // Stale extension context — harmless.
    }
    return true;
  }

  /** Reset the info gate — call at agent_start and agent_end to allow one
   *  notification per phase. */
  resetInfoGate(): void {
    this.hasEmittedInfoThisTurn = false;
  }

  /**
   * Emit a notice keyed by `key`, deduped for the current agent run.
   *
   * The first occurrence emits immediately at `level` (so the user notices it
   * as it happens); every occurrence (including the first) is counted so
   * `flushNoticeSummary` can re-surface the run's issues once at agent_end.
   * Returns true when this call emitted immediately.
   *
   * Never touches the UI in headless/RPC mode (`hasUI === false`): emitting
   * there crashes the host, so there is nothing to collect either.
   */
  emitNotice(
    hasUI: boolean,
    ui: { notify: Notify } | undefined,
    key: string,
    message: string,
    level: "info" | "warning" = "info",
  ): boolean {
    if (!hasUI || !ui || typeof ui.notify !== "function") return false;
    const previous = this.noticeSummary.get(key);
    this.noticeSummary.set(key, {
      message,
      level: previous?.level === "warning" || level === "warning" ? "warning" : "info",
      count: (previous?.count ?? 0) + 1,
    });
    if (this.noticesThisRun.has(key)) return false;
    this.noticesThisRun.add(key);
    // Resolve-time notices never touch the per-phase progress gate: they have
    // their own per-run dedupe plus the end-of-run summary, while the gate's
    // single slot belongs to progress toasts. Spending it here would silence
    // the progress that follows (e.g. the observer turn-cap checkpoint) after
    // a cooldown/skip notice fired first — and emitting is unconditional on
    // first occurrence, so checking the gate would instead silence the resolve
    // notice after unrelated progress. Repeats return above either way.
    try {
      ui.notify(message, level);
    } catch {
      // Stale extension context — harmless.
    }
    return true;
  }

  /** Clear the per-run notice collection. Call at agent_start so a new run
   *  re-announces and re-summarizes from scratch. */
  resetNoticeGate(): void {
    this.noticesThisRun.clear();
    this.noticeSummary.clear();
  }

  /** Maximum distinct keys named in the end-of-run summary before the rest
   *  are collapsed into a count — the summary must never be one line per
   *  occurrence. */
  static readonly NOTICE_SUMMARY_MAX_ENTRIES = 5;

  /**
   * Maximum toast characters per summary entry. The full text stays in the
   * debug log (`notice.summary`); the toast carries only the head of each
   * label so one long notice cannot blow up the end-of-run line.
   */
  static readonly NOTICE_LABEL_MAX_CHARS = 120;

  /**
   * Emit one deduped summary of everything `emitNotice` collected this run,
   * then clear the summary. The per-run dedupe set is deliberately kept: a
   * consolidation pipeline can straddle `agent_end` (it is launched
   * fire-and-forget), and clearing the set here would re-announce keys already
   * reported. `agent_start`'s `resetNoticeGate` re-opens both.
   * No-op when nothing was collected or when there is no UI (headless/RPC must
   * never emit).
   */
  flushNoticeSummary(hasUI: boolean, ui: { notify: Notify } | undefined): void {
    const collected = [...this.noticeSummary.values()];
    this.noticeSummary.clear();
    if (collected.length === 0) return;
    if (!hasUI || !ui || typeof ui.notify !== "function") return;

    collected.sort((a, b) => b.count - a.count);
    // The full text goes to the debug log — log-only readers get everything,
    // uncapped. Forced on/off from config: this flush runs outside ALS context
    // (agent_end), same as the compaction trigger's own debugLog calls.
    debugLog(
      "notice.summary",
      {
        notices: collected.map((entry) => ({
          message: entry.message,
          level: entry.level,
          count: entry.count,
        })),
      },
      this.config.debugLog === true,
    );
    const shown = collected.slice(0, Runtime.NOTICE_SUMMARY_MAX_ENTRIES);
    const labels = shown.map(({ message, count }) => {
      const text = message.replace(/^Observational memory:\s*/, "");
      const short =
        text.length > Runtime.NOTICE_LABEL_MAX_CHARS
          ? `${text.slice(0, Runtime.NOTICE_LABEL_MAX_CHARS - 3)}...`
          : text;
      return count > 1 ? `${short} (×${count})` : short;
    });
    const hidden = collected.length - shown.length;
    if (hidden > 0) labels.push(`+${hidden} more`);
    const total = collected.reduce((sum, entry) => sum + entry.count, 0);
    const prefix =
      collected.length === 1
        ? ""
        : total > collected.length
          ? `${collected.length} repeated notices this run — `
          : `${collected.length} notices this run — `;
    const anyWarning = collected.some((entry) => entry.level === "warning");
    try {
      ui.notify(
        `Observational memory: ${prefix}${labels.join("; ")}`,
        anyWarning ? "warning" : "info",
      );
    } catch {
      // Stale extension context — harmless.
    }
  }

  /**
   * Emit a routine observer/reflector/dropper progress toast, unless the user
   * turned worker notifications off (`showWorkerNotifications: false`).
   *
   * Only routine progress goes through here — model fallback/unavailability,
   * no-output warnings, worker failures and compaction notices keep using
   * `tryEmitInfo` / `ui.notify` directly so they stay visible when the knob is
   * off.
   */
  tryEmitWorkerInfo(hasUI: boolean, ui: { notify: Notify } | undefined, message: string): boolean {
    if (this.config.showWorkerNotifications === false) return false;
    return this.tryEmitInfo(hasUI, ui, message);
  }

  ensureConfig(cwd: string, warn?: (message: string) => void): void {
    if (this.configLoaded) return;
    this.config = loadConfig(cwd, warn);
    this.configLoaded = true;
    expireCooldowns();
  }

  /**
   * Force reload config from disk, discarding cached values.
   * Call this after external config changes (e.g., overlay save, manual edit).
   */
  reloadConfig(cwd: string, warn?: (message: string) => void): void {
    this.configLoaded = false;
    this.ensureConfig(cwd, warn);
  }

  /**
   * Build the ordered model candidate list for a stage:
   * 1. Primary stage model (observerModel, reflectorModel, dropperModel)
   * 2. Stage fallbacks (observerFallbackModels, etc.)
   * 3. Base config.model
   *
   * Thinking-only modifiers (`{ thinking }` without provider/id) are skipped:
   * they carry no identity to resolve, but still supply the stage thinking
   * level via stageThinkingLevel on the session-fallback path.
   * Session model (ctx.model) is only used as the last resort inside resolveModel.
   */
  private buildCandidateList(
    stageModel?: ConfiguredModel,
    stageFallbacks?: ConfiguredModel[],
  ): (ConfiguredModel & { provider: string; id: string })[] {
    const candidates: (ConfiguredModel & { provider: string; id: string })[] = [];
    if (hasModelIdentity(stageModel)) candidates.push(stageModel);
    if (stageFallbacks) {
      for (const fallback of stageFallbacks) {
        if (hasModelIdentity(fallback)) candidates.push(fallback);
      }
    }
    if (hasModelIdentity(this.config.model)) candidates.push(this.config.model);
    return candidates;
  }

  /**
   * Resolve a model for a consolidation stage.
   *
   * Tries the candidate list in order:
   * 1. Primary stage model → 2. Stage fallbacks → 3. Base config.model → 4. Session model.
   *
   * Session model fallback can be disabled via config.sessionFallback: false.
   * When disabled, returns { ok: false } instead of using the session model,
   * allowing the stage to be skipped entirely when all configured OM models fail.
   *
   * Skips models that are currently in a cooldown window.
   * On retryable error (after the agent runs), the model that failed is cooled down
   * and the next candidate is tried.  The caller must call `recordRetryableError`
   * after the API attempt to mark the failed model.
   *
   * Returns `ok: true` with the resolved model, or `ok: false` with a reason
   * if all candidates (including session model, if enabled) are exhausted or unavailable.
   */
  async resolveModel(ctx: ResolveCtx, signal?: AbortSignal): Promise<ResolveResult> {
    signal?.throwIfAborted();
    const candidates = this.buildCandidateList(ctx.stageModel, ctx.stageFallbacks);
    const stageName = this.consolidationPhase ?? "unknown";

    // Try configured candidates
    for (const candidate of candidates) {
      signal?.throwIfAborted();
      const key = modelKey(candidate);

      // In-memory skip: model failed earlier in this stage with cooldownHours 0,
      // or hit the agent turn cap (an input-size limit, not a broken model).
      // The turn-cap skip gets its own key and text so the toast names the
      // cause instead of reusing the generic failed-model wording.
      if (this.failedInCycle.has(key)) {
        if (this.turnCapSkippedInCycle.has(key)) {
          this.emitNotice(
            ctx.hasUI,
            ctx.ui,
            `turncap:${stageName}:${key}`,
            `Observational memory: ${stageName} skipping ${key} (turn cap — input too large for the turn budget, no cooldown)`,
          );
        } else {
          this.emitNotice(
            ctx.hasUI,
            ctx.ui,
            `failed:${stageName}:${key}`,
            `Observational memory: ${stageName} skipping ${key} (failed this cycle)`,
          );
        }
        debugLog("model.failed_this_cycle", { stage: stageName, model: key });
        continue;
      }

      // In-memory skip: the sized input does not fit this model's window. No
      // persisted cooldown — the model is tried again for smaller inputs.
      if (this.sizeSkippedInCycle.has(key)) {
        this.emitNotice(
          ctx.hasUI,
          ctx.ui,
          `sizeskip:${stageName}:${key}`,
          `Observational memory: ${stageName} skipping ${key} (context window too small for this input)`,
        );
        debugLog("model.size_skipped_this_cycle", { stage: stageName, model: key });
        continue;
      }

      if (isCooldownActive(candidate)) {
        // Issue #80: the cooldown reason can be an error body — keep it in
        // the log file only, never interpolate it into the toast. The key is
        // per-cooldown-window, so a fresh cooldown after this one expires can
        // announce again while repeats of the same window stay collapsed.
        const cooldown = getCooldownEntry(candidate);
        this.emitNotice(
          ctx.hasUI,
          ctx.ui,
          `cooldown:${stageName}:${key}:${cooldown?.until ?? ""}`,
          `Observational memory: ${stageName} skipping ${key} (cooldown — details in cooldown log)`,
        );
        // Issue #110 follow-up: a cycle skipped by cooldown is otherwise
        // invisible in the debug log (only the toast shows it). Emit the
        // persisted reason so log-only readers can compute denominators.
        debugLog("model.cooldown_skip", {
          stage: stageName,
          model: key,
          ...(cooldown
            ? { until: cooldown.until, reason: cooldown.reason, cooldownStage: cooldown.stage }
            : {}),
        });
        continue;
      }

      const configured = ctx.modelRegistry.find(candidate.provider, candidate.id);
      if (!configured) {
        this.emitNotice(
          ctx.hasUI,
          ctx.ui,
          `notfound:${stageName}:${candidate.provider}/${candidate.id}`,
          `Observational memory: ${stageName} model ${candidate.provider}/${candidate.id} not found`,
          "warning",
        );
        debugLog("model.resolve_skip", {
          stage: stageName,
          reason: "not_found",
          model: `${candidate.provider}/${candidate.id}`,
        });
        continue;
      }

      const auth = await ctx.modelRegistry.getApiKeyAndHeaders(configured);
      let hasAuth = ctx.modelRegistry.hasConfiguredAuth?.(configured) ?? true;
      const authProvider = candidate.provider;
      const isOAuth = ctx.modelRegistry.isUsingOAuth?.(configured) === true;
      const emptyApiKey = typeof auth.apiKey === "string" && auth.apiKey.length === 0;
      if (auth.ok && !hasUsableAuth(auth) && !isOAuth && !emptyApiKey && !hasAuth) {
        hasAuth = await this.recheckProviderCredential(ctx.modelRegistry, configured, authProvider);
      }
      if (!auth.ok || !hasAuth) {
        this.emitNotice(
          ctx.hasUI,
          ctx.ui,
          `noauth:${stageName}:${candidate.provider}`,
          `Observational memory: ${stageName} no auth for ${candidate.provider}`,
          "warning",
        );
        debugLog("model.resolve_skip", {
          stage: stageName,
          reason: "no_auth",
          provider: candidate.provider,
        });
        continue;
      }

      // NOTE: getProviderAuth is called again inside withResolvedAuthEndpoint
      // to recover the credential-resolved baseUrl (only GitHub Copilot's
      // OAuth emits one; other providers pay the call cost but are unaffected).
      const resolvedModel = await withResolvedAuthEndpoint(ctx.modelRegistry, configured, auth);

      return {
        ok: true,
        source: "candidate",
        candidateConfig: candidate,
        model: resolvedModel,
        apiKey: (auth.apiKey as string) ?? "",
        headers: auth.headers as Record<string, string> | undefined,
        env: (auth as any).env as Record<string, string> | undefined,
        cooldownApplied: false,
      };
    }

    // Fall back to session model (if enabled)
    if (this.config.sessionFallback !== false) {
      const sessionModel = ctx.model;
      if (!sessionModel) {
        return {
          ok: false,
          reason: `no model available for ${stageName} (all candidates exhausted, no session model)`,
        };
      }

      // Deterministic-error cooldown also applies to the session model: a
      // deterministically broken main model (e.g. missing provider-required
      // headers) must not burn all stage attempts every cycle. Candidate
      // models are skipped via isCooldownActive in the loop above; the session
      // model has no candidate config, so check its persisted entry directly
      // (recorded by recordDeterministicError). Transient errors never land
      // here — only deterministic 4xx-class failures record session cooldowns.
      const sessionIdentity = sessionModel as { provider?: unknown; id?: unknown };
      if (
        typeof sessionIdentity.provider === "string" &&
        typeof sessionIdentity.id === "string" &&
        isCooldownActive({
          provider: sessionIdentity.provider,
          id: sessionIdentity.id,
          cooldownHours: ctx.stageModel?.cooldownHours,
        })
      ) {
        return {
          ok: false,
          reason: `session model ${sessionIdentity.provider}/${sessionIdentity.id} in cooldown (deterministic error, will retry after window)`,
        };
      }

      // In-memory per-cycle failures also apply to the session fallback: when
      // the session model shares provider/id with a candidate that already
      // failed this cycle (cooldownHours: 0), it IS the same model. Returning
      // it would re-run an identical stalled model, and findCandidateConfig
      // would match the configured entry — defeating the stage-level break.
      if (
        typeof sessionIdentity.provider === "string" &&
        typeof sessionIdentity.id === "string" &&
        this.failedInCycle.has(
          modelKey({ provider: sessionIdentity.provider, id: sessionIdentity.id }),
        )
      ) {
        return {
          ok: false,
          reason: `no model available for ${stageName} (all candidates exhausted, session model ${sessionIdentity.provider}/${sessionIdentity.id} failed this cycle)`,
        };
      }

      // Same for a size-skipped session model: the sized input did not fit it
      // earlier in this stage run.
      if (
        typeof sessionIdentity.provider === "string" &&
        typeof sessionIdentity.id === "string" &&
        this.sizeSkippedInCycle.has(
          modelKey({ provider: sessionIdentity.provider, id: sessionIdentity.id }),
        )
      ) {
        return {
          ok: false,
          reason: `no model available for ${stageName} (all candidates exhausted, session model ${sessionIdentity.provider}/${sessionIdentity.id} too small for this input)`,
        };
      }

      const auth = await ctx.modelRegistry.getApiKeyAndHeaders(sessionModel);
      signal?.throwIfAborted();
      let hasAuth = ctx.modelRegistry.hasConfiguredAuth?.(sessionModel) ?? true;
      const sessionProvider = (sessionModel as { provider?: string }).provider ?? "unknown";
      const isOAuth = ctx.modelRegistry.isUsingOAuth?.(sessionModel) === true;
      const emptyApiKey = typeof auth.apiKey === "string" && auth.apiKey.length === 0;
      if (auth.ok && !hasUsableAuth(auth) && !isOAuth && !emptyApiKey && !hasAuth) {
        hasAuth = await this.recheckProviderCredential(
          ctx.modelRegistry,
          sessionModel,
          sessionProvider,
          signal,
        );
        signal?.throwIfAborted();
      }
      if (!auth.ok || !hasAuth) {
        return {
          ok: false,
          reason: `no auth for session model provider "${sessionProvider}"`,
        };
      }

      // NOTE: getProviderAuth is called again inside withResolvedAuthEndpoint
      // to recover the credential-resolved baseUrl (only GitHub Copilot's
      // OAuth emits one; other providers pay the call cost but are unaffected).
      const resolvedModel = await withResolvedAuthEndpoint(ctx.modelRegistry, sessionModel, auth);

      return {
        ok: true,
        source: "session",
        model: resolvedModel,
        apiKey: (auth.apiKey as string) ?? "",
        headers: auth.headers as Record<string, string> | undefined,
        env: (auth as any).env as Record<string, string> | undefined,
        cooldownApplied: false,
      };
    }

    // All configured candidates exhausted and session fallback disabled —
    // skip the stage entirely. emitNotice (not tryEmitInfo) because the
    // progress gate holds a single slot per turn: spending it here would
    // silence every later stage's skip. Per-stage key so observer, reflector
    // and dropper each report once, and the run summary re-surfaces them.
    this.emitNotice(
      ctx.hasUI,
      ctx.ui,
      `sessionFallback:${stageName}`,
      `Observational memory: ${stageName} skipped — all candidates failed (sessionFallback disabled, won't use main model)`,
    );
    this.resolveFailureNotified = true;

    return {
      ok: false,
      reason: `no model available for ${stageName} (all candidates exhausted, sessionFallback disabled)`,
    };
  }

  /**
   * Refresh one provider's availability snapshot when an otherwise ambient
   * request-time credential looks stale.  Bounded and rate-limited; only
   * lifecycle cancellation is propagated to the caller.
   */
  private async recheckProviderCredential(
    registry: any,
    model: any,
    provider: string,
    signal?: AbortSignal,
  ): Promise<boolean> {
    signal?.throwIfAborted();
    const now = Date.now();
    const last = this.availabilityRecheckedAt.get(provider);
    if (last !== undefined && now - last < AVAILABILITY_RECHECK_REARM_MS) return false;
    this.availabilityRecheckedAt.set(provider, now);

    const refresh = registry?.refresh;
    if (typeof refresh !== "function") return false;

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, AVAILABILITY_RECHECK_TIMEOUT_MS);
    const abortFromLifecycle = () => controller.abort(signal?.reason);
    signal?.addEventListener("abort", abortFromLifecycle, { once: true });
    let refreshError: string | undefined;
    try {
      await Promise.race([
        refresh.call(registry, {
          allowNetwork: false,
          providers: [provider],
          signal: controller.signal,
        }),
        new Promise<void>((resolve) =>
          controller.signal.addEventListener("abort", () => resolve(), {
            once: true,
          }),
        ),
      ]);
    } catch (error) {
      refreshError = error instanceof Error ? error.message : String(error);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abortFromLifecycle);
    }
    signal?.throwIfAborted();

    const recovered = registry.hasConfiguredAuth?.(model) === true && !timedOut;
    debugLog("resolve.availability_recheck", {
      provider,
      recovered,
      timedOut,
      ...(refreshError ? { refreshError } : {}),
    });
    return recovered;
  }

  /**
   * Mark a model as too small for the current sized input for the rest of this
   * stage run. In-memory only, never a persisted cooldown: the window, not the
   * model, is at fault, so it stays available for smaller inputs and for the
   * shrink-to-fit pass (which re-offers it via unskipOversizedForCycle).
   * Accepts a candidate config or a resolved model identity; undefined (e.g. an
   * unresolvable session model) is a no-op.
   */
  skipOversizedForCycle(model: ConfiguredModel | undefined): void {
    if (!model || typeof model.provider !== "string" || typeof model.id !== "string") return;
    this.sizeSkippedInCycle.add(modelKey({ provider: model.provider, id: model.id }));
  }

  /**
   * Re-offer a size-skipped model. The shrink-to-fit pass calls this for the
   * largest-window model before re-resolving: the shrunk input fits it now.
   */
  unskipOversizedForCycle(model: ConfiguredModel | undefined): void {
    if (!model || typeof model.provider !== "string" || typeof model.id !== "string") return;
    this.sizeSkippedInCycle.delete(modelKey({ provider: model.provider, id: model.id }));
  }

  /**
   * Skip a model for the rest of the current consolidation stage without
   * persisting a cooldown. Used for input-size limits (the agent turn cap)
   * rather than a broken model: re-offering the identical input now would only
   * burn the same budget, but a smaller input may fit next cycle, so the model
   * must not be benched for `cooldownHours`. Pass `"turn_cap"` for a turn-cap
   * skip so the notice names the cause; any other skip keeps the generic
   * failed-this-cycle text. Accepts a candidate config or a
   * resolved model identity; undefined (an unresolvable session model) is a
   * no-op — the session-model break-glass handles those.
   */
  skipFailedForCycle(model: ConfiguredModel | undefined, reason?: "turn_cap"): void {
    if (!model || typeof model.provider !== "string" || typeof model.id !== "string") return;
    const key = modelKey({ provider: model.provider, id: model.id });
    this.failedInCycle.add(key);
    if (reason === "turn_cap") this.turnCapSkippedInCycle.add(key);
  }

  /**
   * Record a failed model attempt for a candidate. The cause picks the policy:
   * local, request-local and content-refusal failures stay in the current
   * stage; transient network/overload/5xx failures use the short transient
   * window; everything else uses `cooldownHours` (unknown included).
   *
   * `cooldownHours: 0` and `cooldownMinutesTransient: 0` are in-cycle only.
   */
  recordRetryableError(
    modelConfig: ConfiguredModel | undefined,
    error: unknown,
    stage: ConsolidationPhase,
  ): void {
    if (!modelConfig) return;
    // Thinking-only modifiers carry no identity to cool down; the session
    // model's deterministic errors are handled via recordDeterministicError.
    if (!hasModelIdentity(modelConfig)) return;
    const cause = classifyCooldownCause(error);
    const durationMs = cooldownDurationMs(modelConfig, cause);
    if (durationMs === undefined) {
      // In-memory only: skip this model for the rest of this stage.
      // No disk writes, no persistent cooldown.
      this.failedInCycle.add(modelKey(modelConfig));
      return;
    }
    const rawReason = error instanceof Error ? error.message : String(error || "unknown error");
    // Issue #80: strip trailing JSON bodies AND HTML error pages (WAF blocks)
    // down to a short `HTTP <status>` line, capped at ~200 chars, so the
    // cooldown log never stores a full page and the skip toast stays short.
    // recordCooldown re-sanitizes as defense-in-depth.
    recordCooldown(modelConfig, sanitizeCooldownReason(rawReason), stage, cause);
  }

  /**
   * Record a deterministic client error (4xx-class: missing provider-required
   * headers, bad credentials, unknown model) for the RESOLVED model — including
   * the session model, which has no candidate config and is therefore invisible
   * to `recordRetryableError`. The owning stage config controls the fallback's
   * cooldown duration; `cooldownHours: 0` keeps the failure in-cycle only.
   * Without a configured cooldown, a deterministically broken session model
   * retries identically on every consolidation cycle (up to
   * MAX_STAGE_ATTEMPTS per stage) instead of cooling down and letting the
   * pipeline settle. Transient errors are excluded: a blip on the user's main
   * model must not disable OM for an hour (the 30s consolidation retry gate
   * throttles those).
   */
  recordDeterministicError(
    resolvedModel: unknown,
    error: unknown,
    stage: ConsolidationPhase,
    stageModel?: ConfiguredModel,
  ): void {
    const model = resolvedModel as { provider?: unknown; id?: unknown } | null | undefined;
    if (typeof model?.provider !== "string" || typeof model?.id !== "string") return;
    const cause = classifyCooldownCause(error);
    if (cause === "local_execution" || cause === "request_local" || cause === "content_refusal") {
      this.skipFailedForCycle({ provider: model.provider, id: model.id });
      return;
    }
    if (!isDeterministicError(error)) return;
    if (stageModel?.cooldownHours === 0) {
      this.skipFailedForCycle({ provider: model.provider, id: model.id });
      return;
    }
    const rawReason = error instanceof Error ? error.message : String(error || "unknown error");
    // The stage's cooldown setting also applies when the resolved model is the
    // session fallback; omit it only when unset to retain the 1h default.
    recordCooldown(
      {
        provider: model.provider,
        id: model.id,
        cooldownHours: stageModel?.cooldownHours,
      },
      sanitizeCooldownReason(rawReason),
      stage,
      "provider_configuration",
    );
  }

  /**
   * Record that a consolidation stage error occurred.
   * Sets the retry-gate timestamp so the next trigger is delayed.
   */
  markConsolidationError(): void {
    this.lastConsolidationErrorAt = Date.now();
  }

  /** Check if the consolidation retry gate is active (too soon after last error). */
  isConsolidationRetryGated(): boolean {
    if (!this.lastConsolidationErrorAt) return false;
    return Date.now() - this.lastConsolidationErrorAt < CONSOLIDATION_RETRY_COOLDOWN_MS;
  }

  /** Get the current cursor for a pipeline stage. */
  getCursor(stage: ConsolidationPhase): PipelineCursor | undefined {
    return this.cursors[stage];
  }

  /** Advance a stage's cursor to a new entry ID with the given state. */
  advanceCursor(
    stage: ConsolidationPhase,
    entryId: string,
    state: CursorState,
    activePoolSignature?: string,
  ): void {
    const cursor: PipelineCursor = { entryId, state };
    if (activePoolSignature) cursor.activePoolSignature = activePoolSignature;
    this.cursors[stage] = cursor;
  }

  /** Load cursors from the per‑session pending file into the in‑memory map. */
  loadCursorsFromPending(sessionId: string): void {
    try {
      const stored = readPendingCursors(sessionId);
      if (!stored) return;
      if (stored.observer?.entryId && stored.observer?.state) {
        this.cursors.observer = {
          entryId: stored.observer.entryId,
          state: stored.observer.state as CursorState,
        };
      }
      if (stored.reflector?.entryId && stored.reflector?.state) {
        this.cursors.reflector = {
          entryId: stored.reflector.entryId,
          state: stored.reflector.state as CursorState,
        };
      }
      if (stored.dropper?.entryId && stored.dropper?.state) {
        const activePoolSignature = stored.dropper.activePoolSignature;
        this.cursors.dropper = {
          entryId: stored.dropper.entryId,
          state: stored.dropper.state as CursorState,
          ...(typeof activePoolSignature === "string" && activePoolSignature
            ? { activePoolSignature }
            : {}),
        };
      }
    } catch {
      // Best‑effort: missing or corrupt files are harmless.
    }
  }

  /** Save in‑memory cursors to the per‑session pending file (synchronous, for tests). */
  saveCursorsToPending(sessionId: string): void {
    try {
      writePendingCursors(sessionId, this.cursors as PendingOMState["cursors"]);
    } catch {
      // Best‑effort: graceful degradation on read‑only filesystems.
    }
  }

  /** Schedule an async flush of cursors to the pending file.
   *  Uses a micro‑task to avoid blocking the pipeline. */
  scheduleCursorFlush(sessionId: string): void {
    const cursors = { ...this.cursors };
    queueMicrotask(() => {
      // Only the opted-in shutdown path adds this gate. A queued flush from
      // its in-flight pipeline must not outlive host invalidation or disposal.
      if (this.shutdownContextIsActive && (this.disposed || !this.isShutdownContextActive()))
        return;
      try {
        writePendingCursors(sessionId, cursors as PendingOMState["cursors"]);
      } catch {
        // Best‑effort: graceful degradation.
      }
    });
  }

  launchConsolidationTask(ctx: LaunchCtx, work: () => Promise<void>): Promise<void> {
    // A fresh launch re-evaluates the branch itself, so it supersedes any
    // inherited recheck request — and can never recursively consume one.
    this.pendingConsolidationRecheck = null;
    this.consolidationInFlight = true;
    this.consolidationPhase = undefined;
    const promise = this.launchTrackedTask(ctx, "consolidation", work, () => {
      this.consolidationInFlight = false;
      this.consolidationPhase = undefined;
      if (this.consolidationPromise === promise) this.consolidationPromise = null;
      // Busy flag, phase and tracked promise are clean: give a coalesced
      // recheck (a due trigger that arrived while this pipeline was busy)
      // exactly one re-entry through the launch policy.
      this.consumePendingConsolidationRecheck();
    });
    this.consolidationPromise = promise;
    return promise;
  }

  /** Remember a due trigger that arrived while consolidation was busy. The
   *  request is dropped unless its captured generation is still active; the
   *  finishing pipeline consumes it after its cleanup and re-runs `run` once.
   *  A request remembered during shutdown suppression is never stored. */
  requestConsolidationRecheck(generation: RuntimeGeneration, run: () => void): void {
    if (this.consolidationShutdownSuppressed) return;
    if (!this.isGenerationActive(generation)) return;
    this.pendingConsolidationRecheck = { generation, run };
  }

  /** Invalidate the remembered recheck (latest-trigger context decides). */
  cancelPendingConsolidationRecheck(): void {
    this.pendingConsolidationRecheck = null;
  }

  /** True between session_shutdown and the next session_start: no regular
   *  consolidation may launch or be remembered in that window. */
  isConsolidationShutdownSuppressed(): boolean {
    return this.consolidationShutdownSuppressed;
  }

  /** Begin shutdown suppression synchronously (session_shutdown entry): all
   *  regular coalesced rechecks are cancelled and none may be stored again
   *  until the next session start. */
  beginConsolidationShutdownSuppression(): void {
    this.consolidationShutdownSuppressed = true;
    this.pendingConsolidationRecheck = null;
  }

  private consumePendingConsolidationRecheck(): void {
    const request = this.pendingConsolidationRecheck;
    this.pendingConsolidationRecheck = null;
    if (!request) return;
    if (this.consolidationShutdownSuppressed) return;
    // Disposal is covered here: isGenerationActive() is false once disposed.
    if (!this.isGenerationActive(request.generation)) return;
    try {
      request.run();
    } catch (error) {
      // Keep callback failures visible even if a caller does not report them,
      // without rejecting the finishing pipeline's tracked promise.
      debugLog(
        "consolidation.recheck_callback_error",
        { errorMessage: String(error) },
        this.config.debugLog === true,
      );
    }
  }

  recordConsolidationStageError(ctx: LaunchCtx, phase: ConsolidationPhase, error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    if (phase === "observer") this.lastObserverError = message;
    if (phase === "reflector") this.lastReflectorError = message;
    if (phase === "dropper") this.lastDropperError = message;
    if (ctx.hasUI && ctx.ui) {
      try {
        ctx.ui.notify(`Observational memory: ${phase} failed: ${message}`, "warning");
      } catch {
        // Stale extension context — harmless.
      }
    }
    this.markConsolidationError();
    return message;
  }

  private launchTrackedTask(
    ctx: LaunchCtx,
    label: string,
    work: () => Promise<void>,
    onFinally: (error: string | undefined) => void,
  ): Promise<void> {
    const hasUI = ctx.hasUI;
    const ui = ctx.ui;
    return (async () => {
      let errorMessage: string | undefined;
      try {
        await work();
      } catch (error) {
        errorMessage = error instanceof Error ? error.message : String(error);
        if (!this.disposed && hasUI && ui) {
          try {
            ui.notify(`Observational memory: ${label} failed: ${errorMessage}`, "warning");
          } catch {
            // Stale extension context — harmless.
          }
        }
      } finally {
        onFinally(errorMessage);
      }
    })();
  }
}
