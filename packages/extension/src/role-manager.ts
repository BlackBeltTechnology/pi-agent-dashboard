/**
 * Role Manager (bridge core)
 *
 * Core `@role` resolution against the `roles` slice of the agent's
 * `providers.json`: the single `lookupRole` accessor, the auto-naming resolver,
 * and the deprecated `role:resolve-model` alias. Independent of the roles
 * plugin — session spawn, `model:resolve`, `list_roles` / `update_roles` keep
 * working with the plugin disabled or absent.
 *
 * The `roles:*` event handlers that back the dashboard's Settings → Roles UI
 * (`roles:get-all`, `roles:set`, `roles:remove`, `roles:preset-*`) live in the
 * roles plugin's bridge entry. The disk I/O + schema mutators are shared via
 * `@blackbelt-technology/pi-dashboard-shared/role-config-store.js`.
 *
 * Contract (spec: dashboard-roles-ownership):
 *   - Single source of truth on disk is `~/.pi/agent/providers.json`.
 *   - Reads tolerate missing file / malformed JSON (return empty config).
 *   - Writes use atomic tmp+rename, preserve unrelated keys.
 *   - Lookups re-read the file on every call so cross-session updates are
 *     visible without restart.
 *
 * See change: decouple-roles-plugin-bridge-wiring.
 */

import {
  addRoleName,
  loadRoleConfig,
  overlayDefaultRoles,
  removeRoleFromSchema,
  saveRoleConfig,
} from "@blackbelt-technology/pi-dashboard-shared/role-config-store.js";
import {
  DEFAULT_ROLE_NAMES,
  effectiveRoleNames,
  overlayRoles,
  type RoleConfig,
  type RolePreset,
  resolveModelRef,
} from "@blackbelt-technology/pi-dashboard-shared/role-schema.js";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

// -- Types ----------------------------------------------------------------

export type { RoleConfig, RolePreset };
// The role-schema core (types, DEFAULT_ROLE_NAMES, effectiveRoleNames,
// overlayRoles, and the normalizer) lives in
// `@blackbelt-technology/pi-dashboard-shared/role-schema.js`, and the disk I/O
// + schema mutators in `.../role-config-store.js`. Re-exported here for the
// existing importers of this module.
export {
  addRoleName,
  DEFAULT_ROLE_NAMES,
  effectiveRoleNames,
  loadRoleConfig,
  overlayDefaultRoles,
  overlayRoles,
  removeRoleFromSchema,
  saveRoleConfig,
};

// -- Role lookup ----------------------------------------------------------

/**
 * Single role-slice accessor. Strips a leading `@`, re-reads disk (so callers
 * see cross-session edits without restart), and returns either the mapped
 * literal `"provider/modelId"` or a structured not-configured `reason`.
 *
 * The one source of truth for `@role` → literal resolution, consumed by
 * `model:resolve` (provider-register.ts), the deprecated `role:resolve-model`
 * alias, and the `list_roles`/`update_roles` tools — no fourth independent
 * reader. See change: add-agent-role-model-tools (design D10).
 */
export function lookupRole(ref: string): { literal?: string; reason?: string } {
  const roleName = ref.startsWith("@") ? ref.slice(1) : ref;
  if (!roleName) return { reason: "empty role name" };
  const cfg = loadRoleConfig();
  // Shared resolver decides assigned-ness; `literal` stays the assignment
  // string verbatim (incl. its `:level`) so model:resolve consumers see no
  // change. See change: add-role-aware-model-refs.
  if (!resolveModelRef(`@${roleName}`, cfg).unresolved) return { literal: cfg.roles[roleName]!.trim() };
  return { reason: `role '${roleName}' not configured yet` };
}

/** Look up the model literal assigned to `role`. Returns undefined if unset. */
export function getModelRole(role: string): string | undefined {
  return lookupRole(role).literal;
}

/**
 * Resolve the auto-naming model: `@naming` first, falling back to `@fast` so an
 * install that never assigned `naming` resolves EXACTLY as it did before the
 * role existed. `slot` names which role supplied the reference, so a stop error
 * can tell the operator which slot to change. When neither is configured the
 * reason names BOTH slots — naming only one would send the operator to a role
 * that is not the one in force. See change: fix-auto-naming-reasoning-model.
 */
export function resolveNamingModel(): { literal?: string; reason?: string; slot?: string } {
  const naming = lookupRole("@naming");
  if (naming.literal) return { literal: naming.literal, slot: "naming" };
  const fast = lookupRole("@fast");
  if (fast.literal) return { literal: fast.literal, slot: "fast" };
  return { reason: `${naming.reason ?? "role 'naming' unset"}; ${fast.reason ?? "role 'fast' unset"}` };
}

// -- Extension entry point ------------------------------------------------

/**
 * Register the deprecated `role:resolve-model` alias.
 *
 * Resolve `@role` aliases for the subagents harness. pi-dashboard-subagents
 * (>=0.2.0) emits `role:resolve-model` with probe `{ ref, resolved?,
 * available? }` and reads back `probe.resolved` (a literal "provider/modelId").
 * The bridge's own `model:resolve` handler (provider-register.ts) uses a
 * different probe shape, so the subagent spawn path never reached it — `@role`
 * model fields hard-failed. This adapter maps the role name to its assigned
 * model via the `roles` slice of providers.json.
 * DEPRECATED → model:resolve. Kept ONE release as an alias for legacy
 * subagents-harness builds that read `probe.resolved` (a literal string)
 * rather than `probe.model`. Delegates its `@role` → literal lookup to the
 * shared lookupRole() accessor; preserves its probe.resolved/available/
 * reason contract. Removed at next major.
 * See change: add-agent-role-model-tools (design D9).
 */
export function activate(pi: ExtensionAPI): void {
  pi.events.on("role:resolve-model", (probe: any) => {
    if (!probe || typeof probe.ref !== "string") return;
    const ref = probe.ref.trim();
    const roleName = ref.startsWith("@") ? ref.slice(1) : ref;
    if (!roleName) return;
    const cfg = loadRoleConfig();
    probe.available = cfg.roles;
    const { literal, reason } = lookupRole(ref);
    if (literal) {
      probe.resolved = literal;
    } else {
      // Shadow-disabled: role exists by name (default-seeded) or is unknown,
      // but has no assigned model. Signal a structured "not configured yet"
      // reason so the subagents harness surfaces an actionable spawn-time
      // error instead of an opaque resolution failure.
      probe.reason = reason;
    }
  });
}
