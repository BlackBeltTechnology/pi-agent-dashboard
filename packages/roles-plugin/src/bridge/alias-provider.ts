/**
 * roles-plugin · bridge `@` alias provider on the session bus (design D1, D7).
 *
 * Answers, in the SYNCHRONOUS part of each handler (pi's bus emits
 * synchronously and core reads the probe right after `emit`):
 *   - `model:alias-providers` — pushes `@` (presence; core's P2-P6 fallback gate);
 *   - `model:expand-alias` — `{ literal }` or today's `{ error, reason, available }`
 *     for a bare `@name`, from the shared resolver copy over providers.json read
 *     fresh on every call (no cache); never overwrites an answered probe;
 *   - `model:alias-defaults` — the refs for `purpose`, unless already set.
 *
 * Registered synchronously at bridge-entry activation, so the listener exists
 * before any `session_start` handler runs. See change: extract-roles-from-core
 * (tasks 3.1, 3.5).
 */
import {
  type AliasDefaultsProbe,
  type AliasProvidersProbe,
  type ExpandAliasProbe,
  MODEL_ALIAS_DEFAULTS,
  MODEL_ALIAS_PROVIDERS,
  MODEL_EXPAND_ALIAS,
} from "@blackbelt-technology/pi-dashboard-shared/model-alias.js";
import { loadRoleConfig } from "@blackbelt-technology/pi-dashboard-shared/role-config-store.js";
import { expandRoleAlias, ROLE_ALIAS_PREFIX, roleAliasDefaultRefs } from "../shared/alias-resolver.js";

interface AliasBus {
  on: (channel: string, handler: (data: any) => void) => unknown;
}

export function registerRoleAliasProvider(events: AliasBus): void {
  events.on(MODEL_ALIAS_PROVIDERS, (data: AliasProvidersProbe | undefined) => {
    if (Array.isArray(data?.prefixes)) data.prefixes.push(ROLE_ALIAS_PREFIX);
  });
  events.on(MODEL_EXPAND_ALIAS, (data: ExpandAliasProbe | undefined) => {
    if (!data || typeof data.ref !== "string" || !data.ref.startsWith(ROLE_ALIAS_PREFIX)) return;
    if (data.literal !== undefined || data.error !== undefined) return;
    Object.assign(data, expandRoleAlias(data.ref, loadRoleConfig().roles));
  });
  events.on(MODEL_ALIAS_DEFAULTS, (data: AliasDefaultsProbe | undefined) => {
    if (!data || data.refs !== undefined) return;
    data.refs = roleAliasDefaultRefs(data.purpose, loadRoleConfig().roles);
  });
}
