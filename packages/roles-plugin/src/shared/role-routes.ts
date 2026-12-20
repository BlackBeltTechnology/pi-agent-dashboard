/**
 * Paths of the roles plugin's REST routes, shared by the server entry
 * (`../server/role-write-routes.ts`) and the browser client (`../roles-api.ts` feed read, `../roles-write-api.ts` writes)
 * so neither hard-codes the other's literal. See change: extract-roles-from-core (D6).
 */
export const ROLES_API = "/api/plugins/roles";
/** POST `{ preset?, set: {role: model}, remove?: [role] }` — one Roles tab Save. */
export const ROLES_BATCH_ROUTE = `${ROLES_API}/batch`;
/** POST `{ action: "load" | "save-as" | "delete", name, fromPreset? }`. */
export const ROLES_PRESET_ROUTE = `${ROLES_API}/preset`;
/** POST `{ role }` — remove a custom role from the schema, the live map and every preset. */
export const ROLES_REMOVE_ROUTE = `${ROLES_API}/remove-role`;
/** GET → the `roles_list` frame of the config on disk (session-less initial load). */
export const ROLES_FEED_ROUTE = `${ROLES_API}/feed`;
