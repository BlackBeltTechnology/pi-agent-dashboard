/**
 * memory-eval's OWN `providers.json#roles` reader + `@role` resolver (design
 * D11): an offline CLI with no dashboard runtime, so it cannot ask the roles
 * plugin; it must not import a plugin package either (boundary gate). A LOCAL
 * COPY of the resolver `judge.ts` used before (shared `parseRoleConfig` roles
 * slice + `resolveModelRef`), pinned by `__tests__/judge-role.golden.test.ts`.
 * Only the generic model-ref grammar comes from shared.
 * See change: extract-roles-from-core (task 4.3).
 */
import { parseModelRef, splitCanonicalLevel } from "@blackbelt-technology/pi-dashboard-shared/model-ref.js";

/** `raw.roles` entries whose value is a non-empty string, trimmed (anything else → `{}`). */
export function parseJudgeRoles(raw: unknown): Record<string, string> {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const roles: Record<string, string> = {};
  const src = obj.roles;
  if (src && typeof src === "object" && !Array.isArray(src)) {
    for (const [k, v] of Object.entries(src)) {
      if (typeof v === "string" && v.trim() !== "") roles[k] = v.trim();
    }
  }
  return roles;
}

export interface ResolvedJudgeRef {
  model?: string;
  provider?: string;
  level?: string;
  role?: string;
  unresolved?: string;
}

/** Resolve a judge ref against `roles`. Ref level > role-assignment level > none. TOTAL. */
export function resolveJudgeRef(ref: string, roles: Record<string, string>): ResolvedJudgeRef {
  const parsed = parseModelRef(ref);
  if (parsed.kind === "invalid") return { unresolved: parsed.reason };
  const concrete = (model: string, level: string | undefined): ResolvedJudgeRef => {
    const slash = model.indexOf("/");
    return { model, ...(slash > 0 ? { provider: model.slice(0, slash) } : {}), ...(level ? { level } : {}) };
  };
  if (parsed.kind === "direct") return concrete(parsed.model, parsed.level);
  const assigned = roles[parsed.role];
  if (typeof assigned !== "string" || assigned.trim() === "") {
    return { role: parsed.role, unresolved: `role '${parsed.role}' not configured yet` };
  }
  const { base, level } = splitCanonicalLevel(assigned.trim());
  return { role: parsed.role, ...concrete(base, parsed.level ?? level) };
}
