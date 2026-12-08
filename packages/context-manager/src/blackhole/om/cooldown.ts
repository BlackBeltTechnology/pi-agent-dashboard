// Forked from pi-blackhole v0.5.20 src/om/cooldown.ts (MIT, © 2026 k0valik).
/**
 * Model cooldown persistence.
 *
 * When a model returns a retryable error (429, 5xx, timeout),
 * we record a cooldown so it won't be retried for the configured duration.
 * Cooldowns are persisted to `~/.pi/agent/pi-blackhole/pi-blackhole-cooldown.json`.
 */

/**
 * Cooldown persistence for retryable API errors.
 *
 * Created by pi-vcc-om. Records per-model cooldowns to disk so rate-limited
 * or down models are skipped until their cooldown window expires.
 *
 * Key design:
 * - isCooldownActive reads from disk every call (no in-memory cache needed).
 * - recordCooldown writes to disk synchronously.
 * - Cooldowns survive pi restarts via pi-blackhole/pi-blackhole-cooldown.json.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import type { OmModelConfig } from "../core/unified-config.js";
import { debugLog } from "./debug-log.js";
import type { CooldownCause } from "./retryable-error.js";

// ── Persistence ─────────────────────────────────────────────────────────────

const CONFIG_DIR = "pi-blackhole";
const COOLDOWN_FILE = "pi-blackhole-cooldown.json";

function cooldownPath(): string {
  return join(getAgentDir(), CONFIG_DIR, COOLDOWN_FILE);
}

export interface CooldownEntry {
  until: string; // ISO 8601 timestamp
  reason: string;
  stage: string; // "observer" | "reflector" | "dropper"
  /** Cause of the window that owns the current (longest) expiry. */
  cause?: CooldownCause;
}

type CooldownMap = Record<string, CooldownEntry>;

/** Provider/id key for cooldown lookup (trimmed + case-folded: a host may
 * return a differently-cased id from `find()` than the candidate declares). */
export function modelKey(model: { provider: string; id: string }): string {
  return `${model.provider.trim().toLowerCase()}/${model.id.trim().toLowerCase()}`;
}

// ── Load / save ─────────────────────────────────────────────────────────────

function readCooldownMap(): CooldownMap {
  const path = cooldownPath();
  if (!existsSync(path)) return {};
  try {
    const raw = JSON.parse(readFileSync(path, "utf-8")) as Record<string, CooldownEntry>;
    // Fold-on-read: files written before modelKey normalization keep
    // case-preserved (or padded) keys that would otherwise miss every lookup —
    // including still-active cooldowns — until rewritten.
    const map: CooldownMap = {};
    for (const [key, entry] of Object.entries(raw)) {
      if (entry) map[key.trim().toLowerCase()] = entry;
    }
    return map;
  } catch {
    return {};
  }
}

function writeCooldownMap(map: CooldownMap): boolean {
  try {
    const path = cooldownPath();
    const dir = dirname(path);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(path, `${JSON.stringify(map, null, 2)}\n`);
    return true;
  } catch {
    // Best-effort: cooldowns are advisory. Losing them means a rate-limited
    // model might be retried before its cooldown window expires — slightly
    // more API traffic, no data loss. This also prevents a process crash
    // on read-only filesystems.
    return false;
  }
}

// ── API ─────────────────────────────────────────────────────────────────────

/**
 * Check whether a model is currently cooled down.
 * Expired entries are cleaned up lazily.
 *
 * When cooldownHours is explicitly 0, cooldown is disabled — always returns false.
 */
export function isCooldownActive(model: OmModelConfig, now: Date = new Date()): boolean {
  return getCooldownEntry(model, now) !== undefined;
}

/**
 * Returns the active cooldown entry for a model, or undefined if not cooled down.
 * Expired entries are cleaned up lazily.
 */
export function getCooldownEntry(
  model: OmModelConfig,
  now: Date = new Date(),
): CooldownEntry | undefined {
  // cooldownHours === 0 means cooldown disabled
  if (model.cooldownHours === 0) return undefined;
  // Thinking-only modifiers carry no identity: inert, never cooled down.
  if (typeof model.provider !== "string" || typeof model.id !== "string") return undefined;

  const map = readCooldownMap();
  const key = modelKey({ provider: model.provider, id: model.id });
  const entry = map[key];
  if (!entry) return undefined;

  const until = new Date(entry.until);
  if (isNaN(until.getTime())) return undefined;

  if (now >= until) {
    // Expired — clean up
    delete map[key];
    writeCooldownMap(map);
    return undefined;
  }
  return entry;
}

/** Default short cooldown for network/overload/5xx failures. */
export const DEFAULT_TRANSIENT_COOLDOWN_MINUTES = 5;

/**
 * Duration a cause should persist for this model, or `undefined` when the
 * failure must stay in-cycle only. `cooldownHours: 0` disables all persisted
 * cooldowns, including the transient window.
 */
export function cooldownDurationMs(model: OmModelConfig, cause: CooldownCause): number | undefined {
  if (model.cooldownHours === 0) return undefined;
  if (cause === "provider_transient") {
    const minutes = model.cooldownMinutesTransient ?? DEFAULT_TRANSIENT_COOLDOWN_MINUTES;
    return minutes === 0 ? undefined : minutes * 60_000;
  }
  if (cause === "local_execution" || cause === "request_local" || cause === "content_refusal") {
    return undefined;
  }
  return (model.cooldownHours ?? 1) * 3_600_000;
}

/** Maximum persisted cooldown reason length (issue #80: HTML bodies bloated the log). */
export const COOLDOWN_REASON_MAX = 200;

/**
 * Reduce a raw error message to a short single-line status for the cooldown log.
 *
 * - Strips a trailing `{json}` API body (pre-existing behavior).
 * - Cuts an HTML error page (WAF block, proxy page) at the first HTML marker
 *   and keeps only the `HTTP <status>` prefix — the full page is never stored.
 * - Collapses whitespace and caps the result at COOLDOWN_REASON_MAX chars.
 *
 * Idempotent: safe to call on an already-sanitized reason.
 */
export function sanitizeCooldownReason(rawReason: string): string {
  let s = rawReason.replace(/\s*\{[\s\S]*?\}\s*$/, "").trim();

  const htmlStart = s.search(/<\s*(!doctype|html|head|body)/i);
  if (htmlStart !== -1) {
    const prefix = s.slice(0, htmlStart).trim();
    if (prefix) {
      s = prefix;
    } else {
      return httpStatusFrom(rawReason) ?? "HTTP error (HTML body omitted)";
    }
  } else if (/^\s*</.test(s) || /<[a-zA-Z][^>]*>/.test(s)) {
    const lt = s.indexOf("<");
    const prefix = lt > 0 ? s.slice(0, lt).trim() : "";
    if (prefix) {
      s = prefix;
    } else {
      return httpStatusFrom(rawReason) ?? "HTTP error (HTML body omitted)";
    }
  }
  if (/^\s*</.test(s)) {
    return httpStatusFrom(rawReason) ?? "HTTP error (HTML body omitted)";
  }

  s = s.replace(/\s+/g, " ").trim();
  if (!s) return httpStatusFrom(rawReason) ?? "unknown error";
  if (s.length > COOLDOWN_REASON_MAX) s = `${s.slice(0, COOLDOWN_REASON_MAX - 3).trimEnd()}...`;
  return s;
}

/** Extract `HTTP <code>[ phrase]` from a raw error, if a status code is present. */
function httpStatusFrom(text: string): string | undefined {
  const m = text.match(/HTTP\/?[\d.]*\s+(\d{3})(?:\s+([A-Za-z][A-Za-z'\- ]{0,40}))?/);
  if (m) {
    const phrase = m[2]?.trim();
    return phrase ? `HTTP ${m[1]} ${phrase}` : `HTTP ${m[1]}`;
  }
  const st = text.match(/\bstatus\s*:?\s*(\d{3})/i);
  if (st) return `HTTP ${st[1]}`;
  const code = text.match(/\b(400|401|402|403|404|407|408|409|422|425|429|500|502|503|504)\b/);
  if (code) return `HTTP ${code[1]}`;
  return undefined;
}

/**
 * Record a cooldown for a model after a cooldown-worthy error.
 *
 * The cause picks the duration: transient failures use
 * `cooldownMinutesTransient` (five minutes by default), while rate-limit,
 * configuration and unknown failures use `cooldownHours`. Non-persistent
 * causes and `cooldownHours: 0` are no-ops.
 *
 * An existing longer window is never shortened: a short transient failure
 * must not undo a rate-limit/configuration cooldown already in force.
 *
 * @param model   The model that failed.
 * @param reason  Human-readable error reason (e.g. "429 Too Many Requests").
 * @param stage   Which pipeline stage failed ("observer" | "reflector" | "dropper").
 */
export function recordCooldown(
  model: OmModelConfig,
  reason: string,
  stage: string,
  cause: CooldownCause = "unknown",
): void {
  // Thinking-only modifiers carry no identity: nothing to cool down.
  if (typeof model.provider !== "string" || typeof model.id !== "string") return;
  const durationMs = cooldownDurationMs(model, cause);
  if (durationMs === undefined) return;

  const key = modelKey({ provider: model.provider, id: model.id });
  const untilMs = Date.now() + durationMs;
  const map = readCooldownMap();
  const existing = map[key];
  const existingUntil = existing ? new Date(existing.until).getTime() : Number.NaN;
  if (Number.isFinite(existingUntil) && existingUntil >= untilMs) return;

  // Defense-in-depth (issue #80): callers pass a sanitized brief, but never
  // persist a raw HTML page even if one slips through.
  map[key] = {
    until: new Date(untilMs).toISOString(),
    reason: sanitizeCooldownReason(reason),
    stage,
    cause,
  };
  if (writeCooldownMap(map)) {
    debugLog("model.cooldown_write", {
      model: key,
      stage,
      // Keep the historical field name: existing debug-log consumers query it.
      causeClass: cause,
      reason: sanitizeCooldownReason(reason),
    });
  }
}

/**
 * Expire all cooldowns whose duration has passed.
 * Call on session_start or config reload to clean up.
 */
export function expireCooldowns(): void {
  const map = readCooldownMap();
  const now = new Date();
  let changed = false;
  for (const [key, entry] of Object.entries(map)) {
    const until = new Date(entry.until);
    if (isNaN(until.getTime()) || now >= until) {
      delete map[key];
      changed = true;
    }
  }
  if (changed) writeCooldownMap(map);
}

import {
  isCooldownWorthyError,
  isDeterministicError,
  isRetryableError,
} from "./retryable-error.js";

export { isCooldownWorthyError, isDeterministicError, isRetryableError };
