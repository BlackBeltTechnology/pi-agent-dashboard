/**
 * Role Manager Extension (Dashboard)
 *
 * Owns the `roles`, `rolePresets`, and `activePreset` keys of
 * `~/.pi/agent/providers.json`. Registers the `roles:*` event handlers
 * that back the dashboard's Settings → Roles UI. Previously hosted in
 * pi-flows; ownership relocated here per OpenSpec change
 * `adopt-model-resolve-handler-and-roles-ownership` (capabilities
 * `dashboard-roles-ownership` and `dashboard-model-resolution`).
 *
 * Contract (spec: dashboard-roles-ownership):
 *   - Single source of truth on disk is `~/.pi/agent/providers.json`.
 *   - Reads tolerate missing file / malformed JSON (return empty config).
 *   - Writes use atomic tmp+rename, preserve unrelated keys (notably
 *     `providers` and the legacy `autonomousMode`: pi-flows 0.12+ ignores that
 *     key; the dashboard preserves it like any unknown key).
 *   - Handlers re-read the file on every event so cross-session updates
 *     are visible without restart.
 *
 * Event API (dashboard-owned; the legacy `flow:` prefix was dropped — the
 * compatibility window expired and pi-flows has zero role code):
 *   roles:get-all
 *   roles:set
 *   roles:remove
 *   roles:preset-load
 *   roles:preset-save
 *   roles:preset-delete
 * See change: add-agent-role-model-tools (design D11).
 * See change: add-custom-roles-ui (roles:remove + builtinRoleNames payload).
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { isValidRoleName } from "@blackbelt-technology/pi-dashboard-shared/role-name-validation.js";
import {
  DEFAULT_ROLE_NAMES,
  effectiveRoleNames,
  overlayRoles,
  parseRoleConfig,
  type RoleConfig,
  type RolePreset,
  resolveModelRef,
} from "@blackbelt-technology/pi-dashboard-shared/role-schema.js";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

// -- Types ----------------------------------------------------------------

export type { RoleConfig, RolePreset };
// The role-schema core (types, DEFAULT_ROLE_NAMES, effectiveRoleNames,
// overlayRoles, and the normalizer) now lives in
// `@blackbelt-technology/pi-dashboard-shared/role-schema.js` so the bridge,
// the roles-plugin server route, and the plugin client derive one definition.
// Re-exported here for the existing importers of this module.
// See change: add-roles-read-api.
export { DEFAULT_ROLE_NAMES, effectiveRoleNames, overlayRoles };

// -- Config path ----------------------------------------------------------

// Resolved lazily so HOME can be changed in tests.
function configPath(): string {
  return join(homedir(), ".pi", "agent", "providers.json");
}

// -- Config I/O -----------------------------------------------------------

function loadFullConfig(): Record<string, unknown> {
  const path = configPath();
  if (!existsSync(path)) return {};
  try {
    const parsed = JSON.parse(readFileSync(path, "utf-8"));
    return parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : {};
  } catch (err: any) {
    console.warn(
      `[dashboard] providers.json parse failed at ${path}: ${err?.message ?? String(err)}`,
    );
    return {};
  }
}

/**
 * Read the role-relevant slice of `providers.json`. Tolerant of missing file
 * and malformed JSON; both produce `{ roles: {}, rolePresets: [], activePreset: null }`.
 *
 * Re-read on every call — handlers depend on this to see cross-session updates.
 */
export function loadRoleConfig(): RoleConfig {
  // File read stays here (per-side); normalization is delegated to the shared
  // total normalizer so every reader normalizes identically. See change:
  // add-roles-read-api (design D2a).
  return parseRoleConfig(loadFullConfig());
}

/**
 * Atomic write of the role slice of `providers.json`. Preserves every other
 * top-level key (notably `providers` — owned by provider-register.ts — and
 * `autonomousMode` — legacy; pi-flows 0.12+ ignores it, preserved like any
 * unknown key per `dashboard-roles-ownership`).
 */
export function saveRoleConfig(roleConfig: RoleConfig): void {
  const path = configPath();
  mkdirSync(join(homedir(), ".pi", "agent"), { recursive: true });
  const full = loadFullConfig();
  full.roles = roleConfig.roles;
  full.rolePresets = roleConfig.rolePresets;
  full.activePreset = roleConfig.activePreset;
  // Persist the editable schema markers when present; drop empty arrays so we
  // don't accrete empty keys on every write.
  if (roleConfig.roleNames && roleConfig.roleNames.length > 0) full.roleNames = roleConfig.roleNames;
  else delete full.roleNames;
  if (roleConfig.removedRoles && roleConfig.removedRoles.length > 0) full.removedRoles = roleConfig.removedRoles;
  else delete full.removedRoles;
  // Atomic tmp+rename so readers never observe a partial file.
  const tmp = `${path}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, JSON.stringify(full, null, 2));
  renameSync(tmp, path);
}

// -- Default roles --------------------------------------------------------

/**
 * Overlay the default role names onto an assigned-roles map for DISPLAY.
 * Assigned values win; default names absent from `roles` appear with an
 * empty (unconfigured) value. Non-default assigned roles are preserved.
 *
 * Used by `roles:get-all` so the Roles table is never an empty dead
 * end on a fresh install. NOT used by `role:resolve-model` (which reports
 * the raw assigned map as `probe.available`).
 */
export function overlayDefaultRoles(
  roles: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of DEFAULT_ROLE_NAMES) out[name] = "";
  return { ...out, ...roles };
}

/**
 * Register a role name in the editable schema. Clears any removal marker and
 * (for non-defaults) records it in `roleNames`. Mutates `cfg` in place; the
 * caller persists via saveRoleConfig. See change: add-agent-role-model-tools.
 */
export function addRoleName(cfg: RoleConfig, role: string): void {
  if (cfg.removedRoles) cfg.removedRoles = cfg.removedRoles.filter((r) => r !== role);
  const isDefault = (DEFAULT_ROLE_NAMES as readonly string[]).includes(role);
  if (!isDefault) {
    cfg.roleNames = cfg.roleNames ?? [];
    if (!cfg.roleNames.includes(role)) cfg.roleNames.push(role);
  }
}

/**
 * Purge a role from the schema, the active roles map, and EVERY preset, in a
 * single mutation. A removed DEFAULT gains a removal marker so the overlay
 * does not re-inject it. Mutates `cfg` in place; the caller persists atomically.
 * See change: add-agent-role-model-tools (design D6, task 3.3).
 */
export function removeRoleFromSchema(cfg: RoleConfig, role: string): void {
  delete cfg.roles[role];
  for (const p of cfg.rolePresets) delete p.roles[role];
  if (cfg.roleNames) cfg.roleNames = cfg.roleNames.filter((r) => r !== role);
  const isDefault = (DEFAULT_ROLE_NAMES as readonly string[]).includes(role);
  if (isDefault) {
    cfg.removedRoles = cfg.removedRoles ?? [];
    if (!cfg.removedRoles.includes(role)) cfg.removedRoles.push(role);
  }
}

// Persistence note (change: roles-standalone-defaults-and-local-install-detection):
// default role names are NOT auto-written to providers.json. The read-time
// overlay (`overlayDefaultRoles`) populates the Roles table without touching
// disk; a role reaches disk only when the user assigns a model via the
// existing `roles:set` handler. This avoids an uninvited write to the
// shared global providers.json on every session.

// -- In-memory cache ------------------------------------------------------
//
// Mirrors pi-flows' behaviour: a module-level snapshot of the current roles
// map populated at activate() and updated by `roles:set` /
// `roles:preset-load`. Used by `getModelRole(role)` for in-process callers
// (specifically `model:resolve` in provider-register.ts) that want to avoid
// a disk read in the hot path. The handlers themselves still re-read from
// disk per spec.

let currentRoles: Record<string, string> = {};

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
  currentRoles = cfg.roles;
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
 * Register the five `roles:*` event handlers. No `flow:`-prefixed alias is
 * retained — roles are 100% dashboard-owned and pi-flows has no role code.
 * Writes are atomic tmp+rename so any concurrent writer leaves the file in a
 * single consistent state (last writer wins). See change:
 * add-agent-role-model-tools (design D11).
 */
export function activate(pi: ExtensionAPI): void {
  const initial = loadRoleConfig();
  currentRoles = initial.roles;

  // Resolve `@role` aliases for the subagents harness. pi-dashboard-subagents
  // (>=0.2.0) emits `role:resolve-model` with probe `{ ref, resolved?,
  // available? }` and reads back `probe.resolved` (a literal
  // "provider/modelId"). The bridge's own `model:resolve` handler
  // (provider-register.ts) uses a different probe shape, so the subagent
  // spawn path never reached it — `@role` model fields hard-failed. This
  // adapter maps the role name to its assigned model via providers.json#roles.
  // DEPRECATED → model:resolve. Kept ONE release as an alias for legacy
  // subagents-harness builds that read `probe.resolved` (a literal string)
  // rather than `probe.model`. Delegates its `@role` → literal lookup to the
  // shared lookupRole() accessor; preserves its probe.resolved/available/
  // reason contract. Removed at next major.
  // See change: add-agent-role-model-tools (design D9).
  pi.events.on("role:resolve-model", (probe: any) => {
    if (!probe || typeof probe.ref !== "string") return;
    const ref = probe.ref.trim();
    const roleName = ref.startsWith("@") ? ref.slice(1) : ref;
    if (!roleName) return;
    const cfg = loadRoleConfig();
    currentRoles = cfg.roles;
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

  pi.events.on("roles:get-all", (data: any) => {
    const cfg = loadRoleConfig();
    // Overlay the EFFECTIVE role-name schema (defaults ∪ added − removed) so
    // the Roles table is never empty and tracks user edits. Assigned values
    // win; unassigned effective names appear with an empty value.
    data.roles = overlayRoles(cfg);
    data.presets = cfg.rolePresets;
    data.activePreset = cfg.activePreset;
    // Single source of truth for the built-in/custom split; the client
    // classifies roles off this instead of duplicating DEFAULT_ROLE_NAMES.
    // See change: add-custom-roles-ui (design D2).
    data.builtinRoleNames = [...DEFAULT_ROLE_NAMES];
  });

  pi.events.on("roles:set", (data: any) => {
    const { role, modelId, preset: targetPreset } = data ?? {};
    // Defense-in-depth: re-validate the role NAME syntactically (empty
    // `existing` → collision check skipped; assigning an existing role is
    // legitimate). Rejects reserved chars/whitespace before any disk write.
    // See change: add-custom-roles-ui (design D4, security-hardening).
    if (!role || !modelId || !isValidRoleName(role, []).ok) {
      data.success = false;
      return;
    }
    const cfg = loadRoleConfig();

    // Optional `preset` (settings-hotfix D3): a stored preset other than the
    // active one (read at write time) is written alone — live roles and
    // `activePreset` stay untouched. Unknown preset fails. Absent / active
    // preset keeps today's path below.
    if (targetPreset !== undefined && targetPreset !== cfg.activePreset) {
      const target = cfg.rolePresets.find((p) => p.name === targetPreset);
      if (!target) {
        data.success = false;
        return;
      }
      target.roles = { ...target.roles, [role]: modelId };
      saveRoleConfig(cfg);
      data.success = true;
      return;
    }
    cfg.roles[role] = modelId;

    // If a preset is active, update its roles map in-place too.
    if (cfg.activePreset) {
      const preset = cfg.rolePresets.find((p) => p.name === cfg.activePreset);
      if (preset) preset.roles = { ...cfg.roles };
    }

    saveRoleConfig(cfg);
    currentRoles = cfg.roles;
    data.success = true;
  });

  pi.events.on("roles:preset-load", (data: any) => {
    const { name } = data ?? {};
    if (!name) {
      data.success = false;
      return;
    }
    const cfg = loadRoleConfig();
    const preset = cfg.rolePresets.find((p) => p.name === name);
    if (!preset) {
      data.success = false;
      return;
    }
    // Wholesale replacement (spec scenario "load replaces roles wholesale").
    cfg.roles = { ...preset.roles };
    cfg.activePreset = name;
    saveRoleConfig(cfg);
    currentRoles = cfg.roles;
    data.success = true;
  });

  pi.events.on("roles:preset-save", (data: any) => {
    const { name, fromPreset } = data ?? {};
    if (!name) {
      data.success = false;
      return;
    }
    const cfg = loadRoleConfig();
    const idx = cfg.rolePresets.findIndex((p) => p.name === name);
    // `fromPreset` (settings-hotfix D3): copy that stored preset instead of
    // the live roles; unknown source or an existing name is refused.
    let source = cfg.roles;
    if (fromPreset !== undefined) {
      const from = cfg.rolePresets.find((p) => p.name === fromPreset);
      if (!from || idx >= 0) {
        data.success = false;
        return;
      }
      source = from.roles;
    }
    const preset: RolePreset = { name, roles: { ...source } };
    if (idx >= 0) cfg.rolePresets[idx] = preset;
    else cfg.rolePresets.push(preset);
    saveRoleConfig(cfg);
    data.success = true;
  });

  pi.events.on("roles:remove", (data: any) => {
    const { role } = data ?? {};
    // Re-validate syntactically (empty `existing` → syntax-only), then reject
    // built-ins server-side even though the UI never shows × on them (locked
    // decision: built-ins permanent). See change: add-custom-roles-ui (D3, D4).
    if (!role || !isValidRoleName(role, []).ok) {
      data.success = false;
      return;
    }
    if ((DEFAULT_ROLE_NAMES as readonly string[]).includes(role)) {
      data.success = false;
      return;
    }
    const cfg = loadRoleConfig();
    removeRoleFromSchema(cfg, role);
    saveRoleConfig(cfg);
    currentRoles = cfg.roles;
    data.success = true;
  });

  pi.events.on("roles:preset-delete", (data: any) => {
    const { name } = data ?? {};
    if (!name) {
      data.success = false;
      return;
    }
    const cfg = loadRoleConfig();
    const before = cfg.rolePresets.length;
    cfg.rolePresets = cfg.rolePresets.filter((p) => p.name !== name);
    if (cfg.rolePresets.length === before) {
      data.success = false;
      return;
    }
    if (cfg.activePreset === name) cfg.activePreset = null;
    saveRoleConfig(cfg);
    data.success = true;
  });
}
