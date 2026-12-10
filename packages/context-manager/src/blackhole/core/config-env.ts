// Forked from pi-blackhole v0.5.20 src/core/config-env.ts (MIT, © 2026 k0valik).
/**
 * Declarative PI_BLACKHOLE_* environment overrides for the unified config.
 *
 * Single source of truth for the env-var surface, shared by:
 *  - loadUnifiedConfig (core/unified-config.ts) — the runtime path
 *    (upstream's ConfigManager modal path was dropped with the settings framework)
 *
 * This guarantees env overrides behave identically everywhere. (Previously
 * the runtime ignored the declarative map and only applied the passive
 * trio + compaction/compaction-engine vars.)
 */
import type { CacheRetention } from "@earendil-works/pi-ai";
import { readBooleanEnv, readPositiveIntEnv } from "./env-readers.js";
import { normalizeSubagentMemoryMode } from "./subagent-detector.js";

export interface EnvParser {
  /** Env var name */
  var: string;
  /** Custom parse function (receives raw string, returns parsed value) */
  parse: (raw: string, current: unknown) => unknown;
}

/**
 * Supported `SimpleStreamOptions.cacheRetention` values (pi-ai). Lives here so
 * the env parser, the config loader, and the settings modal all derive from one
 * list: `unified-config.ts` imports this module, so it cannot own the constant
 * without creating an import cycle. `unified-config.ts` re-exports both.
 */
export const CACHE_RETENTION_VALUES: readonly CacheRetention[] = ["none", "short", "long"];

/**
 * Canonicalize a raw retention value, or `undefined` when it is not one.
 * Case and surrounding whitespace are normalized so all three entry points
 * (file, env var, settings modal) resolve `"LONG"` the same way instead of the
 * env var accepting it while the file silently drops it.
 */
export function normalizeCacheRetention(v: unknown): CacheRetention | undefined {
  if (typeof v !== "string") return undefined;
  const canonical = v.trim().toLowerCase();
  return (CACHE_RETENTION_VALUES as readonly string[]).includes(canonical)
    ? (canonical as CacheRetention)
    : undefined;
}

/**
 * Node's maximum safe setTimeout delay (2^31 − 1 ms ≈ 24.9 days). Larger
 * values silently overflow the timer to ~1 ms, so direct file/env timer
 * configuration is rejected above this bound.
 */
export const MAX_TIMER_DELAY_MS = 2_147_483_647;

export type EnvOverride = string | EnvParser;

/**
 * Apply env overrides onto a config object. Field types are inferred from
 * the defaults (boolean → truthy parsing, positive integer → int parsing,
 * anything else → float). Returns a NEW object; input is not mutated.
 */
export function applyEnvOverrides<T extends object>(
  config: T,
  env: Record<string, EnvOverride>,
  defaults: Record<string, unknown>,
): T {
  const result: Record<string, unknown> = {
    ...(config as Record<string, unknown>),
  };

  for (const [key, value] of Object.entries(env)) {
    if (!value) continue;

    const defaultValue = defaults[key];

    if (typeof value === "string") {
      if (typeof defaultValue === "boolean") {
        result[key] = readBooleanEnv(value, (result[key] as boolean) ?? (defaultValue as boolean));
      } else if (typeof defaultValue === "number") {
        if (Number.isInteger(defaultValue) && defaultValue > 0) {
          result[key] = readPositiveIntEnv(
            value,
            (result[key] as number) ?? (defaultValue as number),
          );
        } else {
          // Float — parse and preserve
          const raw = process.env[value]?.trim();
          if (raw) {
            const parsed = Number.parseFloat(raw);
            if (Number.isFinite(parsed)) {
              result[key] = parsed;
            }
          }
        }
      }
    } else {
      const raw = process.env[value.var]?.trim();
      if (raw) {
        const parsed = value.parse(raw, result[key]);
        if (parsed !== undefined) {
          result[key] = parsed;
        }
      }
    }
  }

  return result as T;
}

/**
 * The declarative PI_BLACKHOLE_* env-var map. Keys are UnifiedConfig field
 * names; values are the env var names (or parsers for special types).
 */
export const DECLARATIVE_ENV_OVERRIDES: Record<string, EnvOverride> = {
  // Booleans
  memory: "PI_BLACKHOLE_MEMORY",
  subagentMemory: {
    var: "PI_BLACKHOLE_SUBAGENT_MEMORY",
    parse: (raw: string) => normalizeSubagentMemoryMode(raw),
  },
  debug: "PI_BLACKHOLE_DEBUG",
  debugLog: "PI_BLACKHOLE_DEBUG_LOG",
  sessionFallback: "PI_BLACKHOLE_SESSION_FALLBACK",
  reflectionTimestamps: "PI_BLACKHOLE_REFLECTION_TIMESTAMPS",
  reflectionSupersedes: "PI_BLACKHOLE_REFLECTION_SUPERSEDES",
  observeOnShutdown: "PI_BLACKHOLE_OBSERVE_ON_SHUTDOWN",
  fullFoldAlways: "PI_BLACKHOLE_FULL_FOLD_ALWAYS",
  showPreCompactionMessage: "PI_BLACKHOLE_SHOW_PRE_COMPACTION_MESSAGE",
  statusBar: "PI_BLACKHOLE_STATUSBAR",
  showWorkerNotifications: "PI_BLACKHOLE_SHOW_WORKER_NOTIFICATIONS",
  // Positive integers
  compactAfterTokens: {
    // Parser (not the plain string form) so an UNSET var never re-injects the
    // 81000 default into derived mode: the string form falls back to the
    // DEFAULTS value when the env var is absent, resurrecting a deleted
    // compactAfterTokens. Only applied when the var is actually set.
    var: "PI_BLACKHOLE_COMPACT_AFTER_TOKENS",
    parse: (raw: string) => {
      const n = Number(raw);
      return Number.isInteger(n) && n > 0 ? n : undefined;
    },
  },
  // Float in (0, 1] — window-derived threshold ratio (issue #60)
  compactAfterRatio: {
    var: "PI_BLACKHOLE_COMPACT_AFTER_RATIO",
    parse: (raw: string) => {
      const n = Number.parseFloat(raw);
      return Number.isFinite(n) && n > 0 && n <= 1 ? n : undefined;
    },
  },
  // Positive integer — window headroom reserve (issue #60)
  compactReserveTokens: {
    var: "PI_BLACKHOLE_COMPACT_RESERVE_TOKENS",
    parse: (raw: string) => {
      const n = Number(raw);
      return Number.isInteger(n) && n > 0 ? n : undefined;
    },
  },
  // Non-empty string — preset-curve selection knob (spec §4). Names are user
  // data; an unknown name warns at resolution and falls back to the built-in
  // "default" curve.
  compactAfterPreset: {
    var: "PI_BLACKHOLE_COMPACT_AFTER_PRESET",
    parse: (raw: string) => {
      const trimmed = raw.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    },
  },
  retainedToolOutputMaxTokens: "PI_BLACKHOLE_RETAINED_TOOL_OUTPUT_MAX_TOKENS",
  recallResponseMaxChars: "PI_BLACKHOLE_RECALL_RESPONSE_MAX_CHARS",
  observeAfterTokens: "PI_BLACKHOLE_OBSERVE_AFTER_TOKENS",
  reflectAfterTokens: "PI_BLACKHOLE_REFLECT_AFTER_TOKENS",
  observationsPoolMaxTokens: "PI_BLACKHOLE_OBSERVATIONS_POOL_MAX_TOKENS",
  reflectionsPoolMaxTokens: {
    var: "PI_BLACKHOLE_REFLECTIONS_POOL_MAX_TOKENS",
    parse: (raw: string) => {
      const n = Number(raw);
      return Number.isInteger(n) && n >= 0 ? n : undefined;
    },
  },
  observationsPoolTargetTokens: "PI_BLACKHOLE_OBSERVATIONS_POOL_TARGET_TOKENS",
  reflectorInputMaxTokens: "PI_BLACKHOLE_REFLECTOR_INPUT_MAX_TOKENS",
  dropperInputMaxTokens: "PI_BLACKHOLE_DROPPER_INPUT_MAX_TOKENS",
  observerChunkMaxTokens: "PI_BLACKHOLE_OBSERVER_CHUNK_MAX_TOKENS",
  observerPreambleMaxTokens: "PI_BLACKHOLE_OBSERVER_PREAMBLE_MAX_TOKENS",
  agentMaxTurns: "PI_BLACKHOLE_AGENT_MAX_TURNS",
  // Non-negative integer (0 = disabled, unset = inherit pi default)
  providerIdleTimeoutMs: {
    var: "PI_BLACKHOLE_PROVIDER_IDLE_TIMEOUT_MS",
    parse: (raw: string) => {
      const n = Number(raw);
      return Number.isInteger(n) && n >= 0 ? n : undefined;
    },
  },
  // Non-negative integer up to Node's timer maximum (0 = disabled, unset =
  // no hard elapsed deadline)
  workerAttemptTimeoutMs: {
    var: "PI_BLACKHOLE_WORKER_ATTEMPT_TIMEOUT_MS",
    parse: (raw: string) => {
      const n = Number(raw);
      return Number.isInteger(n) && n >= 0 && n <= MAX_TIMER_DELAY_MS ? n : undefined;
    },
  },
  // Float in (0, 1]
  dropperPressureThreshold: {
    var: "PI_BLACKHOLE_DROPPER_PRESSURE_THRESHOLD",
    parse: (raw: string) => {
      const n = Number.parseFloat(raw);
      return Number.isFinite(n) && n > 0 && n <= 1 ? n : undefined;
    },
  },
  // Float in (0, 1]
  dropperPoolFullnessThreshold: {
    var: "PI_BLACKHOLE_DROPPER_POOL_FULLNESS_THRESHOLD",
    parse: (raw: string) => {
      const n = Number.parseFloat(raw);
      return Number.isFinite(n) && n > 0 && n <= 1 ? n : undefined;
    },
  },
  // Comma-separated provider skip list ("provider" or "provider:api")
  skipForProviders: {
    var: "PI_BLACKHOLE_SKIP_PROVIDERS",
    parse: (raw: string) =>
      raw
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length > 0),
  },
  // Enum overrides — custom parsers because canonical only auto-handles
  // booleans and positive integers.
  compaction: {
    var: "PI_BLACKHOLE_COMPACTION",
    parse: (raw: string) => {
      const trimmed = raw.trim().toLowerCase();
      return ["auto", "manual", "off"].includes(trimmed)
        ? (trimmed as "auto" | "manual" | "off")
        : undefined;
    },
  },
  compactionEngine: {
    var: "PI_BLACKHOLE_COMPACTION_ENGINE",
    parse: (raw: string) => {
      const trimmed = raw.trim().toLowerCase();
      return ["blackhole", "pi-default"].includes(trimmed)
        ? (trimmed as "blackhole" | "pi-default")
        : undefined;
    },
  },
  compactionSummaryMode: {
    var: "PI_BLACKHOLE_COMPACTION_SUMMARY_MODE",
    parse: (raw: string) => {
      const trimmed = raw.trim().toLowerCase();
      return ["default", "append"].includes(trimmed)
        ? (trimmed as "default" | "append")
        : undefined;
    },
  },
  midRunCompaction: {
    var: "PI_BLACKHOLE_MID_RUN_COMPACTION",
    parse: (raw: string) => {
      const trimmed = raw.trim().toLowerCase();
      return ["resume", "pause", "off"].includes(trimmed)
        ? (trimmed as "resume" | "pause" | "off")
        : undefined;
    },
  },
  // Prompt-cache retention preference for the memory workers; an unsupported
  // value leaves the file value (or pi's effective setting) in place.
  cacheRetention: {
    var: "PI_BLACKHOLE_CACHE_RETENTION",
    parse: (raw: string) => normalizeCacheRetention(raw),
  },
};
