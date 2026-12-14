/**
 * Bridge-side context-window resolver (pure function of one ctx).
 * See change: authoritative-context-window (test-plan #E1).
 */
import { describe, expect, it } from "vitest";
import { contextWindowField, resolveBridgeContextWindow } from "../context-window.js";

const model = (extra: Record<string, unknown> = {}) => ({ provider: "anthropic", id: "claude-opus-4", ...extra });

describe("resolveBridgeContextWindow", () => {
  it("E1: prefers getContextUsage().contextWindow", () => {
    const ctx = {
      model: model({ contextWindow: 128_000 }),
      getContextUsage: () => ({ contextWindow: 1_000_000 }),
      modelRegistry: { find: () => ({ contextWindow: 200_000 }) },
    };
    expect(resolveBridgeContextWindow(ctx)).toBe(1_000_000);
  });

  it("E1: a 0 usage window falls through to modelRegistry.find()", () => {
    const find = (p: string, id: string) => (p === "anthropic" && id === "claude-opus-4" ? { contextWindow: 200_000 } : undefined);
    const ctx = { model: model(), getContextUsage: () => ({ contextWindow: 0 }), modelRegistry: { find } };
    expect(resolveBridgeContextWindow(ctx)).toBe(200_000);
  });

  it("E1: nothing available → undefined", () => {
    expect(resolveBridgeContextWindow({})).toBeUndefined();
    expect(resolveBridgeContextWindow(undefined)).toBeUndefined();
    expect(resolveBridgeContextWindow({ model: model() })).toBeUndefined();
  });

  it("E1: getContextUsage throwing falls back to ctx.model.contextWindow", () => {
    const ctx = {
      model: model({ contextWindow: 128_000 }),
      getContextUsage: () => { throw new Error("stale ctx"); },
    };
    expect(resolveBridgeContextWindow(ctx)).toBe(128_000);
  });

  it.each([Number.NaN, -1, Number.POSITIVE_INFINITY])("E1: %s everywhere → undefined", (bad) => {
    const ctx = {
      model: model({ contextWindow: bad }),
      getContextUsage: () => ({ contextWindow: bad }),
      modelRegistry: { find: () => ({ contextWindow: bad }) },
    };
    expect(resolveBridgeContextWindow(ctx)).toBeUndefined();
  });

  it("contextWindowField omits the key when there is no valid window", () => {
    expect("contextWindow" in contextWindowField({}, "anthropic/claude-opus-4")).toBe(false);
    expect(contextWindowField({ model: model({ contextWindow: 400_000 }) }, "anthropic/claude-opus-4")).toEqual({ contextWindow: 400_000 });
    // no model → no window beside it
    expect(contextWindowField({ model: model({ contextWindow: 400_000 }) }, undefined)).toEqual({});
  });
});
