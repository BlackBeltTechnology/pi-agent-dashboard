/**
 * roles-plugin · bridge — the `roles:*` pi.events handlers.
 *
 * Owns the `roles`, `rolePresets` and `activePreset` slice of the agent's
 * `providers.json` for the dashboard's Settings → Roles UI. Previously hosted in
 * the core bridge extension (`role-manager.ts`); moved here so core names no
 * roles event. Core `@role` resolution (`lookupRole`, `model:resolve`) stays in
 * core and works with this plugin disabled.
 *
 * Contract (spec: dashboard-roles-ownership):
 *   - Single source of truth on disk is the agent's `providers.json`.
 *   - Writes are atomic tmp+rename and preserve unrelated keys.
 *   - Handlers re-read the file on every event so cross-session updates are
 *     visible without restart.
 *
 * Event API (dashboard-owned): `roles:get-all`, `roles:set`, `roles:remove`,
 * `roles:preset-load`, `roles:preset-save`, `roles:preset-delete`. Each handler
 * mutates the probe object it receives (`data.success`, or the `roles:get-all`
 * payload) — the pi.events bus has no return value.
 *
 * See changes: add-agent-role-model-tools (design D11), add-custom-roles-ui
 * (roles:remove + builtinRoleNames payload), decouple-roles-plugin-bridge-wiring.
 */

import {
  loadRoleConfig,
  removeRoleFromSchema,
  saveRoleConfig,
} from "@blackbelt-technology/pi-dashboard-shared/role-config-store.js";
import { isValidRoleName } from "@blackbelt-technology/pi-dashboard-shared/role-name-validation.js";
import {
  DEFAULT_ROLE_NAMES,
  overlayRoles,
  type RoleConfig,
  type RolePreset,
} from "@blackbelt-technology/pi-dashboard-shared/role-schema.js";

export const ROLES_GET_ALL_CHANNEL = "roles:get-all";
export const ROLES_SET_CHANNEL = "roles:set";
export const ROLES_REMOVE_CHANNEL = "roles:remove";
export const ROLES_PRESET_LOAD_CHANNEL = "roles:preset-load";
export const ROLES_PRESET_SAVE_CHANNEL = "roles:preset-save";
export const ROLES_PRESET_DELETE_CHANNEL = "roles:preset-delete";

/** The slice of the pi event bus the handlers need. */
export interface RolesEventBus {
  on: (channel: string, handler: (data: any) => void) => unknown;
}

/**
 * Write `cfg` and record the outcome on the probe: a refused write (corrupt or
 * unreadable `providers.json`, change: extract-roles-from-core divergence 4)
 * sets `success: false` instead of escaping the bus handler.
 */
function persist(data: any, cfg: RoleConfig): void {
  try {
    saveRoleConfig(cfg);
    data.success = true;
  } catch {
    data.success = false;
  }
}

/** Register the six `roles:*` handlers on `events`. */
export function registerRoleEventHandlers(events: RolesEventBus): void {
  events.on(ROLES_GET_ALL_CHANNEL, (data: any) => {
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

  events.on(ROLES_SET_CHANNEL, (data: any) => {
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
      persist(data, cfg);
      return;
    }
    cfg.roles[role] = modelId;

    // If a preset is active, update its roles map in-place too.
    if (cfg.activePreset) {
      const preset = cfg.rolePresets.find((p) => p.name === cfg.activePreset);
      if (preset) preset.roles = { ...cfg.roles };
    }

    persist(data, cfg);
  });

  events.on(ROLES_PRESET_LOAD_CHANNEL, (data: any) => {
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
    persist(data, cfg);
  });

  events.on(ROLES_PRESET_SAVE_CHANNEL, (data: any) => {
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
    persist(data, cfg);
  });

  events.on(ROLES_REMOVE_CHANNEL, (data: any) => {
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
    persist(data, cfg);
  });

  events.on(ROLES_PRESET_DELETE_CHANNEL, (data: any) => {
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
    persist(data, cfg);
  });
}
