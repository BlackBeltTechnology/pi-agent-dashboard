// Forked from pi-blackhole v0.5.20 src/core/unified-config.ts (MIT, © 2026 k0valik).
/**
 * Unified configuration loader — merges pi-vcc + OM settings into one file.
 *
 * Created by pi-vcc-om.
 * Reads ~/.pi/agent/pi-blackhole/pi-blackhole-config.json with legacy fallback support.
 * Model configs support cooldownHours and fallbackModel arrays.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  applyEnvOverrides,
  CACHE_RETENTION_VALUES,
  DECLARATIVE_ENV_OVERRIDES,
  MAX_TIMER_DELAY_MS,
  normalizeCacheRetention,
} from "./config-env.js";

export { CACHE_RETENTION_VALUES, normalizeCacheRetention };

import type { CacheRetention, ModelThinkingLevel } from "@earendil-works/pi-ai";
import { getAgentDir as originalGetAgentDir } from "@earendil-works/pi-coding-agent";
import type { SubagentMemoryMode } from "./subagent-detector.js";
import { normalizeSubagentMemoryMode } from "./subagent-detector.js";

// ── getAgentDir with PI_CODING_AGENT_DIR override ───────────────────────────

let __lastAgentDirEnv: string | undefined;
let __cachedAgentDir: string | null = null;

/**
 * Get the canonical pi-agent data directory.
 * Respects the `PI_CODING_AGENT_DIR` environment variable when set.
 * Memoized — only recomputes when the env var changes.
 */
export function getAgentDir(): string {
  const current = process.env.PI_CODING_AGENT_DIR?.trim();
  if (current === __lastAgentDirEnv && __cachedAgentDir !== null) return __cachedAgentDir;
  __lastAgentDirEnv = current;
  __cachedAgentDir = current || originalGetAgentDir();
  return __cachedAgentDir;
}

// ── Config path ──────────────────────────────────────────────────────────────

const CONFIG_DIR = "pi-blackhole";
const CONFIG_FILE = "pi-blackhole-config.json";

/** Test-only: override for config directory. Set via __setTestConfigDir(). */
let __testConfigDir: string | undefined;

/** Test-only: set to override config directory. Use in beforeEach/afterEach. */
export function __setTestConfigDir(dir: string | undefined): void {
  __testConfigDir = dir;
}

export function configPath(): string {
  if (__testConfigDir) {
    return join(__testConfigDir, CONFIG_DIR, CONFIG_FILE);
  }
  return join(getAgentDir(), CONFIG_DIR, CONFIG_FILE);
}

// ── Types ────────────────────────────────────────────────────────────────────

export interface OmModelConfig {
  /** Provider name. Optional to allow thinking-only modifiers
   *  (`{ thinking: "low" }`) that track the session model via sessionFallback.
   *  `contextWindow` requires provider+id. `cooldownHours` also applies to
   *  the resolved session-fallback model when set on a stage entry. */
  provider?: string;
  /** Model ID. Optional — see `provider`. */
  id?: string;
  thinking?: ModelThinkingLevel;
  /** Cooldown duration in hours after a rate-limit/config/unknown error.
   *  Defaults to 1 hour when omitted. `0` disables every persisted cooldown. */
  cooldownHours?: number;
  /** Cooldown duration in minutes after a transient network/overload/5xx
   *  failure. Defaults to 5 minutes when omitted; `0` keeps transient
   *  failures in-cycle only. Ignored when `cooldownHours` is `0`. */
  cooldownMinutesTransient?: number;
  /** Context window override for this model. Inherits from Pi's model registry when unset. */
  contextWindow?: number;
}

/**
 * One anchor of a preset threshold curve (spec §7): at `window`, compact at
 * `ratio` of the window. Structurally identical to model-budget's PresetAnchor
 * — defined here so the config layer needs no import from om/.
 */
export interface PresetAnchorDef {
  window: number;
  ratio: number;
}

export interface UnifiedConfig {
  /** @deprecated Use compactionEngine instead. */
  overrideDefaultCompaction?: boolean;
  /** Write debug snapshots to /tmp/pi-blackhole-debug.json. */
  debug: boolean;

  // ── New config surface — compaction, engine, tail behavior ──

  /** Unified compaction control: "auto" | "manual" | "off".
   *  "auto"   — auto-trigger on compactAfterTokens threshold
   *  "manual"  — only via /context compact command
   *  "off"    — never auto-compact and never own Pi's own /compact; an explicit
   *             /context compact still runs the blackhole pipeline (see CONFIG.md) */
  compaction: "auto" | "manual" | "off";

  /** Which engine handles compaction.
   *  "blackhole"  — blackhole's compile() + OM injection
   *  "pi-default" — Pi's built-in summarization */
  compactionEngine: "blackhole" | "pi-default";

  /** How Blackhole exposes compaction summaries to the provider.
   *  "default"    — current one-summary replacement behavior
   *  "append"     — immutable VCC segments; explicit /context compact rebases */
  compactionSummaryMode: "default" | "append";

  /**
   * Providers for which blackhole steps aside entirely (no compaction, no
   * observational-memory consolidation) — used for multi-engine coordination
   * (e.g. OpenAI Codex sessions must use native Codex remote compaction).
   * Entries are provider ids, optionally "provider:api" for precision.
   */
  skipForProviders: string[];

  /** Mid-run auto-compaction (turn_end trigger, fires while the agent is still
   *  executing tool loops — agent_end alone never fires during long runs).
   *  "resume" — compact transparently at the turn boundary; the same run continues (opt-in)
   *  "pause"  — use Pi's interrupting compaction; user continues manually
   *  "off"    — only evaluate the threshold when the agent finishes a run (default) */
  midRunCompaction: "resume" | "pause" | "off";

  /** How much recent transcript to keep visible after compaction.
   *  "pi-default" — use Pi's firstKeptEntryId (respects Pi's keepRecentTokens)
   *  "minimal"    — keep only last user message (current agressive pi-vcc behavior)
   *  "unobserved" — retain raw messages beyond completed OM coverage
   *  ONLY applies when compactionEngine: "blackhole" */
  tailBehavior: "pi-default" | "minimal" | "unobserved";

  /** Opt-in policy-independent VCC bridge when the preferred context cannot fit. */
  contextPressureFallback: "off" | "vcc";

  /** Show a display-only copy of the latest eligible assistant output, only
   *  when the compaction dropped it from view (`blackhole-pre-compaction-output`
   *  custom entry). Cosmetic: the copy never enters provider context or
   *  Blackhole memory, and the compaction cut policy is unchanged. Capped at
   *  16 KiB. */
  showPreCompactionMessage: boolean;

  /** Maximum historical tool-output text tokens retained in provider context.
   *  Newest consumed outputs are retained first; omitted outputs remain recallable.
   *  0 = disabled (opt-out). */
  retainedToolOutputMaxTokens: number;

  /** Maximum characters of a single recall tool response.
   *  Bounds search pages, expanded entries, and related observations so a huge
   *  stored message cannot flood the context. Per-entry and per-line share a
   *  derived slice of this budget; 0 = unbounded (opt-out). */
  recallResponseMaxChars: number;

  /** Token threshold for observer runs. */
  observeAfterTokens: number;
  /** Token threshold for reflector and dropper. */
  reflectAfterTokens: number;
  /** Token threshold for proactive auto-compaction.
   *
   * When set (explicitly, in the config file or via env), this fixed token
   * count always wins over the window-derived knobs and the preset curve
   * below. Optional; 0/absent is treated as unset, and a file-level 81000 is
   * legacy scaffold residue (never a deliberate pin) that both loaders drop —
   * see normalizeThresholdKnobs. Unset means a window-derived knob, or the
   * selected preset curve, governs. */
  compactAfterTokens?: number;
  /**
   * Context-window-derived auto-compaction threshold (issue #60): when set,
   * the effective threshold is `floor(contextWindow × compactAfterRatio)` for
   * the active session model's window, so compaction tracks the model instead
   * of a fixed token count. The fixed default is NOT applied when this (or
   * compactReserveTokens) is set and compactAfterTokens is absent.
   * Precedence when multiple knobs are set:
   *   compactAfterTokens (explicit) > compactAfterRatio > compactReserveTokens > preset.
   * Optional; unset by default. Must be in (0, 1].
   */
  compactAfterRatio?: number;
  /**
   * Alternative window-derived threshold: keep this many tokens of headroom
   * free — threshold = `contextWindow − compactReserveTokens` (clamped ≥ 1).
   * Same precedence rules and defaults as compactAfterRatio.
   * Optional; unset by default. Must be a positive integer.
   */
  compactReserveTokens?: number;
  /**
   * Preset-curve selection knob (window-scaled threshold curve, spec
   * work_docs/proposal-ratio-presets-by-context-window.md): names which preset
   * in the effective preset table applies. Effective presets = the built-in
   * definitions (model-budget BUILTIN_PRESETS) overlaid by any user
   * `compactAfterPresets` definitions in this file. An unknown name warns and
   * falls back to the built-in "default" curve. Default "default" — a preset
   * applies out of the box when no numeric knob is configured.
   */
  compactAfterPreset?: string;
  /**
   * User-editable preset definitions: name → ordered (window, ratio) anchors
   * (0 < ratio ≤ 1). Same-name entries override the built-in preset; new names
   * extend the table. Hand-edited JSON only — deliberately NOT a DEFAULTS/
   * modal key so vendored ConfigManager.save() carries it verbatim instead of
   * diffing/normalizing it (spec §4.2). Optional; unset by default.
   */
  compactAfterPresets?: Record<string, PresetAnchorDef[]>;
  /** Full-fold pressure and max estimated rendered observation-line tokens. */
  observationsPoolMaxTokens: number;
  /** Cap for rendered reflection lines in the compaction output (newest-first
   *  keep). Reflections otherwise accumulate without bound across compactions.
   *  0 disables the cap. Default 8000. */
  reflectionsPoolMaxTokens: number;
  /** Observe an eligible session tail once before shutdown. Default false. */
  observeOnShutdown: boolean;
  /** Treat every compaction as a full-fold boundary so early reflections/drops
   *  survive the first compaction in a fresh session. Default true. */
  fullFoldAlways: boolean;
  reflectionTimestamps: boolean;
  reflectionSupersedes: boolean;
  /** Target token budget for the observation pool (dropper aims here).
   *  Optional; defaults to half of observationsPoolMaxTokens when unset.
   *  Must be less than observationsPoolMaxTokens.
   *
   *  NOTE: Ported from upstream as forward-compat (no-op in our pool algorithm).
   *  Upstream renamed budgetTokens→targetTokens (52b5844) and uses this
   *  for their tokensOverTarget / avgTokensPerObservation drop calculation.
   *  We keep our ratio-based urgency algorithm; this knob exists so future
   *  lockstep iterations don't diverge on the config shape. */
  observationsPoolTargetTokens: number;
  /** Max prompt tokens for reflector model input (rolling window cap). */
  reflectorInputMaxTokens: number;
  /** Max prompt tokens for dropper model input (rolling window cap). */
  dropperInputMaxTokens: number;
  /** Fraction of observationsPoolMaxTokens that triggers pressure-driven
   *  dropping without new data. A value of 1 disables pressure.
   *  Default 0.70 (70%). Must be in range (0, 1]. */
  dropperPressureThreshold: number;
  /** Minimum observation-pool fullness (fraction of observationsPoolMaxTokens)
   *  before the dropper may run. Prevents churn on a nearly empty pool.
   *  Default 0.10 (10%). Must be in range (0, 1]. */
  dropperPoolFullnessThreshold: number;
  /** Max source entries tokens sent to observer per chunk. */
  observerChunkMaxTokens: number;
  /** Max preamble tokens (CURRENT REFLECTIONS / OBSERVATIONS) in the observer prompt.
   *  Default 0 means auto-compute from observerChunkMaxTokens (30%). Only applied in
   *  noAutoCompact mode where accumulated batch history can grow unbounded.
   *  Set to an explicit value to override the auto-computed budget. */
  observerPreambleMaxTokens: number;
  /** Shared turn cap for background memory agents. */
  agentMaxTurns: number;
  /** Body-idle timeout for background provider streams. Uses pi's default when unset;
   *  set to 0 to explicitly disable the wrapper. */
  providerIdleTimeoutMs?: number;
  /** Hard elapsed deadline for each worker/model attempt, including headers,
   *  streaming, tool turns, and final confirmation. Unset or 0 disables it. */
  workerAttemptTimeoutMs?: number;
  /** Provider-neutral prompt-cache retention preference for the memory
   *  workers. Unset defers to pi's effective setting (provider default
   *  `short`); adapters ignore values they do not support, so `long` is
   *  opt-in rather than our default. */
  cacheRetention?: CacheRetention;

  /** Base model override for all memory workers. */
  model?: OmModelConfig;
  /** Model override for observer (most frequent worker). */
  observerModel?: OmModelConfig;
  /** Model override for reflector (synthesizes durable facts). */
  reflectorModel?: OmModelConfig;
  /** Model override for dropper (prunes observations). */
  dropperModel?: OmModelConfig;

  /** Fallback models for observer, tried in order after primary model fails. */
  observerFallbackModels?: OmModelConfig[];
  /** Fallback models for reflector, tried in order after primary model fails. */
  reflectorFallbackModels?: OmModelConfig[];
  /** Fallback models for dropper, tried in order after primary model fails. */
  dropperFallbackModels?: OmModelConfig[];

  /** When false, skip session model fallback when all OM model candidates are exhausted.
   *  Defaults to false: the session model costs main-model tokens and busts its prompt
   *  cache, so falling back to it is an explicit opt-in. */
  sessionFallback?: boolean;

  /** @deprecated Use compaction instead. */
  noAutoCompact?: boolean;
  /** @deprecated Use compaction + memory instead. */
  passive?: boolean;
  /** Enables observational memory (workers + content injection). Set to false for pi-vcc only. */
  memory: boolean;
  /** In detected subagent sessions: "off" skips OM workers and injection,
   *  "inherit" keeps the same behavior as the main session. Compaction is not
   *  affected. Detected via src/core/subagent-detector.ts. */
  subagentMemory: SubagentMemoryMode;
  /** Writes debug JSONL to agent directory. */
  debugLog: boolean;
  /** Show the blackhole footer status bar (token gauges + worker events). */
  statusBar: boolean;
  /** Show routine observer/reflector/dropper progress toasts. Warnings,
   *  errors, model fallback/unavailability and compaction notices are
   *  unaffected. */
  showWorkerNotifications: boolean;
}

// ── Defaults ─────────────────────────────────────────────────────────────────

export const DEFAULTS: UnifiedConfig = {
  debug: false,
  // Opt-in, not a default: falling back to the session model spends the user's
  // main-model tokens on background workers and busts its prompt cache. Workers
  // must be given their own (cheap) models; set true to restore the old
  // last-resort behavior.
  sessionFallback: false,

  // New config surface
  compaction: "auto",
  compactionEngine: "blackhole",
  compactionSummaryMode: "default",

  skipForProviders: [],
  tailBehavior: "minimal",
  contextPressureFallback: "off",
  showPreCompactionMessage: true,
  retainedToolOutputMaxTokens: 20_000,
  recallResponseMaxChars: 48_000,
  midRunCompaction: "off",

  observeAfterTokens: 15_000,
  reflectAfterTokens: 25_000,
  // The legacy fixed default (81000) is gone: the built-in "default" preset
  // curve governs when no numeric knob is configured (spec D3). An explicit
  // file/env compactAfterTokens still wins when present; a file-level 81000 is
  // scaffold residue from earlier versions and is always dropped (env-set 81000
  // stays explicit) — see normalizeThresholdKnobs.
  compactAfterTokens: undefined,
  // Window-derived knobs (issue #60) + preset-selection knob. Present here (as
  // defaults) so ConfigManager.save()'s diff-over-defaults can persist modal
  // edits — absence from DEFAULTS would silently drop a field edit. 0 is
  // treated as unset by normalizeThresholdKnobs. compactAfterPresets (the preset
  // DEFINITIONS) is deliberately NOT a DEFAULTS key — it is hand-edited JSON
  // that save() must carry verbatim (spec §4.2).
  compactAfterRatio: undefined,
  compactReserveTokens: undefined,
  compactAfterPreset: "default",
  observationsPoolMaxTokens: 20_000,
  reflectionsPoolMaxTokens: 8_000,
  observeOnShutdown: false,
  fullFoldAlways: true,
  reflectionTimestamps: true,
  reflectionSupersedes: false,
  observationsPoolTargetTokens: 10_000,
  reflectorInputMaxTokens: 80_000,
  dropperInputMaxTokens: 80_000,
  dropperPressureThreshold: 0.7,
  dropperPoolFullnessThreshold: 0.1,
  observerChunkMaxTokens: 40_000,
  observerPreambleMaxTokens: 0,
  agentMaxTurns: 16,
  // Optional knobs must still be DEFAULTS members (as undefined) or
  // ConfigManager.save() — which diffs against Object.keys(DEFAULTS) —
  // silently drops them when saving from the settings modal.
  providerIdleTimeoutMs: undefined,
  workerAttemptTimeoutMs: undefined,
  cacheRetention: undefined,

  memory: true,
  subagentMemory: "off",
  debugLog: false,
  statusBar: true,
  showWorkerNotifications: true,
};

/**
 * Legacy scaffold default (pre-curve): scaffoldConfig() and the settings modal
 * used to materialize `compactAfterTokens: 81000` into config files even for
 * users who never chose it. Treated as default-posture residue by
 * normalizeThresholdKnobs (used by both the file loader and the modal
 * validate) — the value 81000 reads as "the old default" and yields to the
 * default preset curve / derived knobs. An env-set 81000 stays explicit.
 * Flat-81k behavior is reproducible with any other explicit fixed value
 * (spec §10).
 */
const LEGACY_SCAFFOLD_COMPACT_AFTER_TOKENS = 81_000;

/**
 * Shared validity predicates for the auto-compaction threshold knobs.
 *
 * Single source of truth used by the file loader (`parseConfig`), the
 * settings-modal `validate`, and the trigger resolver
 * (`compactThresholdTokens`): all three agree that `0` means "not set" and
 * that out-of-range values behave like absent keys (fall through to the next
 * precedence tier) instead of acting as live thresholds. A literal `81000` is
 * intentionally VALID here — dropping that scaffold residue is the loader's
 * job (env-set 81000 stays explicit); the resolver must not second-guess it.
 */
export function isFixedTokenThreshold(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v > 0;
}

export function isWindowRatio(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v > 0 && v <= 1;
}

export function isReserveTokens(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v > 0;
}

// ── Parsing helpers ──────────────────────────────────────────────────────────

const THINKING_LEVELS: readonly string[] = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];

// String enums for new config surface
const COMPACTION_VALUES = ["auto", "manual", "off"] as const;
const COMPACTION_ENGINE_VALUES = ["blackhole", "pi-default"] as const;
const COMPACTION_SUMMARY_MODE_VALUES = ["default", "append"] as const;

const TAIL_BEHAVIOR_VALUES = ["pi-default", "minimal", "unobserved"] as const;
const MID_RUN_COMPACTION_VALUES = ["resume", "pause", "off"] as const;

function isCompaction(v: unknown): v is "auto" | "manual" | "off" {
  return typeof v === "string" && (COMPACTION_VALUES as readonly string[]).includes(v);
}
function isCompactionEngine(v: unknown): v is "blackhole" | "pi-default" {
  return typeof v === "string" && (COMPACTION_ENGINE_VALUES as readonly string[]).includes(v);
}
function isCompactionSummaryMode(v: unknown): v is "default" | "append" {
  return typeof v === "string" && (COMPACTION_SUMMARY_MODE_VALUES as readonly string[]).includes(v);
}
function isTailBehavior(v: unknown): v is "pi-default" | "minimal" | "unobserved" {
  return typeof v === "string" && (TAIL_BEHAVIOR_VALUES as readonly string[]).includes(v);
}
function isMidRunCompaction(v: unknown): v is "resume" | "pause" | "off" {
  return typeof v === "string" && (MID_RUN_COMPACTION_VALUES as readonly string[]).includes(v);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function nonEmptyString(v: unknown): string | undefined {
  return typeof v === "string" && v.length > 0 ? v : undefined;
}

function isThinkingLevel(v: unknown): v is ModelThinkingLevel {
  return typeof v === "string" && THINKING_LEVELS.includes(v);
}

function positiveInt(v: unknown): number | undefined {
  return Number.isInteger(v) && typeof v === "number" && v > 0 ? v : undefined;
}

/** Like positiveInt but allows 0. Used for cooldownHours where 0 means "disabled". */
function nonNegativeInt(v: unknown): number | undefined {
  return Number.isInteger(v) && typeof v === "number" && v >= 0 ? v : undefined;
}

function parseModel(v: unknown): OmModelConfig | undefined {
  if (!isRecord(v)) return undefined;
  const provider = nonEmptyString(v.provider);
  const id = nonEmptyString(v.id);
  const thinkingValid = isThinkingLevel(v.thinking);
  // Thinking-only modifier: no identity, but a valid thinking level.
  // Half-present identity (provider xor id) is still rejected so a forgotten
  // id/provider cannot silently become a modifier and hide a typo.
  if (!provider && !id) {
    if (!thinkingValid) return undefined;
    const model: OmModelConfig = { thinking: v.thinking as ModelThinkingLevel };
    const cooldown = nonNegativeInt(v.cooldownHours);
    if (cooldown !== undefined) model.cooldownHours = cooldown;
    const transient = nonNegativeInt(v.cooldownMinutesTransient);
    if (transient !== undefined) model.cooldownMinutesTransient = transient;
    const ctxWindow = positiveInt(v.contextWindow);
    if (ctxWindow !== undefined) model.contextWindow = ctxWindow;
    return model;
  }
  if (!provider || !id) return undefined;
  const model: OmModelConfig = { provider, id };
  if (isThinkingLevel(v.thinking)) model.thinking = v.thinking;
  const cooldown = nonNegativeInt(v.cooldownHours);
  if (cooldown !== undefined) model.cooldownHours = cooldown;
  const transient = nonNegativeInt(v.cooldownMinutesTransient);
  if (transient !== undefined) model.cooldownMinutesTransient = transient;
  const ctxWindow = positiveInt(v.contextWindow);
  if (ctxWindow !== undefined) model.contextWindow = ctxWindow;
  return model;
}

function parseModelArray(v: unknown): OmModelConfig[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const parsed = v.map(parseModel).filter((m): m is OmModelConfig => m !== undefined);
  return parsed.length > 0 ? parsed : undefined;
}

function parsePresetAnchor(v: unknown): PresetAnchorDef | undefined {
  if (!isRecord(v)) return undefined;
  const window = positiveInt(v.window);
  const ratio = v.ratio;
  if (window === undefined) return undefined;
  if (typeof ratio !== "number" || !Number.isFinite(ratio) || ratio <= 0 || ratio > 1) {
    return undefined;
  }
  return { window, ratio };
}

/**
 * Parse a user `compactAfterPresets` dictionary (hand-edited JSON). Per preset:
 * keep only valid anchors (window int > 0, ratio in (0, 1]), sort ascending by
 * window (duplicate windows keep the last), drop the whole preset with a warn
 * when nothing valid remains. Returns undefined when no valid preset remains.
 */
function parsePresetDefinitions(v: unknown): Record<string, PresetAnchorDef[]> | undefined {
  if (!isRecord(v)) return undefined;
  const out: Record<string, PresetAnchorDef[]> = {};
  for (const [name, body] of Object.entries(v)) {
    if (name.length === 0) continue;
    if (!Array.isArray(body)) {
      console.warn(`blackhole: compactAfterPresets["${name}"] is not an array; dropping preset`);
      continue;
    }
    const anchors = body
      .map(parsePresetAnchor)
      .filter((a): a is PresetAnchorDef => a !== undefined);
    if (anchors.length === 0) {
      console.warn(
        `blackhole: compactAfterPresets["${name}"] has no valid anchors; dropping preset`,
      );
      continue;
    }
    anchors.sort((a, b) => a.window - b.window);
    const deduped: PresetAnchorDef[] = [];
    for (const a of anchors) {
      if (deduped.length > 0 && deduped[deduped.length - 1].window === a.window) {
        deduped[deduped.length - 1] = a; // keep the last
      } else {
        deduped.push(a);
      }
    }
    out[name] = deduped;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Scrub the auto-compaction threshold knobs on a parsed-config record
 * IN PLACE (deletes anything that must behave as unset).
 *
 * Shared by the file loader (`parseConfig`) and the settings-modal
 * `validate`, so both loaders agree on every key: `0` means "not set",
 * out-of-range values fall through to the next precedence tier, the legacy
 * `81000` scaffold residue is dropped (env overrides re-apply afterwards on
 * both paths, so an env-set 81000 stays explicit), an empty preset name
 * falls back to the built-in default on merge, and preset definitions are
 * validated/sorted/deduped exactly once. Idempotent — safe to run twice.
 */
export function normalizeThresholdKnobs(rec: Record<string, unknown>): void {
  const tokens = rec.compactAfterTokens;
  if (!isFixedTokenThreshold(tokens) || tokens === LEGACY_SCAFFOLD_COMPACT_AFTER_TOKENS) {
    delete rec.compactAfterTokens;
  }
  if (!isWindowRatio(rec.compactAfterRatio)) {
    delete rec.compactAfterRatio;
  }
  if (!isReserveTokens(rec.compactReserveTokens)) {
    delete rec.compactReserveTokens;
  }
  const preset = rec.compactAfterPreset;
  if (typeof preset !== "string" || preset.length === 0) {
    delete rec.compactAfterPreset;
  }
  const presets = parsePresetDefinitions(rec.compactAfterPresets);
  if (presets === undefined) {
    delete rec.compactAfterPresets;
  } else {
    rec.compactAfterPresets = presets;
  }
  const idle = rec.providerIdleTimeoutMs;
  if (!(typeof idle === "number" && Number.isInteger(idle) && idle >= 0)) {
    delete rec.providerIdleTimeoutMs;
  }
  const workerAttempt = rec.workerAttemptTimeoutMs;
  if (
    !(
      typeof workerAttempt === "number" &&
      Number.isInteger(workerAttempt) &&
      workerAttempt >= 0 &&
      workerAttempt <= MAX_TIMER_DELAY_MS
    )
  ) {
    delete rec.workerAttemptTimeoutMs;
  }
}

function parseConfig(raw: Record<string, unknown>): Partial<UnifiedConfig> {
  const c: Partial<UnifiedConfig> = {};

  // String enums — compaction surface
  if (isCompaction(raw.compaction)) c.compaction = raw.compaction;
  if (isCompactionEngine(raw.compactionEngine)) c.compactionEngine = raw.compactionEngine;
  if (isCompactionSummaryMode(raw.compactionSummaryMode))
    c.compactionSummaryMode = raw.compactionSummaryMode;
  if (isTailBehavior(raw.tailBehavior)) c.tailBehavior = raw.tailBehavior;
  if (raw.contextPressureFallback === "off" || raw.contextPressureFallback === "vcc")
    c.contextPressureFallback = raw.contextPressureFallback;
  if (isMidRunCompaction(raw.midRunCompaction)) c.midRunCompaction = raw.midRunCompaction;
  // cacheRetention is the one string enum that canonicalizes: the raw value is
  // normalized so a hand-edited "LONG" resolves the same as the env var's.
  const cacheRetention = normalizeCacheRetention(raw.cacheRetention);
  if (cacheRetention) c.cacheRetention = cacheRetention;

  // Threshold knobs (compactAfterTokens / Ratio / Reserve / Preset /
  // Presets / providerIdleTimeoutMs / workerAttemptTimeoutMs) — copied bluntly, then scrubbed by the
  // shared normalizeThresholdKnobs: 0/absent behaves as unset, out-of-range
  // values are dropped, legacy 81000 residue is dropped, and preset
  // definitions are validated + sorted. Same scrubber the modal validate
  // uses, so both loaders agree on every key. Runs after the numKeys pass
  // below so its bounds (e.g. MAX_TIMER_DELAY_MS) are the final word for
  // keys validated in both places.
  const THRESHOLD_BLUNT_KEYS = [
    "compactAfterTokens",
    "compactAfterRatio",
    "compactReserveTokens",
    "compactAfterPreset",
    "compactAfterPresets",
    "providerIdleTimeoutMs",
    "workerAttemptTimeoutMs",
  ] as const;

  // Provider-aware skip list (entries: provider or "provider:api")
  if (Array.isArray(raw.skipForProviders)) {
    const list = raw.skipForProviders
      .filter((v): v is string => typeof v === "string")
      .map((v) => v.trim())
      .filter((v) => v.length > 0);
    if (list.length > 0) c.skipForProviders = list;
  }

  // Booleans — pi-vcc
  if (typeof raw.overrideDefaultCompaction === "boolean")
    c.overrideDefaultCompaction = raw.overrideDefaultCompaction;
  if (typeof raw.debug === "boolean") c.debug = raw.debug;

  // Booleans — om
  if (typeof raw.sessionFallback === "boolean") c.sessionFallback = raw.sessionFallback;
  if (typeof raw.noAutoCompact === "boolean") c.noAutoCompact = raw.noAutoCompact;
  if (typeof raw.passive === "boolean") c.passive = raw.passive;
  if (typeof raw.memory === "boolean") c.memory = raw.memory;
  const subagentMemory = normalizeSubagentMemoryMode(raw.subagentMemory);
  if (subagentMemory !== undefined) c.subagentMemory = subagentMemory;
  if (typeof raw.reflectionTimestamps === "boolean")
    c.reflectionTimestamps = raw.reflectionTimestamps;
  if (typeof raw.reflectionSupersedes === "boolean")
    c.reflectionSupersedes = raw.reflectionSupersedes;
  if (typeof raw.observeOnShutdown === "boolean") c.observeOnShutdown = raw.observeOnShutdown;
  if (typeof raw.fullFoldAlways === "boolean") c.fullFoldAlways = raw.fullFoldAlways;
  if (typeof raw.showPreCompactionMessage === "boolean")
    c.showPreCompactionMessage = raw.showPreCompactionMessage;
  if (typeof raw.debugLog === "boolean") c.debugLog = raw.debugLog;
  if (typeof raw.statusBar === "boolean") c.statusBar = raw.statusBar;
  if (typeof raw.showWorkerNotifications === "boolean")
    c.showWorkerNotifications = raw.showWorkerNotifications;

  // Numeric fields — use nonNegativeInt for keys where 0 is meaningful
  // (observerPreambleMaxTokens 0 = auto, retainedToolOutputMaxTokens 0 = disabled)
  const numKeys = [
    "observeAfterTokens",
    "reflectAfterTokens",
    "retainedToolOutputMaxTokens",
    "recallResponseMaxChars",
    "observationsPoolMaxTokens",
    "reflectionsPoolMaxTokens",
    "observationsPoolTargetTokens",
    "reflectorInputMaxTokens",
    "dropperInputMaxTokens",
    "observerChunkMaxTokens",
    "observerPreambleMaxTokens",
    "agentMaxTurns",
    "providerIdleTimeoutMs",
  ] as const;

  // dropperPressureThreshold: fractional, must be in (0, 1]
  if (
    typeof raw.dropperPressureThreshold === "number" &&
    Number.isFinite(raw.dropperPressureThreshold) &&
    raw.dropperPressureThreshold > 0 &&
    raw.dropperPressureThreshold <= 1
  ) {
    c.dropperPressureThreshold = raw.dropperPressureThreshold;
  }
  // dropperPoolFullnessThreshold: fractional, must be in (0, 1]
  if (
    typeof raw.dropperPoolFullnessThreshold === "number" &&
    Number.isFinite(raw.dropperPoolFullnessThreshold) &&
    raw.dropperPoolFullnessThreshold > 0 &&
    raw.dropperPoolFullnessThreshold <= 1
  ) {
    c.dropperPoolFullnessThreshold = raw.dropperPoolFullnessThreshold;
  }
  for (const k of THRESHOLD_BLUNT_KEYS) {
    if (raw[k] !== undefined) (c as Record<string, unknown>)[k] = raw[k];
  }
  for (const k of numKeys) {
    // observerPreambleMaxTokens and timeout fields accept 0 (disabled/inherit);
    // everything else must be > 0.
    const validator =
      k === "observerPreambleMaxTokens" ||
      k === "providerIdleTimeoutMs" ||
      k === "retainedToolOutputMaxTokens" || // 0 = disabled (opt-in)
      k === "recallResponseMaxChars" || // 0 = unbounded (opt-out)
      k === "reflectionsPoolMaxTokens" // 0 = uncapped
        ? nonNegativeInt
        : positiveInt;
    const v = validator(raw[k]);
    if (v !== undefined) (c as Record<string, unknown>)[k] = v;
  }
  // SAFETY: c is a plain config record; the normalizer only validates or deletes named properties.
  // Runs after the numKeys pass so its bounds (e.g. MAX_TIMER_DELAY_MS) are
  // the final word for keys validated in both places.
  normalizeThresholdKnobs(c as unknown as Record<string, unknown>);

  // Models
  const model = parseModel(raw.model);
  if (model) c.model = model;
  const obsModel = parseModel(raw.observerModel);
  if (obsModel) c.observerModel = obsModel;
  const refModel = parseModel(raw.reflectorModel);
  if (refModel) c.reflectorModel = refModel;
  const dropModel = parseModel(raw.dropperModel);
  if (dropModel) c.dropperModel = dropModel;

  // Fallback model arrays
  const obsFallback = parseModelArray(raw.observerFallbackModels);
  if (obsFallback) c.observerFallbackModels = obsFallback;
  const refFallback = parseModelArray(raw.reflectorFallbackModels);
  if (refFallback) c.reflectorFallbackModels = refFallback;
  const dropFallback = parseModelArray(raw.dropperFallbackModels);
  if (dropFallback) c.dropperFallbackModels = dropFallback;

  return c;
}

// ── Migration ────────────────────────────────────────────────────────────────

/**
 * Migrate legacy config knobs to new unified surface.
 * Operates on the in-memory parsed object each time loadUnifiedConfig() is called;
 * old keys are removed from this copy. Does NOT mutate the on-disk config file.
 * Idempotent — safe to call repeatedly.
 */
function migrateOldKnobs(parsed: Record<string, unknown>): void {
  // Only run if new keys are absent AND old keys are present
  if (parsed.compaction !== undefined || parsed.compactionEngine !== undefined) {
    return; // new keys already set — no migration
  }

  // passive → compaction: "off" + memory: false
  if (parsed.passive === true) {
    parsed.compaction = "off";
    parsed.memory = false;
  }
  // noAutoCompact → compaction: "manual"
  else if (parsed.noAutoCompact === true) {
    parsed.compaction = "manual";
  }
  // overrideDefaultCompaction → compactionEngine + tailBehavior
  if (parsed.overrideDefaultCompaction === true) {
    parsed.compactionEngine = "blackhole";
    // Preserve aggressive cut for existing users
    if (parsed.tailBehavior === undefined) {
      parsed.tailBehavior = "minimal";
    }
  } else if (parsed.overrideDefaultCompaction === false) {
    parsed.compactionEngine = "pi-default";
  }

  // Remove old keys so migration runs only once
  delete parsed.passive;
  delete parsed.noAutoCompact;
  delete parsed.overrideDefaultCompaction;
}

// ── Load and save ────────────────────────────────────────────────────────────

function readJson(path: string): {
  data: Record<string, unknown> | null;
  error: string | null;
} {
  if (!existsSync(path)) return { data: null, error: null };
  try {
    return { data: JSON.parse(readFileSync(path, "utf-8")), error: null };
  } catch (e) {
    const msg = `blackhole: config file at ${path} has invalid JSON: ${(e as Error).message}. Using defaults.`;
    console.warn(msg);
    return { data: null, error: msg };
  }
}

/** Optional warning callback invoked when the primary config file has invalid JSON.
 * Receives the warning message string. Used by callers with UI access to surface
 * the error via ctx.ui.notify(message, "warning").
 */
type WarnFn = (message: string) => void;

/**
 * Load unified configuration from ~/.pi/agent/pi-blackhole/pi-blackhole-config.json.
 * Falls back to legacy sources if the unified file doesn't exist.
 */
export function loadUnifiedConfig(cwd: string, onWarn?: WarnFn): UnifiedConfig {
  const path = configPath();
  let raw: Record<string, unknown> | null;
  let primaryError: string | null = null;
  const result = readJson(path);
  raw = result.data;
  primaryError = result.error;
  if (primaryError && onWarn) onWarn(primaryError);

  // Fallback to legacy sources if unified file doesn't exist
  if (!raw) {
    // Try legacy pi-vcc config
    const piVccPath = join(getAgentDir(), "pi-vcc-config.json");
    const piVccResult = readJson(piVccPath);
    const piVccRaw = piVccResult.data;
    if (piVccResult.error && onWarn) onWarn(piVccResult.error);

    // Try legacy om config from settings.json
    const settingsPath = join(getAgentDir(), "settings.json");
    const settingsResult = readJson(settingsPath);
    const settingsRaw = settingsResult.data;
    if (settingsResult.error && onWarn) onWarn(settingsResult.error);
    const omRaw = settingsRaw?.["pi-blackhole"] ?? settingsRaw?.["observational-memory"];
    const projectSettingsPath = join(cwd, ".pi", "settings.json");
    const projectResult = readJson(projectSettingsPath);
    const projectRaw = projectResult.data;
    if (projectResult.error && onWarn) onWarn(projectResult.error);
    const projectOmRaw = projectRaw?.["pi-blackhole"] ?? projectRaw?.["observational-memory"];

    // Merge legacy sources
    const merged: Record<string, unknown> = {};
    if (piVccRaw && isRecord(piVccRaw)) Object.assign(merged, piVccRaw);
    if (omRaw && isRecord(omRaw)) Object.assign(merged, omRaw);
    if (projectOmRaw && isRecord(projectOmRaw)) Object.assign(merged, projectOmRaw);
    raw = merged;
  }

  // Project-local override: <cwd>/.pi/pi-blackhole-config.json
  const projectConfigPath = join(cwd, ".pi", CONFIG_FILE);
  const projectResult = readJson(projectConfigPath);
  const projectRaw = projectResult.data;
  if (projectResult.error && onWarn) onWarn(projectResult.error);
  if (projectRaw && isRecord(projectRaw)) {
    raw = { ...raw, ...projectRaw };
  }

  const parsed = parseConfig(raw);

  // ── Migration: old → new knobs ──
  migrateOldKnobs(parsed);

  // Env override — legacy passive env vars
  const envPassive =
    process.env.PI_BLACKHOLE_PASSIVE ??
    process.env.PI_VCC_OM_PASSIVE ??
    process.env.PI_OBSERVATIONAL_MEMORY_PASSIVE;
  if (envPassive !== undefined) {
    const v = envPassive.trim().toLowerCase();
    if (["1", "true", "yes", "on"].includes(v)) {
      parsed.compaction = "off";
      parsed.memory = false;
    } else if (["0", "false", "no", "off"].includes(v)) {
      // Falsy env override: undo passive migration when config relied on legacy key
      if (raw?.passive === true) {
        delete parsed.compaction;
        delete parsed.memory;
      }
    }
  }

  // Merge defaults then override
  const merged = { ...DEFAULTS, ...parsed };

  // ── Env override — compaction ──
  const envCompaction = process.env.PI_BLACKHOLE_COMPACTION;
  if (envCompaction !== undefined) {
    const trimmed = envCompaction.trim().toLowerCase();
    if (isCompaction(trimmed)) {
      merged.compaction = trimmed as "auto" | "manual" | "off";
    } else {
      console.warn(`blackhole: invalid PI_BLACKHOLE_COMPACTION value "${envCompaction}"; ignoring`);
    }
  }

  // ── Env override — compaction engine ──
  const envCompactionEngine = process.env.PI_BLACKHOLE_COMPACTION_ENGINE;
  if (envCompactionEngine !== undefined) {
    const trimmed = envCompactionEngine.trim().toLowerCase();
    if (isCompactionEngine(trimmed)) {
      merged.compactionEngine = trimmed as "blackhole" | "pi-default";
    } else {
      console.warn(
        `blackhole: invalid PI_BLACKHOLE_COMPACTION_ENGINE value "${envCompactionEngine}"; ignoring`,
      );
    }
  }

  // ── Env override — mid-run compaction ──
  const envMidRunCompaction = process.env.PI_BLACKHOLE_MID_RUN_COMPACTION;
  if (envMidRunCompaction !== undefined) {
    const trimmed = envMidRunCompaction.trim().toLowerCase();
    if (isMidRunCompaction(trimmed)) {
      merged.midRunCompaction = trimmed as "resume" | "pause" | "off";
    } else {
      console.warn(
        `blackhole: invalid PI_BLACKHOLE_MID_RUN_COMPACTION value "${envMidRunCompaction}"; ignoring`,
      );
    }
  }

  // ── Env override — subagent memory ──
  const envSubagentMemory = process.env.PI_BLACKHOLE_SUBAGENT_MEMORY;
  if (
    envSubagentMemory !== undefined &&
    envSubagentMemory.trim() !== "" &&
    normalizeSubagentMemoryMode(envSubagentMemory) === undefined
  ) {
    console.warn(
      `blackhole: invalid PI_BLACKHOLE_SUBAGENT_MEMORY value "${envSubagentMemory}"; ignoring`,
    );
  }

  // ── Declarative PI_BLACKHOLE_* overrides ──
  // Same env map as the ConfigManager modal path, so env overrides apply
  // to the RUNTIME config, not just the modal. Overrides any file value.
  const withEnv = applyEnvOverrides(
    merged,
    DECLARATIVE_ENV_OVERRIDES,
    // SAFETY: DEFAULTS is a flat object literal (UnifiedConfig); its runtime
    // shape is exactly the Record<string, unknown> applyEnvOverrides expects.
    DEFAULTS as unknown as Record<string, unknown>,
  );

  // Cross-key guard: a trigger threshold above the per-batch cap means no
  // single batch can hold a trigger-worth of content, so every observation
  // pass runs as multiple capped+drained batches. That combination is
  // loss-free after the F1 drain — warn so the user knows, but never clamp
  // their threshold (work_docs/plan-observer-coverage-completion.md, Tier 1).
  // Skipped when memory is off: the observer never runs, so the pair is moot.
  if (withEnv.memory !== false && withEnv.observeAfterTokens > withEnv.observerChunkMaxTokens) {
    const msg =
      `blackhole: observeAfterTokens (${withEnv.observeAfterTokens}) exceeds ` +
      `observerChunkMaxTokens (${withEnv.observerChunkMaxTokens}); the observer ` +
      `cannot see a full trigger's worth of content in one batch, so each ` +
      `observation pass runs in multiple batches. Raise observerChunkMaxTokens ` +
      `or lower observeAfterTokens if a single batch was intended.`;
    if (onWarn) onWarn(msg);
    else console.warn(msg);
  }

  // Legacy-81000 note: file residue never reaches this point — parseConfig
  // already ran it through normalizeThresholdKnobs, which drops a file-level
  // 81000 unconditionally (it always meant "default posture", never a true
  // pin). Env overrides applied above re-assert an env-set 81000 afterwards,
  // so an explicit PI_BLACKHOLE_COMPACT_AFTER_TOKENS=81000 still pins.
  return withEnv;
}

// Upstream's writers (`saveUnifiedConfig`, `saveUnifiedConfigScoped`,
// `scaffoldConfig`) are not ported: the fork never writes the config file (the
// dashboard plugin does). See change: context-manager-blackhole-fork (B8, 3.4).

// ── Migration detection ───────────────────────────────────────────────────────

/**
 * Check if the on-disk config file still uses legacy keys (needs migration).
 * Returns true when the file exists, has no new keys, but has old keys.
 * Used to prompt users to save their config with the new keys.
 */
export function configFileNeedsMigration(): boolean {
  try {
    const path = configPath();
    if (!existsSync(path)) return false;
    const raw = JSON.parse(readFileSync(path, "utf-8")) as Record<string, unknown>;
    if (
      raw.compaction !== undefined ||
      raw.compactionEngine !== undefined ||
      raw.tailBehavior !== undefined
    ) {
      return false; // already has new keys
    }
    return (
      raw.passive !== undefined ||
      raw.noAutoCompact !== undefined ||
      raw.overrideDefaultCompaction !== undefined
    );
  } catch {
    return false;
  }
}

/**
 * Check whether the OM pipeline is in manual mode.
 *
 * In manual mode, observations/reflections/dropped are saved to the
 * per-session pending file instead of being appended to the branch.
 * On `/context compact`, pending entries are flushed to the branch and
 * the pending file is cleared.
 *
 * Handles both the new `compaction: "manual"` key and the legacy
 * `noAutoCompact: true` key for backward compatibility.
 *
 * @param config — The current runtime config (may include legacy noAutoCompact)
 */
export function isManualMode(config: { compaction?: string; noAutoCompact?: boolean }): boolean {
  return config.compaction === "manual" || config.noAutoCompact === true;
}
