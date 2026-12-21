/**
 * Model-roles chapter content model (design D10): size classes, cost bands and the per-role hints.
 * Data only; the preset resolver lives in `role-presets.ts`. User-visible text is NOT here: each
 * role / class / type has catalog keys (`roles.role.<name>.purpose`, `roles.size.<class>.*`,
 * `roles.type.<type>`), so the three languages stay in `src/i18n`.
 *
 * Roles are free-form names in the dashboard (`DEFAULT_ROLE_NAMES` in `packages/roles-plugin/src/shared/role-schema.ts`
 * seeds `planning coding compact fast vision research naming`); `review` is the role the
 * `CodeReviewer` agent asks for. `cheap` / `default` are NOT roles (nothing references them): the
 * chapter shows them only as examples of adding a custom role.
 *
 * See change: add-welcome-tutorial (task 3.6).
 */

export const SIZE_CLASSES = ["L", "M", "S"] as const;
export type SizeClass = (typeof SIZE_CLASSES)[number];

/**
 * Cost bands in USD per million OUTPUT tokens (`status.models[].costOut`): `S` below `M.min`, `M`
 * from `M.min` up to `L.min`, `L` from `L.min`. Approximate by design: prices move, so the bands
 * live here, in one place, not in the resolver.
 */
export const COST_BANDS = { M: { min: 4 }, L: { min: 20 } } as const;

/** Size class of a model priced `costOut` USD / 1M output tokens; `null` when the model reports no price at all. */
export function sizeClassOf(costIn: number, costOut: number): SizeClass | null {
  if (costIn <= 0 && costOut <= 0) return null;
  if (costOut >= COST_BANDS.L.min) return "L";
  if (costOut >= COST_BANDS.M.min) return "M";
  return "S";
}

/** The eight roles the chapter documents, in display order. */
export const ROLE_NAMES = ["planning", "coding", "review", "research", "fast", "naming", "compact", "vision"] as const;
export type RoleName = (typeof ROLE_NAMES)[number];

export const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high"] as const;
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];

const MODEL_TYPES = ["reasoning", "code", "longContext", "fast", "general", "multimodal"] as const;
type ModelType = (typeof MODEL_TYPES)[number];

export interface RoleHint {
  /** Recommended kind of model. */
  type: ModelType;
  /** Recommended size class (what the Balanced preset aims for). */
  size: SizeClass;
  /** Recommended thinking level. */
  thinking: ThinkingLevel;
  /** Hard requirement: a model lacking it can never be assigned this role. */
  requiresInput?: "image";
}

export const ROLE_HINTS: Readonly<Record<RoleName, RoleHint>> = {
  planning: { type: "reasoning", size: "L", thinking: "high" },
  coding: { type: "code", size: "M", thinking: "medium" },
  review: { type: "reasoning", size: "L", thinking: "high" },
  research: { type: "longContext", size: "M", thinking: "medium" },
  fast: { type: "fast", size: "S", thinking: "off" },
  naming: { type: "fast", size: "S", thinking: "off" },
  compact: { type: "general", size: "S", thinking: "off" },
  vision: { type: "multimodal", size: "M", thinking: "low", requiresInput: "image" },
};

/** Free-form role names the chapter offers as examples of a CUSTOM role (never as built-ins). */
export const CUSTOM_ROLE_EXAMPLES = ["cheap", "default"] as const;
