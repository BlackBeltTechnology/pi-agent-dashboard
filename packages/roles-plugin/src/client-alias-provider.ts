/**
 * roles-plugin · browser `@` alias provider for the runtime alias registry
 * (design D3). Answers through the same resolver copy as the bridge and the
 * server (`./shared/alias-resolver.ts`).
 *
 * Loading handshake: `list()` is `undefined` and every alias answers
 * `resolving` until the first snapshot — the initial `GET /api/roles` (live
 * group) or a `roles_list` frame, whichever comes first. After that every
 * `roles_list` frame (the plugin feed store, fed by the always-mounted
 * `RolesFeedListener`) replaces the snapshot and fires `subscribe`, so a role
 * or preset change reaches every registry consumer (#1358). A late initial GET
 * never overwrites a frame. `scope()` names the active NAMED preset (`null`
 * when the live group is active) so core can name it beside an unresolved
 * alias (Default model dangling notice; P5).
 * See change: extract-roles-from-core (task 3.3, 5.3).
 */
import type { AliasEntry, BrowserAliasProvider, ProviderAliasAnswer } from "@blackbelt-technology/dashboard-plugin-runtime";
import { expandRoleAlias, lookupRoleAlias, ROLE_ALIAS_PREFIX, type RoleMap } from "./shared/alias-resolver.js";
import { getRolesFeedState, subscribeRolesFeed } from "./useRolesFeed.js";

interface RolesSnapshot {
  roles: RoleMap;
  builtin: ReadonlySet<string>;
  /** Active named preset; null when the live group is active. */
  preset: string | null;
}

interface RolesApiBody {
  data?: Array<{
    preset: string | null;
    active?: boolean;
    roles?: Array<{ role: string; ref: string | null; builtin?: boolean }>;
  }>;
}

/** The live group of a `GET /api/roles` body as a role map + built-in names; undefined when malformed. */
function snapshotFromApi(body: RolesApiBody): RolesSnapshot | undefined {
  const live = Array.isArray(body?.data) ? body.data.find((g) => g.preset === null) : undefined;
  if (!live || !Array.isArray(live.roles)) return undefined;
  const roles: RoleMap = {};
  const builtin = new Set<string>();
  for (const row of live.roles) {
    roles[row.role] = row.ref ?? "";
    if (row.builtin) builtin.add(row.role);
  }
  const named = body.data?.find((g) => g.preset !== null && g.active);
  return { roles, builtin, preset: named?.preset ?? null };
}

export interface RoleBrowserAliasProvider extends BrowserAliasProvider {
  /** Initial `GET /api/roles`; resolves when done (failure keeps `resolving` until a frame). */
  load(fetchFn?: typeof fetch): Promise<void>;
}

export function createRoleBrowserAliasProvider(): RoleBrowserAliasProvider {
  let snap: RolesSnapshot | undefined;
  let fromFrame = false;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const l of listeners) l();
  };

  subscribeRolesFeed(() => {
    const { roles, builtinRoleNames, activePreset } = getRolesFeedState();
    if (!roles) return;
    snap = { roles, builtin: new Set(builtinRoleNames ?? []), preset: activePreset ?? null };
    fromFrame = true;
    notify();
  });

  return {
    prefix: ROLE_ALIAS_PREFIX,
    list(): AliasEntry[] | undefined {
      if (!snap) return undefined;
      const { roles, builtin } = snap;
      return Object.keys(roles).map((name) => {
        const { literal, reason } = lookupRoleAlias(`@${name}`, roles);
        return { name, ...(literal ? { literal } : { reason }), meta: { builtin: builtin.has(name) } };
      });
    },
    resolve(ref: string): ProviderAliasAnswer {
      if (!snap) return { state: "resolving" };
      const { literal, error, reason } = expandRoleAlias(ref, snap.roles);
      if (literal) return { state: "resolved", literal };
      return { state: "unresolved", reason, error };
    },
    scope() {
      return snap?.preset ?? null;
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    async load(fetchFn = fetch) {
      try {
        const res = await fetchFn("/api/roles");
        if (!res.ok) return;
        const next = snapshotFromApi((await res.json()) as RolesApiBody);
        if (!next || fromFrame) return;
        snap = next;
        notify();
      } catch {
        /* roles API unreachable: stay resolving until a roles_list frame */
      }
    },
  };
}
