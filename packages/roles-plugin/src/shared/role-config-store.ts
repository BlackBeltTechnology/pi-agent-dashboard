/**
 * Node-side persistence of the role slice of the agent's `providers.json`
 * (under `~/.pi/agent/`).
 *
 * Used by the roles plugin's bridge entry (the `roles:*` handlers, the `@`
 * alias provider, the `list_roles` / `update_roles` tools); moved here from
 * `pi-dashboard-shared` with its hardening tests (change:
 * extract-roles-from-core, P7 — core no longer reads or writes roles). Reads are TOTAL (missing / malformed file
 * → empty config) and re-run on every call, so cross-session edits are visible
 * without a restart. Writes are atomic tmp+rename and preserve every unrelated
 * top-level key (`providers`, legacy `autonomousMode`, …).
 *
 * See change: decouple-roles-plugin-bridge-wiring (moved from the bridge's
 * role-manager; behaviour unchanged).
 *
 * Hardened in place (change: extract-roles-from-core, design D6, divergence 4):
 * a write REFUSES (throws) when the file is unreadable or not a JSON object
 * instead of rebuilding it from `{}` (which wiped `providers` credentials);
 * the write is tmp opened 0600 → fsync → rename → fsync(dir), so the live
 * file is 0600. Parse failures are logged with the path + a reason class only,
 * never the parser message (it can quote file content).
 */
import { closeSync, fchmodSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DEFAULT_ROLE_NAMES, parseRoleConfig, type RoleConfig } from "./role-schema.js";

// Resolved lazily so HOME can be changed in tests.
function configPath(): string {
  return join(homedir(), ".pi", "agent", "providers.json");
}

type FullConfigRead = { ok: true; data: Record<string, unknown> } | { ok: false; reason: string };

/** Checked read of the whole file. Missing → `{}`; unreadable / invalid JSON / non-object → `ok: false`. */
function readFullConfig(path: string): FullConfigRead {
  let text: string;
  try {
    text = readFileSync(path, "utf-8");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") return { ok: true, data: {} };
    return { ok: false, reason: `unreadable (${code ?? "error"})` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    return { ok: false, reason: "invalid JSON" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { ok: false, reason: "not a JSON object" };
  return { ok: true, data: parsed as Record<string, unknown> };
}

/** Tolerant read for the READ paths: any failure → `{}` (logged with path + reason only). */
function loadFullConfig(): Record<string, unknown> {
  const path = configPath();
  const read = readFullConfig(path);
  if (read.ok) return read.data;
  console.warn(`[dashboard] providers.json parse failed at ${path}: ${read.reason}`);
  return {};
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

/** Error text of a refused write: names no path and quotes no file content. */
export const CORRUPT_PROVIDERS_WRITE_ERROR =
  "providers.json is corrupt or unreadable; refusing to overwrite it (fix or restore the file first)";

/**
 * Set the role slice of a parsed `providers.json` document in place (the exact
 * key placement `saveRoleConfig` writes): `roles`, `rolePresets`,
 * `activePreset`, plus `roleNames` / `removedRoles` only when non-empty.
 * Every other key is left untouched.
 */
export function applyRoleSlice(full: Record<string, unknown>, roleConfig: RoleConfig): void {
  full.roles = roleConfig.roles;
  full.rolePresets = roleConfig.rolePresets;
  full.activePreset = roleConfig.activePreset;
  // Persist the editable schema markers when present; drop empty arrays so we
  // don't accrete empty keys on every write.
  if (roleConfig.roleNames && roleConfig.roleNames.length > 0) full.roleNames = roleConfig.roleNames;
  else delete full.roleNames;
  if (roleConfig.removedRoles && roleConfig.removedRoles.length > 0) full.removedRoles = roleConfig.removedRoles;
  else delete full.removedRoles;
}

/** Best-effort fsync of a path (directory fsync is not portable). */
function syncPath(path: string): void {
  let fd: number | undefined;
  try {
    fd = openSync(path, "r");
    fsyncSync(fd);
  } catch {
    /* durability is best-effort */
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** Durable atomic write: tmp opened 0600 (+fchmod) → write → fsync → rename → fsync(dir). */
function writeDurable(path: string, dir: string, text: string): void {
  const tmp = `${path}.tmp-${process.pid}-${Date.now()}`;
  const fd = openSync(tmp, "w", 0o600);
  try {
    try {
      fchmodSync(fd, 0o600);
    } catch {
      /* non-POSIX fs */
    }
    writeSync(fd, text, null, "utf-8");
    try {
      fsyncSync(fd);
    } catch {
      /* best-effort durability */
    }
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, path);
  syncPath(dir);
}

/**
 * Atomic write of the role slice of `providers.json`. Preserves every other
 * top-level key (notably `providers` — owned by provider-register.ts — and
 * `autonomousMode` — legacy; pi-flows 0.12+ ignores it, preserved like any
 * unknown key per `dashboard-roles-ownership`).
 *
 * Throws `CORRUPT_PROVIDERS_WRITE_ERROR` (file untouched) when the existing
 * file is unreadable or not a JSON object. The written file is mode 0600.
 */
export function saveRoleConfig(roleConfig: RoleConfig): void {
  const path = configPath();
  const dir = join(homedir(), ".pi", "agent");
  mkdirSync(dir, { recursive: true });
  const read = readFullConfig(path);
  if (!read.ok) {
    console.warn(`[dashboard] refused role write: ${path} is ${read.reason}`);
    throw new Error(CORRUPT_PROVIDERS_WRITE_ERROR);
  }
  const full = read.data;
  applyRoleSlice(full, roleConfig);
  writeDurable(path, dir, JSON.stringify(full, null, 2));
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
