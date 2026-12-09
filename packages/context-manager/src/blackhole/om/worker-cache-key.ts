// Forked from pi-blackhole v0.5.20 src/om/worker-cache-key.ts (MIT, © 2026 k0valik).
/**
 * Provider-neutral prompt-cache key for a memory worker run.
 *
 * Memory workers call `streamSimple` directly, so `sessionId` is their only
 * cache/routing input. pi-ai maps it to OpenAI `prompt_cache_key` (OpenAI,
 * Responses, Codex, Azure, Mistral) and to session-affinity headers on
 * Anthropic/OpenRouter-style adapters — without it, each worker request starts
 * with no hint that the stage's byte-identical system prompt was seen before.
 *
 * The key is scoped per stage because observer, reflector and dropper build
 * structurally different prompt prefixes, and per session because that is the
 * scope in which one stage's prefix repeats. Attribution headers (OpenCode
 * `x-opencode-session`) keep using the raw session id: stages pre-merge them
 * via `withProviderAttributionHeaders`, which wins over the derived value.
 *
 * Ported from pi-observational-memory #114.
 */
import { createHash } from "node:crypto";

export type WorkerCacheStage = "observer" | "reflector" | "dropper";

/**
 * OpenAI's `prompt_cache_key` limit. pi-ai truncates longer keys from the tail
 * (`clampOpenAIPromptCacheKey`), which would drop the part distinguishing one
 * session from another, so keys that would overflow are hashed instead.
 */
const MAX_CACHE_KEY_LENGTH = 64;

/**
 * Cache key for one worker stage in one session.
 *
 * Callers already resolve the session id behind the stage's stale-context
 * guard (`getSessionId` may throw after a session replacement), so this never
 * needs to touch the context itself. `undefined` preserves the previous
 * behavior of sending no key at all. The 64-character check uses JS string
 * length, which counts UTF-16 units: for surrogate pairs it can only
 * over-estimate, so the result is always within pi-ai's code-point limit.
 */
export function workerCacheKey(
  stage: WorkerCacheStage,
  sessionId: string | undefined,
): string | undefined {
  const trimmed = sessionId?.trim();
  if (!trimmed) return undefined;
  const prefix = `om:${stage}:`;
  if (prefix.length + trimmed.length <= MAX_CACHE_KEY_LENGTH) return prefix + trimmed;
  const digest = createHash("sha256").update(trimmed).digest("hex");
  return prefix + digest.slice(0, MAX_CACHE_KEY_LENGTH - prefix.length);
}
