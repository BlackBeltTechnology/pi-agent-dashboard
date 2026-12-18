/**
 * roles-plugin · server `@` alias provider (design D2), registered through
 * `host.registerAliasProvider`; core and other plugins read it via the
 * host-owned `model.aliases` facade. Same resolver copy as the bridge and the
 * browser (`../shared/alias-resolver.ts`), over providers.json read fresh on
 * every call (no cache), so a role change is seen at once.
 * See change: extract-roles-from-core (task 3.2).
 */
import type { ServerAliasProvider } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { readRoleConfigFromDisk } from "@blackbelt-technology/pi-dashboard-shared/role-config-disk.js";
import { expandRoleAlias, ROLE_ALIAS_PREFIX, type RoleMap, roleAliasDefaultRefs } from "../shared/alias-resolver.js";

export function createRoleServerAliasProvider(readRoles: () => RoleMap = () => readRoleConfigFromDisk().roles): ServerAliasProvider {
  return {
    prefix: ROLE_ALIAS_PREFIX,
    expand: (ref) => expandRoleAlias(ref, readRoles()),
    defaultRefs: (purpose) => roleAliasDefaultRefs(purpose, readRoles()),
  };
}
