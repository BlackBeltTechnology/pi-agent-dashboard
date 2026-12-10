/**
 * skill-search-settings · shared validation (client + server).
 *
 * The write body is `{enabled?, pinned?, hint?}` and nothing else: `enabled` and `hint` are booleans, `pinned`
 * is at most 50 unique pi skill names (1-64 chars of lowercase letters, digits and `-`, no leading/trailing or
 * double hyphen). Errors are keyed to their field with lowercase machine codes.
 *
 * See change: add-context-manager-skill-search (tasks 9.2, 9.7).
 */

export const MAX_PINNED = 50;
export const MAX_NAME_LENGTH = 64;

/** The context manager's built-in pinned list (`packages/context-manager/src/config.ts` DEFAULT_PINNED; a test pins that they agree). */
export const DEFAULT_PINNED: readonly string[] = ["plan-proposal", "ship-it", "ship-change", "doubt-driven-review", "scenario-design", "review-code", "systematic-debugging", "pi-dashboard", "browser"];

export interface SkillsBody {
  enabled?: boolean;
  pinned?: string[];
  hint?: boolean;
}

export interface FieldError {
  key: string;
  error: string;
}

/** pi's skill name rules; undefined when valid, else a machine code naming the broken rule. */
export function skillNameProblem(name: string): string | undefined {
  if (name.length === 0) return "empty";
  if (name.length > MAX_NAME_LENGTH) return "too_long";
  if (!/^[a-z0-9-]+$/.test(name)) return "invalid_characters";
  if (name.startsWith("-") || name.endsWith("-")) return "edge_hyphen";
  if (name.includes("--")) return "double_hyphen";
  return undefined;
}

const KEYS = new Set(["enabled", "pinned", "hint"]);

export function validateBody(body: unknown): { ok: true; value: SkillsBody } | { ok: false; errors: FieldError[] } {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return { ok: false, errors: [{ key: "", error: "not_an_object" }] };
  const raw = body as Record<string, unknown>;
  const errors: FieldError[] = [];
  for (const key of Object.keys(raw)) if (!KEYS.has(key)) errors.push({ key, error: "unknown_key" });
  for (const key of ["enabled", "hint"] as const) if (raw[key] !== undefined && typeof raw[key] !== "boolean") errors.push({ key, error: "not_boolean" });
  if (raw.pinned !== undefined) {
    const pinned = raw.pinned;
    if (!Array.isArray(pinned) || !pinned.every((p) => typeof p === "string")) errors.push({ key: "pinned", error: "not_string_array" });
    else if (pinned.length > MAX_PINNED) errors.push({ key: "pinned", error: "too_many" });
    else {
      const bad = pinned.map(skillNameProblem).find((p) => p !== undefined);
      if (bad) errors.push({ key: "pinned", error: bad });
      else if (new Set(pinned).size !== pinned.length) errors.push({ key: "pinned", error: "duplicate" });
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  const value: SkillsBody = {};
  if (raw.enabled !== undefined) value.enabled = raw.enabled as boolean;
  if (raw.pinned !== undefined) value.pinned = raw.pinned as string[];
  if (raw.hint !== undefined) value.hint = raw.hint as boolean;
  return { ok: true, value };
}
