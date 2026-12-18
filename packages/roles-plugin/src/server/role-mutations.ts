/**
 * Pure request parsing + role-slice mutations behind the roles plugin's REST
 * write routes (`role-write-routes.ts`). Parsing is strict (unknown keys,
 * wrong types, invalid names, alias / bare-id model values → 400) and runs
 * BEFORE any file read; mutations run inside the host's `providersFile.update`
 * mutator and throw `RoleWriteError` (409) on a domain refusal, so a refused
 * request writes nothing. Mutation semantics are the bridge `roles:*`
 * handlers' (`../bridge/role-handlers.ts`), batched.
 *
 * See change: extract-roles-from-core (design D6).
 */
import { removeRoleFromSchema } from "@blackbelt-technology/pi-dashboard-shared/role-config-store.js";
import { isValidRoleName } from "@blackbelt-technology/pi-dashboard-shared/role-name-validation.js";
import { DEFAULT_ROLE_NAMES, type RoleConfig } from "@blackbelt-technology/pi-dashboard-shared/role-schema.js";

/** A refused write: 400 = invalid request, 409 = conflicts with the stored config. */
export class RoleWriteError extends Error {
  readonly status: 400 | 409;
  constructor(status: 400 | 409, message: string) {
    super(message);
    this.status = status;
  }
}

/** One Roles tab Save: assignments (`""` clears) + custom-role removals, applied atomically. */
export interface RoleBatch {
  preset?: string;
  set: Record<string, string>;
  remove: string[];
}

export type PresetAction =
  | { action: "load"; name: string }
  | { action: "save-as"; name: string; fromPreset?: string }
  | { action: "delete"; name: string };

const BUILTIN = new Set<string>(DEFAULT_ROLE_NAMES);
const MAX_NAME = 128;
const MAX_MODEL = 512;
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are exactly what is refused.
const FORBIDDEN_MODEL_CHARS = /[\s\u0000-\u001f\u007f]/;
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are exactly what is refused.
const FORBIDDEN_NAME_CHARS = /[\u0000-\u001f\u007f]/;

const bad = (message: string): RoleWriteError => new RoleWriteError(400, message);

function asObject(body: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw bad("request body must be a JSON object");
  const obj = body as Record<string, unknown>;
  const extra = Object.keys(obj).find((k) => !allowed.includes(k));
  if (extra !== undefined) throw bad("request body has an unknown field");
  return obj;
}

/** A role name: the role-name validator, untrimmed, bounded. */
function checkName(value: unknown, what: "role"): string {
  if (typeof value !== "string" || value.length > MAX_NAME || value !== value.trim() || !isValidRoleName(value, []).ok) {
    throw bad(`invalid ${what} name (letters, digits, - or _; must start with a letter or digit)`);
  }
  return value;
}

/**
 * A preset name. Today's bridge accepts any non-empty name (e.g. "My preset"),
 * so existing presets stay loadable/deletable: non-empty, untrimmed, bounded,
 * no control characters. Names only ever match stored keys — no path use.
 */
function checkPresetName(value: unknown): string {
  if (typeof value !== "string" || value === "" || value.length > MAX_NAME || value !== value.trim() || FORBIDDEN_NAME_CHARS.test(value)) {
    throw bad("invalid preset name");
  }
  return value;
}

/** `""` (clear) or a literal `provider/id[:level]`; alias refs and bare ids are refused. */
function checkModel(value: unknown): string {
  if (typeof value !== "string") throw bad("model value must be a string");
  if (value === "") return value;
  const slash = value.indexOf("/");
  if (
    value.length > MAX_MODEL ||
    FORBIDDEN_MODEL_CHARS.test(value) ||
    value.startsWith("@") ||
    slash <= 0 ||
    slash === value.length - 1
  ) {
    throw bad("model value must be a literal provider/id[:level] ref or empty");
  }
  return value;
}

function parseSet(set: unknown): Record<string, string> {
  if (!set || typeof set !== "object" || Array.isArray(set)) throw bad("`set` must be an object");
  const out: Record<string, string> = {};
  for (const [role, model] of Object.entries(set as Record<string, unknown>)) out[checkName(role, "role")] = checkModel(model);
  return out;
}

function parseRemove(remove: unknown, set: Record<string, string>): string[] {
  if (remove === undefined) return [];
  if (!Array.isArray(remove)) throw bad("`remove` must be an array");
  const out: string[] = [];
  for (const role of remove) {
    const name = checkName(role, "role");
    if (Object.hasOwn(set, name)) throw bad("a role cannot be both set and removed");
    if (!out.includes(name)) out.push(name);
  }
  return out;
}

export function parseBatch(body: unknown): RoleBatch {
  const obj = asObject(body, ["preset", "set", "remove"]);
  const set = parseSet(obj.set);
  const batch: RoleBatch = { set, remove: parseRemove(obj.remove, set) };
  if (obj.preset !== undefined) batch.preset = checkPresetName(obj.preset);
  if (Object.keys(batch.set).length === 0 && batch.remove.length === 0) throw bad("empty batch");
  return batch;
}

export function parsePresetAction(body: unknown): PresetAction {
  const obj = asObject(body, ["action", "name", "fromPreset"]);
  const name = checkPresetName(obj.name);
  if (obj.action === "save-as") {
    return obj.fromPreset === undefined ? { action: "save-as", name } : { action: "save-as", name, fromPreset: checkPresetName(obj.fromPreset) };
  }
  if (obj.fromPreset !== undefined) throw bad("`fromPreset` is only valid for save-as");
  if (obj.action === "load" || obj.action === "delete") return { action: obj.action, name };
  throw bad("`action` must be load, save-as or delete");
}

export function parseRemoveRole(body: unknown): string {
  return checkName(asObject(body, ["role"]).role, "role");
}

function setIn(map: Record<string, string>, role: string, model: string): void {
  if (model === "") delete map[role];
  else map[role] = model;
}

function removeCustomRole(cfg: RoleConfig, role: string): void {
  if (BUILTIN.has(role)) throw new RoleWriteError(409, "built-in roles cannot be removed");
  removeRoleFromSchema(cfg, role);
}

/**
 * Apply one tab's batch. `preset` absent or equal to `activePreset` (read now)
 * → the live map, mirrored into the active preset; another stored preset →
 * that preset only; unknown preset → 409. Removals purge every preset.
 */
export function applyBatch(cfg: RoleConfig, batch: RoleBatch): void {
  if (batch.preset !== undefined && batch.preset !== cfg.activePreset) {
    const target = cfg.rolePresets.find((p) => p.name === batch.preset);
    if (!target) throw new RoleWriteError(409, "unknown preset");
    const roles = { ...target.roles };
    for (const [role, model] of Object.entries(batch.set)) setIn(roles, role, model);
    target.roles = roles;
  } else if (Object.keys(batch.set).length > 0) {
    for (const [role, model] of Object.entries(batch.set)) setIn(cfg.roles, role, model);
    const active = cfg.activePreset ? cfg.rolePresets.find((p) => p.name === cfg.activePreset) : undefined;
    if (active) active.roles = { ...cfg.roles };
  }
  for (const role of batch.remove) removeCustomRole(cfg, role);
}

export function applyPresetAction(cfg: RoleConfig, a: PresetAction): void {
  const idx = cfg.rolePresets.findIndex((p) => p.name === a.name);
  if (a.action === "load") {
    if (idx < 0) throw new RoleWriteError(409, "unknown preset");
    cfg.roles = { ...cfg.rolePresets[idx].roles };
    cfg.activePreset = a.name;
    return;
  }
  if (a.action === "delete") {
    if (idx < 0) throw new RoleWriteError(409, "unknown preset");
    cfg.rolePresets.splice(idx, 1);
    if (cfg.activePreset === a.name) cfg.activePreset = null;
    return;
  }
  let source = cfg.roles;
  if (a.fromPreset !== undefined) {
    const from = cfg.rolePresets.find((p) => p.name === a.fromPreset);
    if (!from) throw new RoleWriteError(409, "unknown preset");
    if (idx >= 0) throw new RoleWriteError(409, "a preset with that name already exists");
    source = from.roles;
  }
  const preset = { name: a.name, roles: { ...source } };
  if (idx >= 0) cfg.rolePresets[idx] = preset;
  else cfg.rolePresets.push(preset);
}

export function applyRemoveRole(cfg: RoleConfig, role: string): void {
  removeCustomRole(cfg, role);
}
