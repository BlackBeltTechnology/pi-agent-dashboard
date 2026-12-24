/**
 * `list_models` text channel: compact columnar JSON, one model per line.
 * Pretty-printed rows cost ~400 B/model of agent context. `details` keeps full
 * rows. 16 KB below is our own size budget, not an external cap.
 */
import { describe, expect, it } from "vitest";
import { formatModelsResult, type ModelRow } from "../role-model-tools.js";

const row = (ref: string, extra: Partial<ModelRow> = {}): ModelRow => ({
  ref,
  provider: ref.slice(0, ref.indexOf("/")),
  id: ref.slice(ref.indexOf("/") + 1),
  reasoning: true,
  input: ["text", "image"],
  contextWindow: 272000,
  cost: { input: 2, output: 12, cacheRead: 0.2, cacheWrite: 2.5 },
  ...extra,
});

const asObjects = (text: string) => {
  const { columns, models } = JSON.parse(text);
  return models.map((r: unknown[]) => Object.fromEntries(columns.map((c: string, i: number) => [c, r[i]])));
};

describe("formatModelsResult", () => {
  it("emits valid JSON with one model per line and the envelope first", () => {
    const text = formatModelsResult({ models: [row("a/x"), row("b/y/z")], registryReady: true });
    expect(text.startsWith('{"registryReady":true,"columns":[')).toBe(true);
    expect(text.split("\n").filter((l) => l.startsWith("["))).toHaveLength(2);
    expect(asObjects(text)[1]).toEqual({
      ref: "b/y/z",
      contextWindow: 272000,
      reasoning: true,
      input: "text,image",
      costInput: 2,
      costOutput: 12,
      costCacheRead: 0.2,
      costCacheWrite: 2.5,
    });
  });

  it("adds custom, excludedReason and costTiers only when some row has them", () => {
    const tier = { inputTokensAbove: 272000, input: 4, output: 18, cacheRead: 0.4, cacheWrite: 5 };
    const text = formatModelsResult({
      models: [
        row("a/x", { excludedReason: null, cost: { input: 2, output: 12, tiers: [tier] } }),
        row("c/y", { custom: true, excludedReason: "no-credential", cost: undefined }),
      ],
      registryReady: true,
    });
    const [a, c] = asObjects(text);
    expect(a).toMatchObject({ excludedReason: null, custom: null, costTiers: [tier] });
    expect(c).toMatchObject({ excludedReason: "no-credential", custom: true, costInput: null, costTiers: null });
  });

  it("keeps reason and refreshErrors, and an empty models array", () => {
    const refreshErrors = [{ provider: "p", message: "boom" }];
    expect(JSON.parse(formatModelsResult({ models: [], registryReady: false, reason: "retry", refreshErrors }))).toEqual({
      registryReady: false,
      reason: "retry",
      refreshErrors,
      columns: [],
      models: [],
    });
  });

  it("fits a 120-model catalogue, a quarter of it tiered, under 16 KB", () => {
    const tiers = [{ inputTokensAbove: 272000, input: 4, output: 18, cacheRead: 0.4, cacheWrite: 5 }];
    const models = Array.from({ length: 120 }, (_, i) =>
      row(`openai-codex/some-model-${i}`, {
        cost: { input: 2, output: 12, cacheRead: 0.2, cacheWrite: 2.5, ...(i % 4 === 0 ? { tiers } : {}) },
      }),
    );
    expect(Buffer.byteLength(formatModelsResult({ models, registryReady: true }))).toBeLessThan(16384);
  });
});
