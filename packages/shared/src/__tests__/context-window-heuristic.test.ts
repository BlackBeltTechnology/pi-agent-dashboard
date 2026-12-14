/**
 * Shared last-resort context-window heuristic.
 * See change: authoritative-context-window (test-plan #E10).
 */
import { describe, expect, it } from "vitest";
import { inferContextWindow } from "../context-window-heuristic.js";

describe("inferContextWindow", () => {
  it.each([
    ["anthropic/claude-opus-4", 200_000],
    ["claude-sonnet-4", 200_000],
    ["deepseek/deepseek-chat", 128_000],
    ["openai/gpt-4o", 128_000],
    ["google/gemini-2.5-pro", 1_000_000],
    ["o3-mini", 200_000],
    [undefined, 200_000],
  ])("E10: %s → %s", (model, expected) => {
    expect(inferContextWindow(model)).toBe(expected);
  });

  it("E10: a provider segment never triggers a model rule", () => {
    // Provider names that would match a rule if the whole string were scanned.
    expect(inferContextWindow("gemini-proxy/custom-model")).toBe(200_000);
    expect(inferContextWindow("deepseek-hub/custom-model")).toBe(200_000);
    expect(inferContextWindow("gpt-4-gateway/custom-model")).toBe(200_000);
  });
});
