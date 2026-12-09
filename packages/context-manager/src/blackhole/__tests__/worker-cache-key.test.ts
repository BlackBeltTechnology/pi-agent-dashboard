// Forked from pi-blackhole v0.5.20 tests/worker-cache-key.test.ts (MIT, © 2026 k0valik).
/**
 * Worker prompt-cache keys — port of upstream pi-observational-memory #114.
 *
 * Every worker request hands its key to `streamSimple` as `sessionId`, which
 * pi-ai turns into OpenAI `prompt_cache_key` / Anthropic + OpenRouter
 * session-affinity headers. The key is scoped per stage (the three workers
 * build structurally different prompt prefixes) and per session (the scope in
 * which a stage's prefix repeats), stays within OpenAI's 64-character limit
 * without losing the session-distinguishing tail, and is absent when the
 * session has no id.
 */
import { describe, expect, test } from "vitest";

import { workerCacheKey } from "../om/worker-cache-key.js";

const SESSION_ID = "01a1cbb9-f19f-7030-8fba-1a7aced18b15";

describe("workerCacheKey", () => {
  test("scopes the session id by worker stage", () => {
    expect(workerCacheKey("observer", SESSION_ID)).toBe(`om:observer:${SESSION_ID}`);
    expect(workerCacheKey("reflector", SESSION_ID)).toBe(`om:reflector:${SESSION_ID}`);
    expect(workerCacheKey("dropper", SESSION_ID)).toBe(`om:dropper:${SESSION_ID}`);
  });

  test("is stable for the same stage and session", () => {
    expect(workerCacheKey("observer", "session-1")).toBe(workerCacheKey("observer", "session-1"));
  });

  test("returns undefined when there is no usable session id", () => {
    expect(workerCacheKey("observer", undefined)).toBeUndefined();
    expect(workerCacheKey("observer", "")).toBeUndefined();
    expect(workerCacheKey("observer", "   ")).toBeUndefined();
  });

  test("trims the session id", () => {
    expect(workerCacheKey("observer", "  session-1  ")).toBe("om:observer:session-1");
  });

  test("keeps short session ids readable instead of hashing them", () => {
    expect(workerCacheKey("dropper", "abc")).toBe("om:dropper:abc");
  });

  test("keeps a key that exactly fills OpenAI's 64-character limit readable", () => {
    const prefix = "om:dropper:";
    const exactly = "x".repeat(64 - prefix.length);

    expect(workerCacheKey("dropper", exactly)).toBe(prefix + exactly);
  });

  test("hashes an over-long session id instead of truncating its distinguishing tail", () => {
    const prefix = "om:reflector:";
    const overLong = "x".repeat(64 - prefix.length + 1);
    const key = workerCacheKey("reflector", overLong);

    if (key === undefined) throw new Error("expected a cache key");
    expect(key.length).toBeLessThanOrEqual(64);
    expect(key.startsWith(prefix)).toBe(true);
    expect(key).not.toBe(prefix + overLong);
  });

  test("keeps near-identical long session ids distinct", () => {
    const longA = `${"session-".repeat(20)}a`;
    const longB = `${"session-".repeat(20)}b`;
    const keyA = workerCacheKey("reflector", longA);
    const keyB = workerCacheKey("reflector", longB);

    if (keyA === undefined || keyB === undefined) throw new Error("expected cache keys");
    expect(keyA).not.toBe(keyB);
    expect(workerCacheKey("reflector", longA)).toBe(keyA);
  });

  test("is deterministic across over-long ids and stages", () => {
    const long = "s".repeat(200);

    expect(workerCacheKey("observer", long)).not.toBe(workerCacheKey("reflector", long));
    expect(workerCacheKey("observer", long)).toBe(workerCacheKey("observer", long));
  });
});
