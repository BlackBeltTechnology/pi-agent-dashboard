/**
 * Node-side persistence of the role slice of the agent's `providers.json`
 * (under `~/.pi/agent/`).
 *
 * Shared by the bridge extension (`@role` resolution, `list_roles` /
 * `update_roles`) and the roles plugin's bridge entry (the `roles:*` handlers),
 * so neither has to import the other. Reads are TOTAL (missing / malformed file
 * → empty config) and re-run on every call, so cross-session edits are visible
 * without a restart. Writes are atomic tmp+rename and preserve every unrelated
 * top-level key (`providers`, legacy `autonomousMode`, …).
 *
 * See change: decouple-roles-plugin-bridge-wiring (moved from the bridge's
 * role-manager; behaviour unchanged).
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DEFAULT_ROLE_NAMES, parseRoleConfig, type RoleConfig } from "./role-schema.js";

// Resolved lazily so HOME can be changed in tests.
function configPath(): string {
  return join(homedir(), ".pi", "agent", "providers.json");
}

function loadFullConfig(): Record<string, unknown> {
  const path = configPath();
  if (!existsSync(path)) return {};
  try {
    const parsed = JSON.parse(readFileSync(path, "utf-8"));
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch (err: any) {
    console.warn(`[dashboard] providers.json parse failed at ${path}: ${err?.message ?? String(err)}`);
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

/**
 * Overlay the default role names onto an assigned-roles map for DISPLAY.
 * Assigned values win; default names absent from `roles` appear with an
 * empty (unconfigured) value. Non-default assigned roles are preserved.
 */
export function overlayDefaultRoles(roles: Record<string, string>): Record<string, string> {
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
