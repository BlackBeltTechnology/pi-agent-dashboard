/**
 * Provider completion test — pure view logic: pill registers + precedence (#E28), per-row Test affordance
 * (#E29), the follow-a-running-test hook (#F6), and the result line.
 * See change: add-provider-completion-test (tasks 5.2, 5.8, 5.9, 5.10).
 */
import type { CompletionHealth, CompletionOutcome } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PROVIDER_AUTH_EVENT } from "../../../hooks/useProvidersReady.js";
import { derivePillView, pillWord } from "../ProviderHealthPill.js";
import { completionLine, formatAge, formatLatency, rowTestAffordance, type TestAffordanceRow } from "../provider-completion-view.js";
import { useFollowTesting } from "../useFollowTesting.js";

const completion = (outcome: CompletionOutcome, over: Partial<CompletionHealth> = {}): CompletionHealth => ({
  ok: outcome === "ok",
  outcome,
  provider: "p",
  testedAt: 1,
  ...over,
});

describe("#E28 health pill registers and precedence", () => {
  const words = {
    responds: pillWord(derivePillView({ completion: completion("ok", { model: "m", latencyMs: 5 }) })),
    testing: pillWord(derivePillView({ completionTesting: true })),
    waiting: pillWord(derivePillView({ completion: completion("pending") })),
    rateLimited: pillWord(derivePillView({ completion: completion("rate-limited", { status: 429 }) })),
    modelUnavailable: pillWord(derivePillView({ completion: completion("model-unavailable", { status: 404 }) })),
    notUsable: pillWord(derivePillView({ completion: completion("not-usable", { reason: "r" }) })),
    notTestable: pillWord(derivePillView({ completion: completion("not-testable", { reason: "r" }) })),
    rejected: pillWord(derivePillView({ completion: completion("auth-rejected", { status: 401 }) })),
    noAnswer: pillWord(derivePillView({ completion: completion("timeout") })),
    failed: pillWord(derivePillView({ completion: completion("failed") })),
    notTested: pillWord(derivePillView({})),
  };

  it("every outcome has its own word", () => {
    expect(words).toEqual({
      responds: "Responds",
      testing: "Testing…",
      waiting: "Waiting for models…",
      rateLimited: "Rate-limited",
      modelUnavailable: "Model unavailable",
      notUsable: "Not usable",
      notTestable: "Not testable here",
      rejected: "Key rejected · 401",
      noAnswer: "No answer",
      failed: "Failed",
      notTested: "Not tested",
    });
    expect(new Set(Object.values(words)).size).toBe(11);
  });

  it("a rejected key without a status carries no dangling separator", () => {
    expect(pillWord(derivePillView({ completion: completion("auth-rejected") }))).toBe("Key rejected");
  });

  it("a running test outranks the last result; the probe's own Test outranks both", () => {
    expect(pillWord(derivePillView({ completionTesting: true, completion: completion("ok") }))).toBe("Testing…");
    expect(pillWord(derivePillView({ testing: true, completionTesting: true }))).toBe("Testing...");
  });

  it("custom row: not-usable keeps the probe pill and puts the reason on the line", () => {
    const health = { ok: true, modelCount: 7, testedAt: 1 };
    const c = completion("not-usable", { reason: "This sign-in can't be used by the dashboard's model runtime." });
    expect(pillWord(derivePillView({ health, completion: c }))).toBe("Connected · 7 models");
    expect(completionLine(c, { fromServer: false, now: 2 })).toEqual({ kind: "warning", text: "This sign-in can't be used by the dashboard's model runtime." });
  });

  it("custom row: not-testable keeps the probe pill too", () => {
    const health = { ok: true, modelCount: 7, testedAt: 1 };
    expect(pillWord(derivePillView({ health, completion: completion("not-testable") }))).toBe("Connected · 7 models");
  });

  it("custom row: a finished completion result replaces the probe pill", () => {
    const health = { ok: true, modelCount: 7, testedAt: 1 };
    expect(pillWord(derivePillView({ health, completion: completion("ok") }))).toBe("Responds");
    expect(pillWord(derivePillView({ health, completion: completion("auth-rejected", { status: 401 }) }))).toBe("Key rejected · 401");
  });

  it("no completion keeps today's probe registers", () => {
    expect(pillWord(derivePillView({ health: { ok: false, status: 502, error: "x", testedAt: 1 } }))).toBe("502");
    expect(pillWord(derivePillView({ pending: true }))).toBe("Checking connection…");
  });

  it("a busy answer is not a result: it never replaces the pill", () => {
    expect(pillWord(derivePillView({ completion: completion("busy") }))).toBe("Not tested");
  });
});

describe("result line", () => {
  const NOW = 10 * 60_000;
  it("pass: model, latency and age; Environment rows add where it ran", () => {
    const c = completion("ok", { model: "claude-haiku-4-5", latencyMs: 820, testedAt: NOW - 2 * 60_000 });
    expect(completionLine(c, { fromServer: false, now: NOW })).toEqual({ kind: "ok", text: "claude-haiku-4-5 answered in 820 ms · 2 min ago" });
    expect(completionLine(c, { fromServer: true, now: NOW })).toEqual({
      kind: "ok",
      text: "claude-haiku-4-5 answered in 820 ms · 2 min ago · tested from the dashboard server",
    });
  });

  it("rate-limited is a warning sentence", () => {
    const line = completionLine(completion("rate-limited"), { fromServer: false, now: NOW });
    expect(line?.kind).toBe("warning");
  });

  it("not-testable says why in words; falls back when the server gave no reason", () => {
    expect(completionLine(completion("not-testable", { reason: "Amazon Bedrock cannot be tested from the dashboard." }), { fromServer: false, now: NOW })).toEqual({
      kind: "info",
      text: "Amazon Bedrock cannot be tested from the dashboard.",
    });
    expect(completionLine(completion("not-testable"), { fromServer: false, now: NOW })?.kind).toBe("info");
  });

  it("rejected key tells the user what to do and carries the scrubbed upstream error for Copy details", () => {
    const line = completionLine(completion("auth-rejected", { status: 401, error: "401 invalid_api_key" }), { fromServer: false, now: NOW });
    expect(line).toMatchObject({ kind: "error", details: "401 invalid_api_key" });
    expect(line && "text" in line ? line.text : "").toMatch(/Sign in again or replace the key with Edit/);
  });

  it("failures name the model where it helps", () => {
    const unavailable = completionLine(completion("model-unavailable", { model: "claude-opus-4-1" }), { fromServer: false, now: NOW });
    expect(unavailable && "text" in unavailable ? unavailable.text : "").toMatch(/claude-opus-4-1 .*Pick another model from ⋮/);
    expect(completionLine(completion("timeout", { model: "m" }), { fromServer: false, now: NOW })?.kind).toBe("error");
    expect(completionLine(completion("failed"), { fromServer: false, now: NOW })?.kind).toBe("error");
  });

  it("pending and no result: no line", () => {
    expect(completionLine(completion("pending"), { fromServer: false, now: NOW })).toBeNull();
    expect(completionLine(undefined, { fromServer: false, now: NOW })).toBeNull();
  });

  it("formats latency and age", () => {
    expect(formatLatency(820)).toBe("820 ms");
    expect(formatLatency(1430)).toBe("1.4 s");
    expect(formatAge(NOW - 5_000, NOW)).toBe("just now");
    expect(formatAge(NOW - 3 * 60_000, NOW)).toBe("3 min ago");
    expect(formatAge(NOW - 2 * 3_600_000 - 1, NOW)).toBe("2 h ago");
  });
});

describe("#E29 Test affordance per row", () => {
  const rows: Record<string, TestAffordanceRow> = {
    ambient: { source: "auth", id: "google-vertex", name: "Google Vertex", kind: "environment" },
    envVar: { source: "auth", id: "google", name: "Google Gemini (API Key)", kind: "environment", envVar: "GEMINI_API_KEY" },
    oauth: { source: "auth", id: "anthropic", name: "Anthropic (Claude Pro/Max)", kind: "subscription" },
    apiKey: { source: "auth", id: "openai-api", name: "OpenAI (API Key)", kind: "api-key" },
    copy: { source: "custom", id: "anthropic-work", name: "Anthropic · work" },
    custom: { source: "custom", id: "local-llm", name: "local-llm" },
  };

  it("ambient Environment row: no Test, 'Not testable here'", () => {
    expect(rowTestAffordance(rows.ambient)).toEqual({ test: false, label: "Not testable here" });
  });

  it.each([
    ["envVar", "auth", "google", "Test Google Gemini (API Key)"],
    ["oauth", "auth", "anthropic", "Test Anthropic (Claude Pro/Max)"],
    ["apiKey", "auth", "openai-api", "Test OpenAI (API Key)"],
    ["copy", "custom", "anthropic-work", "Test Anthropic · work"],
    ["custom", "custom", "local-llm", "Test local-llm"],
  ])("%s row: Test with source %s", (key, source, id, accessibleName) => {
    expect(rowTestAffordance(rows[key])).toEqual({ test: true, source, id, accessibleName });
  });
});

describe("#F6 rows follow a running test", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("re-reads every ~1.5 s, stops at 50 s, never announces a credential change", async () => {
    const onEvent = vi.fn();
    window.addEventListener(PROVIDER_AUTH_EVENT, onEvent);
    const reread = vi.fn(async () => {});
    const { result } = renderHook(() => useFollowTesting(true, reread));
    expect(result.current.gaveUp).toBe(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    const expected = Math.floor(50 / 1.5) + 1;
    expect(reread.mock.calls.length).toBeGreaterThanOrEqual(expected - 1);
    expect(reread.mock.calls.length).toBeLessThanOrEqual(expected + 1);
    expect(result.current.gaveUp).toBe(true);
    const settled = reread.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(reread.mock.calls.length).toBe(settled);
    expect(onEvent).not.toHaveBeenCalled();
    window.removeEventListener(PROVIDER_AUTH_EVENT, onEvent);
  });

  it("stops as soon as the reads stop reporting testing", async () => {
    const reread = vi.fn(async () => {});
    const { rerender, result } = renderHook(({ testing }) => useFollowTesting(testing, reread), { initialProps: { testing: true } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_100);
    });
    expect(reread).toHaveBeenCalledTimes(2);
    rerender({ testing: false });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(reread).toHaveBeenCalledTimes(2);
    expect(result.current.gaveUp).toBe(false);
  });

  it("does nothing while nothing is testing", async () => {
    const reread = vi.fn(async () => {});
    renderHook(() => useFollowTesting(false, reread));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(reread).not.toHaveBeenCalled();
  });

  it("a new test after giving up gets a fresh bound", async () => {
    const reread = vi.fn(async () => {});
    const { rerender, result } = renderHook(({ testing }) => useFollowTesting(testing, reread), { initialProps: { testing: true } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(55_000);
    });
    expect(result.current.gaveUp).toBe(true);
    rerender({ testing: false });
    expect(result.current.gaveUp).toBe(false);
    reread.mockClear();
    rerender({ testing: true });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_100);
    });
    expect(reread).toHaveBeenCalledTimes(2);
  });

  it("skips a tick while the previous read is still in flight", async () => {
    let release: () => void = () => {};
    const reread = vi.fn(() => new Promise<void>((resolve) => { release = resolve; }));
    renderHook(() => useFollowTesting(true, reread));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6_100);
    });
    expect(reread).toHaveBeenCalledTimes(1);
    release();
  });
});
