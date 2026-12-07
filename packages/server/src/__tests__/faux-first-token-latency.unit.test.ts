/**
 * Faux `first-token-latency` scenario: the reply resolves only after the
 * configured fixed delay (test-plan New infra for #P1).
 * See change: add-btw-side-thread (task 6.2).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FIRST_TOKEN_LATENCY_DEFAULT_MS,
  FIRST_TOKEN_LATENCY_TEXT,
  firstTokenLatencyMs,
  SCENARIOS,
} from "../../../../qa/fixtures/faux-scenarios.js";

describe("first-token-latency faux scenario", () => {
  const original = process.env.FAUX_FIRST_TOKEN_MS;
  afterEach(() => {
    vi.useRealTimers();
    if (original === undefined) delete process.env.FAUX_FIRST_TOKEN_MS;
    else process.env.FAUX_FIRST_TOKEN_MS = original;
  });

  it("reads the delay from FAUX_FIRST_TOKEN_MS with a default", () => {
    delete process.env.FAUX_FIRST_TOKEN_MS;
    expect(firstTokenLatencyMs()).toBe(FIRST_TOKEN_LATENCY_DEFAULT_MS);
    process.env.FAUX_FIRST_TOKEN_MS = "250";
    expect(firstTokenLatencyMs()).toBe(250);
    process.env.FAUX_FIRST_TOKEN_MS = "nope";
    expect(firstTokenLatencyMs()).toBe(FIRST_TOKEN_LATENCY_DEFAULT_MS);
  });

  it("first token arrives only after the configured delay", async () => {
    vi.useFakeTimers();
    process.env.FAUX_FIRST_TOKEN_MS = "400";
    const step = SCENARIOS["first-token-latency"].script[0] as (...a: unknown[]) => Promise<unknown>;
    let resolved: unknown;
    const p = step({ messages: [] }, {}, { callCount: 0 }, {}).then((m) => { resolved = m; });
    await vi.advanceTimersByTimeAsync(399);
    expect(resolved).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    await p;
    expect(JSON.stringify(resolved)).toContain(FIRST_TOKEN_LATENCY_TEXT);
  });
});
