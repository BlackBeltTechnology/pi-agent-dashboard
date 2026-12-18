/**
 * roles-plugin · `applyRolePreset` home-verb handler (design D10). The host's
 * home bridge looks it up per message (`getHomeVerbHandler`), enforces
 * `tiers` (first-party only) and `validate`, then calls `handle`.
 *
 * Copies today's core behaviour verbatim: the payload schema of
 * `shared/home-bridge.ts` `parseApplyRolePreset`, and the prefill hand-off of
 * `shared/roles-prefill.ts` (same global slot + event, so the roles editor
 * takes the preset as UNSAVED picks), then navigates to the Default model
 * page. Nothing is saved here. See change: extract-roles-from-core (task 3.4).
 */
import type { HomeVerbHandler, HomeVerbValidation } from "@blackbelt-technology/dashboard-plugin-runtime";

/** Same slot + event as `shared/roles-prefill.ts` (the roles editor consumes them). */
const ROLES_PREFILL_EVENT = "pi:roles-prefill";
const PREFILL_SLOT = "__piRolesPrefill";

const ROLE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const ROLE_REF_RE = /^[^\s/]+\/\S+$/;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const MAX_ROLES = 32;
const MAX_REF_LENGTH = 200;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function validateRolePreset(payload: unknown): HomeVerbValidation<Record<string, string>> {
  const bad = { ok: false, reason: "bad-schema" } as const;
  if (!isRecord(payload) || !isRecord(payload.roles)) return bad;
  const entries = Object.entries(payload.roles);
  if (entries.length === 0 || entries.length > MAX_ROLES) return bad;
  const roles: Record<string, string> = {};
  for (const [name, ref] of entries) {
    if (!ROLE_NAME_RE.test(name) || typeof ref !== "string") return bad;
    if (ref.length > MAX_REF_LENGTH || !ROLE_REF_RE.test(ref) || CONTROL_CHARS.test(ref)) return bad;
    roles[name] = ref;
  }
  return { ok: true, value: roles };
}

function publishRolesPrefill(roles: Record<string, string>): void {
  (globalThis as Record<string, unknown>)[PREFILL_SLOT] = { ...roles };
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent(ROLES_PREFILL_EVENT));
  }
}

export const applyRolePresetHandler: HomeVerbHandler<Record<string, string>> = {
  verb: "applyRolePreset",
  tiers: ["first-party"],
  validate: validateRolePreset,
  handle(roles, ctx) {
    publishRolesPrefill(roles);
    ctx.navigate("/settings/default-model");
  },
};
