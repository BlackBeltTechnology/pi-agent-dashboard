/**
 * roles-plugin · bridge entry (runs inside every pi session as a pi extension).
 *
 * Owns the bridge side of the Roles feature: registers the `roles:*` pi.events
 * handlers (`role-handlers.ts`) and pushes the global role map to the server as
 * a `roles_list` plugin message (`dashboard:plugin-message`) when the session
 * is ready. The dashboard's role WS verbs are deleted (P7, D6): Settings writes
 * go over this plugin's REST routes, whose watcher broadcasts `roles_list`.
 * See change: decouple-roles-plugin-bridge-wiring, extract-roles-from-core.
 *
 * Answers the generic delegation-guidance probe (`DELEGATION_GUIDANCE_CHANNEL`)
 * with ONE bullet telling the model to call `list_roles` to discover the
 * available roles and to prefer `model: "@<role>"` over literal model ids.
 * Lists no roles itself (no cap, no stale list); added only when the resolver's
 * `roles:get-all` probe reports at least one assigned role. See change:
 * roles-discovery-via-list-roles.
 *
 * Registers the agent tools `list_roles` / `update_roles` (`./role-tools.ts`)
 * — core registers only `list_models`, so with this plugin off a session has
 * no role tools. The tools read the session registry captured at
 * `session_start` (`ctx.modelRegistry`, as core's `cachedModelRegistry`).
 * See change: extract-roles-from-core (P7).
 *
 * Answers the generic alias seams (`model:alias-providers`,
 * `model:expand-alias`, `model:alias-defaults`) for `@` refs through the shared
 * resolver copy (`./alias-provider.ts`). See change: extract-roles-from-core.
 *
 * Names no tool: the bridge that owns the delegation tool (subagents) emits the
 * probe and attaches the bullets. With the roles plugin off there is no
 * guidance; with no delegation bridge nothing attaches it. See change:
 * add-plugin-bridge-contributions (D12/D13), externalize-flows-and-subagents (C7).
 */
import {
  DASHBOARD_SESSION_READY_CHANNEL,
  DELEGATION_GUIDANCE_CHANNEL,
  type DelegationGuidanceProbe,
  registerDashboardNativeCommand,
} from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/bridge-seams.js";
import { registerRoleAliasProvider } from "./alias-provider.js";
import { registerRoleTools } from "./role-tools.js";
import { ROLES_GET_ALL_CHANNEL, registerRoleEventHandlers } from "./role-handlers.js";

export { ROLES_GET_ALL_CHANNEL };
/** Manifest id of this plugin — the `pluginId` of its `plugin_pi_message` frames. */
export const ROLES_PLUGIN_ID = "roles";
/** `plugin_pi_message` type carrying the global role map to the plugin server. */
export const ROLES_LIST_MESSAGE = "roles_list";
/** `provider/model` with an optional `:level` suffix; no whitespace. */
const MODEL_REF_RE = /^[^\s/]+\/\S+$/;
/** Build the guideline bullet from a raw role map; undefined when nothing assignable. */
export function buildRoleGuideline(roles: unknown): string | undefined {
  if (!roles || typeof roles !== "object") return undefined;
  const hasAssigned = Object.values(roles as Record<string, unknown>).some(
    (v) => typeof v === "string" && MODEL_REF_RE.test(v.trim()),
  );
  if (!hasAssigned) return undefined;
  return (
    `When delegating to a subagent, prefer a role ref \`model: "@<role>"\` over a literal model id ` +
    `so the user's role assignments decide the model. Call \`list_roles\` to discover the ` +
    `available roles (only roles whose model is usable are listed).`
  );
}

interface PiLike {
  events?: {
    emit: (channel: string, data: unknown) => void;
    on?: (channel: string, handler: (data: any) => void) => unknown;
  };
  /** pi `ExtensionAPI.on` (lifecycle events) + `registerTool`; absent on a bare bus host. */
  on?: (event: string, handler: (event: unknown, ctx: any) => unknown) => unknown;
  registerTool?: (tool: any) => void;
}

/** Register `list_roles` / `update_roles` on a pi host; the registry comes from `session_start`. */
function registerTools(pi: PiLike): void {
  if (typeof pi.registerTool !== "function") return;
  let registry: unknown;
  pi.on?.("session_start", (_event, ctx) => {
    registry = ctx?.modelRegistry;
  });
  registerRoleTools({ registerTool: pi.registerTool.bind(pi) }, { getRegistry: () => registry });
}

type Events = NonNullable<PiLike["events"]> & { on: (channel: string, handler: (data: any) => void) => unknown };

/** Read the current role map via `roles:get-all` and push it as one `roles_list` plugin message. */
function pushRolesList(events: Events): void {
  const rolesData: any = {};
  events.emit(ROLES_GET_ALL_CHANNEL, rolesData);
  events.emit("dashboard:plugin-message", {
    pluginId: ROLES_PLUGIN_ID,
    messageType: ROLES_LIST_MESSAGE,
    payload: {
      roles: rolesData.roles ?? {},
      presets: rolesData.presets ?? [],
      activePreset: rolesData.activePreset ?? null,
      builtinRoleNames: rolesData.builtinRoleNames ?? [],
    },
  });
}

export default function activate(ctx: unknown): void {
  const c = ctx as { pi?: PiLike } | PiLike | undefined;
  const pi = ((c as { pi?: PiLike } | undefined)?.pi ?? c) as PiLike | undefined;
  const events = pi?.events;
  if (!events || typeof events.on !== "function") return;
  registerTools(pi as PiLike);
  const bus = events as Events;
  try {
    // `@` alias provider first, synchronously: it must exist before any
    // `session_start` handler resolves a ref. See change: extract-roles-from-core (3.1, 3.5).
    registerRoleAliasProvider(bus);
    registerRoleEventHandlers(bus);
    // The Settings → Roles UI replaces the `/roles` slash command in the dashboard.
    registerDashboardNativeCommand("roles");
    // Initial push: the main bridge emits this once the session registered.
    bus.on(DASHBOARD_SESSION_READY_CHANNEL, () => {
      try {
        pushRolesList(bus);
      } catch {
        /* the initial push is best-effort; the plugin feed route / watcher recovers it */
      }
    });
    bus.on(DELEGATION_GUIDANCE_CHANNEL, (data: unknown) => {
      try {
        const probe: { roles?: unknown } = {};
        bus.emit(ROLES_GET_ALL_CHANNEL, probe);
        const guideline = buildRoleGuideline(probe.roles);
        const out = data as DelegationGuidanceProbe | undefined;
        if (!guideline || !out || !Array.isArray(out.guidelines)) return;
        out.guidelines.push(guideline);
      } catch {
        /* guidance is best-effort; never block a run */
      }
    });
  } catch {
    /* a stale runtime's `on` throws — nothing to wire */
  }
}
