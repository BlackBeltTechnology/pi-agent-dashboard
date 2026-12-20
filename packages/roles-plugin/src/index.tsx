/**
 * Dashboard built-ins plugin — client entry barrel.
 *
 * Re-exports every component referenced by the plugin manifest's
 * `claims[]` array. Each export name MUST match the `component` field
 * exactly so the vite-plugin's named-import generator can find it.
 *
 * Client-plugin init: evaluating this entry registers the browser `@` alias
 * provider (initial `GET /api/roles`, live `roles_list` frames) and the
 * `applyRolePreset` home-verb handler, synchronously and before any frame.
 * See change: extract-roles-from-core (tasks 3.3, 3.4).
 *
 * See change: fix-pi-flows-end-to-end (Group 5).
 */
import { registerAliasProvider, registerHomeVerbHandler } from "@blackbelt-technology/dashboard-plugin-runtime";
import { createRoleBrowserAliasProvider, type RoleBrowserAliasProvider } from "./client-alias-provider.js";
import { applyRolePresetHandler } from "./home-verb.js";

export { catalog } from "./i18n.js";

/** Manifest id (`pi-dashboard-plugin.id`): the owner of the registrations. */
const ROLES_PLUGIN_ID = "roles";

let provider: RoleBrowserAliasProvider | undefined;

/** Register the alias provider + home-verb handler once and start the initial roles read. Idempotent. */
export function initRolesClient(): RoleBrowserAliasProvider {
  if (provider) return provider;
  provider = createRoleBrowserAliasProvider();
  registerAliasProvider(ROLES_PLUGIN_ID, provider);
  registerHomeVerbHandler(ROLES_PLUGIN_ID, applyRolePresetHandler);
  if (typeof fetch === "function") void provider.load();
  return provider;
}

initRolesClient();
