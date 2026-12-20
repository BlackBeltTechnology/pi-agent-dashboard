/**
 * roles-plugin · browser read of the plugin's own feed route
 * (`GET /api/plugins/roles/feed`), used by the always-mounted feed listener.
 * The write helpers live in `./roles-write-api.ts` so they stay in the lazy
 * Roles section chunk, off the eager client entry.
 * See change: extract-roles-from-core (design D6, task 6.3).
 */
import { ROLES_FEED_ROUTE } from "./shared/role-routes.js";

/** The `roles_list` frame fields the feed carries. */
export interface RolesFeedFrame {
  roles?: Record<string, string>;
  presets?: Array<{ name: string; roles: Record<string, string> }>;
  activePreset?: string | null;
  builtinRoleNames?: string[];
}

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
