/**
 * Pure preset resolver for the Model roles chapter (design D10). Turns a starter preset
 * (Quality / Balanced / Budget) plus the `status.models` table into a role → model-ref map that
 * `applyRolePreset` PREFILLS into Settings ▸ Default model & roles (the user still saves).
 *
 * Rules, in order, per role:
 *  1. Hard requirement: drop models lacking it (`vision` ⇒ `input` includes `image`).
 *  2. `review` only: when a model was picked for `coding` and some eligible model has a DIFFERENT
 *     family, drop the same-family ones (a second opinion should come from another vendor). With a
 *     single family available the constraint cannot hold and is skipped.
 *  3. Size class from the cost band (`sizeClassOf`); the preset names the wanted class per role,
 *     falling back to the nearest class (`FALLBACK`). Unpriced models (no cost reported: local or
 *     subscription models) are used only when no priced model is left.
 *  4. Within a class: reasoning-capable first for `reasoning` roles, then the most expensive
 *     (most capable) model, or the cheapest when the wanted class is `S`, then the larger context
 *     window, then the id. Input order never matters: the result is deterministic.
 *  5. Thinking suffix `:level` only for `reasoning` models, capped by the preset.
 *
 * No I/O, no DOM, no clock. See change: add-welcome-tutorial (task 3.6).
 */
import type { HomeStatusModelRow } from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";
import {
  ROLE_HINTS,
  ROLE_NAMES,
  type RoleName,
  type SizeClass,
  sizeClassOf,
  THINKING_LEVELS,
  type ThinkingLevel,
} from "./roles";

export const PRESET_IDS = ["quality", "balanced", "budget"] as const;
export type PresetId = (typeof PRESET_IDS)[number];

/** Wanted size class per preset and role. Balanced = the per-role hints (`ROLE_HINTS[role].size`). */
const PRESET_SIZES: Readonly<Record<PresetId, Readonly<Record<RoleName, SizeClass>>>> = {
  quality: { planning: "L", coding: "L", review: "L", research: "L", fast: "M", naming: "S", compact: "M", vision: "L" },
  balanced: {
    planning: ROLE_HINTS.planning.size,
    coding: ROLE_HINTS.coding.size,
    review: ROLE_HINTS.review.size,
    research: ROLE_HINTS.research.size,
    fast: ROLE_HINTS.fast.size,
    naming: ROLE_HINTS.naming.size,
    compact: ROLE_HINTS.compact.size,
    vision: ROLE_HINTS.vision.size,
  },
  budget: { planning: "M", coding: "M", review: "M", research: "S", fast: "S", naming: "S", compact: "S", vision: "S" },
};

/** Highest thinking level a preset ever asks for. */
const PRESET_MAX_THINKING: Readonly<Record<PresetId, ThinkingLevel>> = { quality: "high", balanced: "high", budget: "medium" };

/** Class order tried when the wanted class has no eligible model: nearest first, cheaper before dearer on a tie. */
const FALLBACK: Readonly<Record<SizeClass, readonly SizeClass[]>> = { L: ["L", "M", "S"], M: ["M", "S", "L"], S: ["S", "M", "L"] };

interface RolePick {
  /** Role value to store: `provider/id` plus `:thinking` when it applies (the `applyRolePreset` payload entry). */
  ref: string;
  /** Model id (`provider/id`) without the thinking suffix. */
  model: string;
  family: string;
  /** `null` when the model reports no price. */
  size: SizeClass | null;
  /** `null` when no thinking level is set (non-reasoning model or level `off`). */
  thinking: ThinkingLevel | null;
}

export interface PresetResolution {
  preset: PresetId;
  /** Role → ref for every role that found a model: the `applyRolePreset` payload (empty when no model fits any role). */
  roles: Record<string, string>;
  picks: Partial<Record<RoleName, RolePick>>;
  /** Roles no model could serve (e.g. `vision` with no image-capable model). */
  unresolved: RoleName[];
}

const levelIndex = (l: ThinkingLevel): number => THINKING_LEVELS.indexOf(l);

function thinkingFor(role: RoleName, preset: PresetId, model: HomeStatusModelRow): ThinkingLevel | null {
  if (!model.reasoning) return null;
  const wanted = ROLE_HINTS[role].thinking;
  const cap = PRESET_MAX_THINKING[preset];
  const level = levelIndex(wanted) <= levelIndex(cap) ? wanted : cap;
  return level === "off" ? null : level;
}

function rank(role: RoleName, want: SizeClass, a: HomeStatusModelRow, b: HomeStatusModelRow): number {
  if (ROLE_HINTS[role].type === "reasoning" && a.reasoning !== b.reasoning) return a.reasoning ? -1 : 1;
  if (a.costOut !== b.costOut) return want === "S" ? a.costOut - b.costOut : b.costOut - a.costOut;
  if (a.contextWindow !== b.contextWindow) return b.contextWindow - a.contextWindow;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function pickModel(role: RoleName, preset: PresetId, pool: readonly HomeStatusModelRow[]): HomeStatusModelRow | undefined {
  const want = PRESET_SIZES[preset][role];
  const best = (rows: readonly HomeStatusModelRow[]) => [...rows].sort((a, b) => rank(role, want, a, b))[0];
  for (const cls of FALLBACK[want]) {
    const inClass = pool.filter((m) => sizeClassOf(m.costIn, m.costOut) === cls);
    if (inClass.length > 0) return best(inClass);
  }
  return best(pool.filter((m) => sizeClassOf(m.costIn, m.costOut) === null));
}

/** First occurrence of each id wins (after an id sort, so duplicates resolve the same way every time). */
function uniqueById(models: readonly HomeStatusModelRow[]): HomeStatusModelRow[] {
  const seen = new Set<string>();
  const out: HomeStatusModelRow[] = [];
  for (const m of [...models].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    out.push(m);
  }
  return out;
}

export function resolvePreset(preset: PresetId, models: readonly HomeStatusModelRow[]): PresetResolution {
  const all = uniqueById(models);
  const picks: Partial<Record<RoleName, RolePick>> = {};
  const roles: Record<string, string> = {};
  const unresolved: RoleName[] = [];

  for (const role of ROLE_NAMES) {
    const needs = ROLE_HINTS[role].requiresInput;
    let pool = needs ? all.filter((m) => m.input.includes(needs)) : all;
    const coding = picks.coding;
    if (role === "review" && coding) {
      const otherFamily = pool.filter((m) => m.family !== coding.family);
      if (otherFamily.length > 0) pool = otherFamily;
    }
    const model = pickModel(role, preset, pool);
    if (!model) {
      unresolved.push(role);
      continue;
    }
    const thinking = thinkingFor(role, preset, model);
    const ref = thinking ? `${model.id}:${thinking}` : model.id;
    picks[role] = { ref, model: model.id, family: model.family, size: sizeClassOf(model.costIn, model.costOut), thinking };
    roles[role] = ref;
  }
  return { preset, roles, picks, unresolved };
}
