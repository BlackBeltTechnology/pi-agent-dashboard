/**
 * roles-plugin · browser client of the plugin's own REST routes
 * (`/api/plugins/roles/…`). Role writes need no live pi session: the server
 * writes `providers.json` itself and broadcasts the `roles_list` feed frame.
 *
 * Every write rejects with an `Error` whose message names the route and the
 * HTTP status (plus the server's `error` text), or the route and the network
 * error text — the Settings Save bar and the Roles section show it as is.
 * See change: extract-roles-from-core (design D6, task 6.3).
 */
import { ROLES_BATCH_ROUTE, ROLES_FEED_ROUTE, ROLES_PRESET_ROUTE, ROLES_REMOVE_ROUTE } from "./shared/role-routes.js";

/** One Roles tab Save (`preset` absent = the "Live roles" tab). */
export interface RoleBatchRequest {
  preset?: string;
  set: Record<string, string>;
  remove?: string[];
}

export type PresetActionRequest =
  | { action: "load"; name: string }
  | { action: "save-as"; name: string; fromPreset?: string }
  | { action: "delete"; name: string };

/** The `roles_list` frame fields the feed carries. */
export interface RolesFeedFrame {
  roles?: Record<string, string>;
  presets?: Array<{ name: string; roles: Record<string, string> }>;
  activePreset?: string | null;
  builtinRoleNames?: string[];
}

async function post(path: string, body: unknown): Promise<void> {
  let res: Response;
  try {
    res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch (err) {
    throw new Error(`${path}: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (res.ok) return;
  let detail = "";
  try {
    const parsed = (await res.json()) as { error?: unknown } | null;
    if (typeof parsed?.error === "string") detail = `: ${parsed.error}`;
  } catch {
    /* non-JSON error body */
  }
  throw new Error(`${path} → ${res.status}${detail}`);
}

export const postRoleBatch = (batch: RoleBatchRequest): Promise<void> => post(ROLES_BATCH_ROUTE, batch);
export const postPresetAction = (action: PresetActionRequest): Promise<void> => post(ROLES_PRESET_ROUTE, action);
export const postRemoveRole = (role: string): Promise<void> => post(ROLES_REMOVE_ROUTE, { role });

/** The feed snapshot from disk; `undefined` on any failure or a body without a `roles` map. */
export async function fetchRolesFeed(): Promise<RolesFeedFrame | undefined> {
  try {
    const res = await fetch(ROLES_FEED_ROUTE);
    if (!res.ok) return undefined;
    const body = (await res.json()) as RolesFeedFrame | null;
    return body && typeof body.roles === "object" && body.roles !== null ? body : undefined;
  } catch {
    return undefined;
  }
}
