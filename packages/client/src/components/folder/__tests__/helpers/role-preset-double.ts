/**
 * Test double of the roles plugin's `applyRolePreset` home-verb handler (core
 * tests cannot import the plugin). Mirrors its validation, prefill and
 * navigation; the prefill uses the plugin's mailbox slot
 * (`globalThis.__piRolesPrefill`, `roles-plugin/src/shared/roles-prefill.ts`).
 * Since P7 core has no `applyRolePreset` branch: the verb reaches only a
 * registered handler. The real handler is pinned by the roles plugin's
 * `home-verb.golden.test.tsx`. See change: extract-roles-from-core.
 */
import type { HomeVerbHandler } from "@blackbelt-technology/dashboard-plugin-runtime";

type Slotted = { __piRolesPrefill?: Record<string, string> };

/** Park `roles` in the plugin's mailbox slot. */
export function publishRolesPrefill(roles: Record<string, string>): void {
  (globalThis as Slotted).__piRolesPrefill = { ...roles };
}

/** Take (and clear) the plugin's mailbox slot; `null` when empty. */
export function takeRolesPrefill(): Record<string, string> | null {
  const g = globalThis as Slotted;
  const roles = g.__piRolesPrefill ?? null;
  delete g.__piRolesPrefill;
  return roles;
}

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const REF_RE = /^[^\s/]+\/\S+$/;

export function roleHandler(spy: (roles: Record<string, string>) => void = () => {}): HomeVerbHandler<Record<string, string>> {
  return {
    verb: "applyRolePreset",
    tiers: ["first-party"],
    validate(payload) {
      const roles = (payload as { roles?: unknown } | undefined)?.roles;
      if (typeof roles !== "object" || roles === null || Array.isArray(roles)) return { ok: false, reason: "bad-schema" };
      const entries = Object.entries(roles);
      if (entries.length === 0 || entries.length > 32) return { ok: false, reason: "bad-schema" };
      for (const [n, r] of entries) {
        if (!NAME_RE.test(n) || typeof r !== "string" || r.length > 200 || !REF_RE.test(r)) return { ok: false, reason: "bad-schema" };
      }
      return { ok: true, value: roles as Record<string, string> };
    },
    handle(roles, ctx) {
      spy(roles);
      publishRolesPrefill(roles);
      ctx.navigate("/settings/default-model");
    },
  };
}
