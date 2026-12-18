/**
 * roles-plugin · SERVER entry.
 *
 * Mounts the read-only `GET /api/roles` route synchronously on the shared
 * Fastify instance during plugin registration (must register before the host
 * calls `fastify.listen` — the host, not the plugin, owns `listen`). The route
 * reads `~/.pi/agent/providers.json` directly, so a session-less worktree can
 * still read its role schema. Optional host services `host.remirrorPiDefaults`
 * / `host.defaultModelRef` are consumed lazily (absent → no-op).
 *
 * Also relays the bridge's `roles_list` plugin message (the global role map a
 * session's roles bridge entry pushes after a mutation, on request and when the
 * session is ready) to every browser as a global `roles_list` frame. The frame
 * carries no `sessionId`: roles are global (one `providers.json`), so it is a
 * plugin domain event, not a session frame.
 *
 * A dedicated watcher also broadcasts that frame whenever the published role
 * snapshot (roles, presets, active preset, role-name schema) changes on disk, so
 * an `update_roles` tool call or a hand edit reaches clients live.
 *
 * Registers the server `@` alias provider (`host.registerAliasProvider`, read
 * by everyone through `model.aliases`).
 *
 * Mounts the role WRITE routes under `/api/plugins/roles/` (`role-write-routes.ts`)
 * over the host `providersFile` seam. After each write it baselines both
 * watchers (so its own write never triggers a second run), runs the bindings
 * pass and the pi re-mirror, and broadcasts ONE `roles_list` frame — all before
 * the route responds.
 *
 * See change: add-roles-read-api, default-model-follows-role,
 * decouple-roles-plugin-bridge-wiring, extract-roles-from-core.
 */

import { homedir } from "node:os";
import { join } from "node:path";
import type { ServerPluginContext } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { getDashboardConfigDir } from "@blackbelt-technology/pi-dashboard-shared/dashboard-paths.js";
import { readRoleConfigFromDisk } from "@blackbelt-technology/pi-dashboard-shared/role-config-disk.js";
import { DEFAULT_ROLE_NAMES, overlayRoles, type RoleConfig } from "@blackbelt-technology/pi-dashboard-shared/role-schema.js";
import { createRoleServerAliasProvider } from "./alias-provider.js";
import { registerDefaultModelUsage, remirrorPiDefaults, remirrorPiDefaultsNow } from "./host-default-model.js";
import { createRoleBindings } from "./role-bindings.js";
import { startRoleWatcher } from "./role-watcher.js";
import { mountRoleWriteRoutes } from "./role-write-routes.js";
import { mountRolesRoutes } from "./roles-routes.js";

/** `plugin_pi_message` type the roles bridge entry sends (see `../bridge/index.ts`). */
const ROLES_LIST_MESSAGE = "roles_list";

/** The `roles_list` payload fields the client reads; anything else is dropped. */
export function toRolesListFrame(envelope: unknown): Record<string, unknown> | undefined {
  const payload = (envelope as { payload?: unknown } | null)?.payload;
  if (!payload || typeof payload !== "object") return undefined;
  const p = payload as Record<string, unknown>;
  if (!p.roles || typeof p.roles !== "object") return undefined;
  return {
    type: ROLES_LIST_MESSAGE,
    roles: p.roles,
    presets: Array.isArray(p.presets) ? p.presets : [],
    activePreset: typeof p.activePreset === "string" ? p.activePreset : null,
    builtinRoleNames: Array.isArray(p.builtinRoleNames) ? p.builtinRoleNames : [],
  };
}

/**
 * The `roles_list` frame for the role config on disk — what the bridge's
 * `roles:get-all` answers, built server-side so a change made outside the
 * Settings UI (the agent's `update_roles` tool, a hand edit) reaches connected
 * clients too.
 */
export function rolesFrameFromConfig(cfg: RoleConfig): Record<string, unknown> {
  return {
    type: ROLES_LIST_MESSAGE,
    roles: overlayRoles(cfg),
    presets: cfg.rolePresets,
    activePreset: cfg.activePreset,
    builtinRoleNames: [...DEFAULT_ROLE_NAMES],
  };
}

async function registerPlugin(ctx: ServerPluginContext): Promise<void> {
  ctx.logger.info("roles-plugin server entry activated");

  // `@` alias provider (`model.aliases`), registered synchronously before the
  // host listens. Absent seam (older host) → skipped. See change: extract-roles-from-core (D2).
  ctx.registerAliasProvider?.(createRoleServerAliasProvider());

  ctx.registerPiHandler(ROLES_LIST_MESSAGE, (envelope) => {
    const frame = toRolesListFrame(envelope);
    if (frame) ctx.broadcastToSubscribers(frame);
  });

  // `roles.bindings` service: provided synchronously during registration (never
  // inside a hook) so consumers can `consume` it in their own `onReady`.
  const engine = createRoleBindings({
    storePath: join(getDashboardConfigDir(), "role-bindings.json"),
    readRoleConfig: () => readRoleConfigFromDisk(),
    logger: ctx.logger,
  });
  ctx.provide("roles.bindings", engine.service);
  mountRolesRoutes(ctx.fastify, { getUsedBy: () => engine.service.getUsedBy() });
  // Settings default model listed under its role; host ref read lazily.
  // See change: default-model-follows-role (D5).
  const consume = <T>(key: string): T | undefined => ctx.consume<T>(key);
  registerDefaultModelUsage(consume, engine.service);

  // Watchers start in `onReady`; the write routes baseline whichever exist.
  const watchers: Array<{ baseline(): void }> = [];
  const warn = (m: string) => ctx.logger.warn(m);
  const feed = () => rolesFrameFromConfig(readRoleConfigFromDisk());
  mountRoleWriteRoutes(ctx.fastify, {
    providersFile: ctx.providersFile,
    feed,
    warn,
    afterWrite: async () => {
      for (const w of watchers) w.baseline();
      try {
        await engine.runPass("change");
      } catch (e) {
        warn(`[roles.bindings] pass after write failed: ${e instanceof Error ? e.message : String(e)}`);
      }
      await remirrorPiDefaultsNow(consume, warn);
      ctx.broadcastToSubscribers(feed());
    },
  });

  // Boot pass is SCHEDULED, not awaited (Fastify awaits onReady hooks
  // sequentially). Correctness for late projectors rests on the targeted pass
  // each `registerProjector` triggers. See change: add-role-aware-model-refs (D2).
  ctx.fastify.addHook("onReady", async () => {
    setImmediate(() => {
      void engine.runPass("boot");
    });
    const watcher = startRoleWatcher({
      dir: join(homedir(), ".pi", "agent"),
      readRoles: () => readRoleConfigFromDisk().roles,
      onChange: () => {
        void engine.runPass("change");
        // Host re-mirrors the `@role` default into pi when its resolution moved (D4).
        remirrorPiDefaults(consume, (m) => ctx.logger.warn(m));
      },
      onError: (e) => ctx.logger.warn(`[roles.bindings] watcher: ${e instanceof Error ? e.message : String(e)}`),
    });
    // The client feed: broadcast whenever the PUBLISHED snapshot (roles, presets,
    // active preset, role-name schema) changes on disk — `update_roles`, a hand
    // edit, the Settings UI — including preset-only edits the bindings watcher
    // above (effective role map only) ignores. See change: decouple-roles-plugin-bridge-wiring.
    const feedWatcher = startRoleWatcher({
      dir: join(homedir(), ".pi", "agent"),
      readRoles: () => ({ snapshot: JSON.stringify(rolesFrameFromConfig(readRoleConfigFromDisk())) }),
      onChange: () => ctx.broadcastToSubscribers(rolesFrameFromConfig(readRoleConfigFromDisk())),
      onError: (e) => ctx.logger.warn(`[roles.feed] watcher: ${e instanceof Error ? e.message : String(e)}`),
    });
    watchers.push(watcher, feedWatcher);
    ctx.onShutdown(() => {
      watcher.close();
      feedWatcher.close();
    });
  });
}

export default registerPlugin;
