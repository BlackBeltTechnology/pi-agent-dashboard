/**
 * roles-plugin · the ONE `@` alias resolver behind all three seams (bridge
 * `model:expand-alias` / `model:alias-defaults`, server
 * `host.registerAliasProvider`, browser alias registry).
 *
 * A COPY of the in-core resolver (`packages/extension/src/role-manager.ts`
 * `lookupRole` + the `@` fallback block of `provider-register.ts`
 * `resolveModelProbe`) with today's error strings verbatim. While the core
 * fallback exists (P2-P6) `__tests__/alias-resolver-parity.test.ts` pins both
 * copies to identical outputs over the parity corpus; P7 deletes the core copy.
 *
 * Pure over a role map (`RoleConfig.roles`): each seam supplies its own read
 * (bridge `loadRoleConfig`, server `readRoleConfigFromDisk`, browser feed), so
 * the module stays Node-builtin-free (client-bundled).
 * See change: extract-roles-from-core (design D1, D2, D3, D7; tasks 3.1-3.3).
 */
import type { AliasExpansion, AliasPurpose } from "@blackbelt-technology/pi-dashboard-shared/model-alias.js";
import { resolveModelRef } from "@blackbelt-technology/pi-dashboard-shared/role-schema.js";

/** The alias prefix the roles plugin owns. */
export const ROLE_ALIAS_PREFIX = "@";

export type RoleMap = Record<string, string>;

/**
 * Copy of core `lookupRole` over `roles`: the assignment string verbatim (incl.
 * its `:level`) or today's short not-configured `reason`. Like the original it
 * expects a BARE alias: a canonical `:level` ref of an assigned role throws
 * (core splits the level off before offering the alias).
 */
export function lookupRoleAlias(ref: string, roles: RoleMap): { literal?: string; reason?: string } {
  const roleName = ref.startsWith("@") ? ref.slice(1) : ref;
  if (!roleName) return { reason: "empty role name" };
  if (!resolveModelRef(`@${roleName}`, { roles }).unresolved) return { literal: roles[roleName]!.trim() };
  return { reason: `role '${roleName}' not configured yet` };
}

/**
 * Provider answer for one BARE alias `ref` (`AliasExpansion`): `{ literal }`, or
 * today's `model:resolve` error text (`error`) + the short `reason` + the role
 * map as `available.roles` diagnostics.
 */
export function expandRoleAlias(ref: string, roles: RoleMap): AliasExpansion {
  const roleName = ref.slice(1);
  if (!roleName) return { error: `Invalid role alias "${ref}": empty role name.`, reason: "empty role name" };
  const { literal, reason } = lookupRoleAlias(ref, roles);
  if (literal) return { literal };
  return {
    error: `Role "${ref}" is not assigned in ~/.pi/agent/providers.json#roles.`,
    reason,
    available: { roles },
  };
}

/** True when `name` has a non-blank assignment (the shared resolver's assigned-ness). */
function isAssigned(roles: RoleMap, name: string): boolean {
  const v = roles[name];
  return typeof v === "string" && v.trim() !== "";
}

/**
 * Default refs by purpose (design D7): `naming` → `["@naming","@fast"]`,
 * `brief` → `["@fast"]`, `completion-test` → every assigned role, `@fast`
 * first (today's completion-test order).
 */
export function roleAliasDefaultRefs(purpose: AliasPurpose, roles: RoleMap): string[] {
  if (purpose === "naming") return ["@naming", "@fast"];
  if (purpose === "brief") return ["@fast"];
  const names = Object.keys(roles).filter((n) => isAssigned(roles, n));
  const ordered = names.includes("fast") ? ["fast", ...names.filter((n) => n !== "fast")] : names;
  return ordered.map((n) => `@${n}`);
}
