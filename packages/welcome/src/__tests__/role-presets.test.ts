import type { HomeStatusModelRow } from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";
import { describe, expect, it } from "vitest";
import { PRESET_IDS, resolvePreset } from "../../content/role-presets";
import { COST_BANDS, CUSTOM_ROLE_EXAMPLES, ROLE_HINTS, ROLE_NAMES, SIZE_CLASSES, sizeClassOf } from "../../content/roles";
import { applyRolePresetHandler } from "../../../roles-plugin/src/home-verb.js";
import { frameEnvelope } from "../sdk/protocol";

const model = (id: string, family: string, costIn: number, costOut: number, over: Partial<HomeStatusModelRow> = {}): HomeStatusModelRow => ({
  id,
  family,
  input: ["text", "image"],
  reasoning: true,
  contextWindow: 200_000,
  maxOutput: 32_000,
  costIn,
  costOut,
  ...over,
});

/** Two families; sizes by cost band: opus L, sonnet / gpt-5 / haiku M, gpt-5-mini / flash / haiku-3 S. */
const TABLE: HomeStatusModelRow[] = [
  model("anthropic/claude-opus", "anthropic", 15, 75),
  model("anthropic/claude-sonnet", "anthropic", 3, 15),
  model("anthropic/claude-haiku", "anthropic", 1, 5, { reasoning: false }),
  model("anthropic/claude-haiku-3", "anthropic", 0.25, 1.25, { reasoning: false, input: ["text"] }),
  model("openai/gpt-5", "openai", 1.25, 10),
  model("openai/gpt-5-mini", "openai", 0.25, 2),
  model("google/gemini-flash", "google", 0.3, 2.5),
];

const ANTHROPIC_ONLY = TABLE.filter((m) => m.family === "anthropic");
const familyOf = (ref: string | undefined, models = TABLE) => models.find((m) => ref?.startsWith(`${m.id}:`) || ref === m.id)?.family;

describe("size classes", () => {
  it("bands: S below the M floor, M up to the L floor, L from it", () => {
    expect(SIZE_CLASSES).toEqual(["L", "M", "S"]);
    expect(sizeClassOf(1, COST_BANDS.M.min - 0.01)).toBe("S");
    expect(sizeClassOf(1, COST_BANDS.M.min)).toBe("M");
    expect(sizeClassOf(1, COST_BANDS.L.min - 0.01)).toBe("M");
    expect(sizeClassOf(1, COST_BANDS.L.min)).toBe("L");
  });

  it("a model reporting no price is unclassified", () => {
    expect(sizeClassOf(0, 0)).toBeNull();
    expect(sizeClassOf(0, 0.5)).toBe("S");
  });
});

describe("role hints", () => {
  it("cover exactly the eight documented roles; cheap / default are not built in", () => {
    expect([...ROLE_NAMES]).toEqual(["planning", "coding", "review", "research", "fast", "naming", "compact", "vision"]);
    expect(Object.keys(ROLE_HINTS).sort()).toEqual([...ROLE_NAMES].sort());
    for (const example of CUSTOM_ROLE_EXAMPLES) expect(ROLE_NAMES).not.toContain(example);
  });

  it("only vision carries a hard requirement: image input", () => {
    const requiring = ROLE_NAMES.filter((r) => ROLE_HINTS[r].requiresInput);
    expect(requiring).toEqual(["vision"]);
    expect(ROLE_HINTS.vision.requiresInput).toBe("image");
  });
});

describe("resolvePreset", () => {
  it("Scenario: vision requires image input, in every preset", () => {
    // The only text-only model is the cheapest: it would win `vision` in Budget if the requirement were ignored.
    for (const preset of PRESET_IDS) {
      const r = resolvePreset(preset, TABLE);
      const pick = r.picks.vision;
      expect(pick, preset).toBeDefined();
      expect(TABLE.find((m) => m.id === pick?.model)?.input).toContain("image");
    }
  });

  it("leaves vision unresolved (and unassigned) when no model accepts images", () => {
    const textOnly = TABLE.map((m) => ({ ...m, input: ["text"] }));
    const r = resolvePreset("balanced", textOnly);
    expect(r.unresolved).toEqual(["vision"]);
    expect(r.roles).not.toHaveProperty("vision");
    expect(Object.keys(r.roles)).toHaveLength(ROLE_NAMES.length - 1);
  });

  it("Scenario: review uses another vendor than coding when two families are reachable", () => {
    for (const preset of PRESET_IDS) {
      const r = resolvePreset(preset, TABLE);
      expect(r.picks.coding && r.picks.review, preset).toBeTruthy();
      expect(r.picks.review?.family, preset).not.toBe(r.picks.coding?.family);
    }
    const balanced = resolvePreset("balanced", TABLE);
    expect(familyOf(balanced.roles.coding)).toBe("anthropic");
    expect(familyOf(balanced.roles.review)).not.toBe("anthropic");
  });

  it("falls back to the coding family for review when only one family is reachable", () => {
    const r = resolvePreset("balanced", ANTHROPIC_ONLY);
    expect(r.picks.review?.family).toBe("anthropic");
    expect(r.unresolved).toEqual([]);
  });

  it("Balanced follows the size hints with the thinking levels of the hints", () => {
    expect(resolvePreset("balanced", TABLE).roles).toEqual({
      planning: "anthropic/claude-opus:high",
      coding: "anthropic/claude-sonnet:medium",
      review: "openai/gpt-5:high",
      research: "anthropic/claude-sonnet:medium",
      fast: "anthropic/claude-haiku-3",
      naming: "anthropic/claude-haiku-3",
      compact: "anthropic/claude-haiku-3",
      vision: "anthropic/claude-sonnet:low",
    });
  });

  it("Quality reaches for the frontier model, Budget caps thinking and size", () => {
    const quality = resolvePreset("quality", TABLE);
    expect(quality.roles.coding).toBe("anthropic/claude-opus:medium");
    expect(quality.picks.vision?.size).toBe("L");
    const budget = resolvePreset("budget", TABLE);
    expect(budget.roles.planning).toBe("anthropic/claude-sonnet:medium");
    expect(budget.roles.vision).toBe("openai/gpt-5-mini:low");
    for (const pick of Object.values(budget.picks)) expect(pick?.size).not.toBe("L");
  });

  it("Budget never costs more per role than Quality", () => {
    const out = (id: string | undefined) => TABLE.find((m) => m.id === id)?.costOut ?? 0;
    const q = resolvePreset("quality", TABLE);
    const b = resolvePreset("budget", TABLE);
    for (const role of ROLE_NAMES) expect(out(b.picks[role]?.model), role).toBeLessThanOrEqual(out(q.picks[role]?.model));
  });

  it("adds a thinking suffix only for reasoning models, and none for level off", () => {
    const r = resolvePreset("balanced", TABLE);
    expect(r.picks.fast?.thinking).toBeNull();
    expect(r.roles.fast).not.toContain(":");
    const nonReasoning = TABLE.map((m) => ({ ...m, reasoning: false }));
    for (const ref of Object.values(resolvePreset("quality", nonReasoning).roles)) expect(ref).not.toContain(":");
  });

  it("is deterministic: input order and duplicates do not change the result", () => {
    const base = resolvePreset("balanced", TABLE);
    expect(resolvePreset("balanced", [...TABLE].reverse())).toEqual(base);
    expect(resolvePreset("balanced", [...TABLE, ...TABLE])).toEqual(base);
    const tie = [model("b/x", "f", 1, 10), model("a/x", "f", 1, 10)];
    expect(resolvePreset("balanced", tie).roles.coding).toBe("a/x:medium");
  });

  it("uses unpriced models only when no priced model is left", () => {
    const local = model("ollama/qwen", "qwen", 0, 0, { reasoning: false });
    expect(resolvePreset("balanced", [...TABLE, local]).roles.fast).toBe("anthropic/claude-haiku-3");
    const onlyLocal = resolvePreset("balanced", [local, model("ollama/llava", "llava", 0, 0, { reasoning: false })]);
    expect(onlyLocal.unresolved).toEqual([]);
    expect(onlyLocal.picks.coding?.size).toBeNull();
  });

  it("resolves nothing without models, and does not mutate its input", () => {
    const empty = resolvePreset("quality", []);
    expect(empty.roles).toEqual({});
    expect(empty.unresolved).toEqual([...ROLE_NAMES]);
    const frozen = Object.freeze([...TABLE]);
    expect(() => resolvePreset("quality", frozen)).not.toThrow();
  });

  it("Scenario: the proposal is a prefill payload the bridge accepts (nothing is saved by resolving)", () => {
    const { roles } = resolvePreset("balanced", TABLE);
    // The verb is plugin-owned (extract-roles-from-core D10): the roles plugin's handler validates it.
    const parsed = applyRolePresetHandler.validate(frameEnvelope({ type: "applyRolePreset", payload: { roles } }).payload);
    expect(parsed.ok).toBe(true);
  });
});
