/**
 * Plugin activation REST routes.
 *
 * GET  /api/plugins            — list every discovered plugin (manifest + status)
 * POST /api/plugins/:id/toggle — body { enabled: boolean }; writes
 *                                config.plugins.<id>.enabled, broadcasts
 *                                plugin_config_update, returns
 *                                { restartRequired: true } or 404.
 *
 * See change: add-plugin-activation-ui.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildGraph,
  computeToggleImpact,
  discoverPlugins,
  getPluginStatusStore,
  getWsRouteRegistry,
  isFirstPartyPluginPackage,
  redactPluginConfigForClient,
  resolvePluginEnabled,
  transitiveDependents,
} from "@blackbelt-technology/dashboard-plugin-runtime/server";
import type { ServerToBrowserMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { writeConfigFileSecure } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import type { FastifyInstance } from "fastify";
import { PLUGIN_CONFIG_LOCK_KEY, withSettingsWriteLock } from "../pi/settings-write-lock.js";
import type { NetworkGuard } from "./route-deps.js";

// Resolved lazily so tests that override $HOME after import still work.
function configPaths() {
  const dir = path.join(os.homedir(), ".pi", "dashboard");
  return { dir, file: path.join(dir, "config.json") };
}

export function readRawConfig(): Record<string, unknown> {
  try {
    return JSON.parse(fs.readFileSync(configPaths().file, "utf-8"));
  } catch {
    return {};
  }
}

function writeRawConfig(merged: Record<string, unknown>): void {
  const { dir, file } = configPaths();
  fs.mkdirSync(dir, { recursive: true });
  writeConfigFileSecure(file, `${JSON.stringify(merged, null, 2)}\n`);
}

/**
 * Every plugin id whose `enabled` must flip, the toggled plugin first.
 *
 * Extracted from the toggle handler to keep its branch chain under the
 * complexity budget: the cascade decision is a flat rule, while the handler owns
 * the request/response choreography. Behaviour is unchanged.
 */
function toggleFlips(
  id: string,
  enabled: boolean,
  impact: { cascadeEnable: string[]; cascadeDisable: string[] },
): Array<{ id: string; enabled: boolean }> {
  const flips: Array<{ id: string; enabled: boolean }> = [{ id, enabled }];
  for (const dep of enabled ? impact.cascadeEnable : impact.cascadeDisable) {
    flips.push({ id: dep, enabled });
  }
  return flips;
}

/**
 * Apply every flip to a COPY of the plugin config.
 *
 * Returns the new config plus the merged block per flipped id, because the
 * broadcast below must send what was actually written (it carries the plugin's
 * full previous block for redaction).
 */
function applyToggleFlips(
  existingPlugins: Record<string, unknown>,
  flips: Array<{ id: string; enabled: boolean }>,
): { nextPlugins: Record<string, unknown>; mergedPerId: Map<string, Record<string, unknown>> } {
  const nextPlugins: Record<string, unknown> = { ...existingPlugins };
  const mergedPerId = new Map<string, Record<string, unknown>>();
  for (const flip of flips) {
    const prev = (nextPlugins[flip.id] as Record<string, unknown> | undefined) ?? {};
    const merged = { ...prev, enabled: flip.enabled };
    nextPlugins[flip.id] = merged;
    mergedPerId.set(flip.id, merged);
  }
  return { nextPlugins, mergedPerId };
}

/**
 * The cascade impact of enabling/disabling `id`, resolved against the CURRENT
 * config. `isEnabled` follows the documented precedence: explicit config wins,
 * else the manifest `defaultEnabled` (false = opt-in plugin), else
 * default-allow (add-browser-relay GAP B).
 */
function toggleImpactFor(
  plugins: ReturnType<typeof discoverPlugins>,
  existingPlugins: Record<string, unknown>,
  id: string,
  enabled: boolean,
) {
  const isEnabled = (pid: string): boolean => {
    const cfg = existingPlugins[pid] as Record<string, unknown> | undefined;
    const defaultEnabled = plugins.find((p) => p.manifest.id === pid)?.manifest.defaultEnabled;
    return resolvePluginEnabled(cfg, defaultEnabled);
  };
  const graph = buildGraph(
    plugins.map((p) => ({ id: p.manifest.id, dependsOn: p.manifest.dependsOn ?? [] })),
    isEnabled,
  );
  return computeToggleImpact(graph, id, enabled);
}

/** Emit one `plugin_config_update` per flipped id, redacted per plugin. */
function broadcastToggleUpdates(
  broadcast: (msg: ServerToBrowserMessage) => void,
  mergedPerId: Map<string, Record<string, unknown>>,
  repoRoot?: string,
): void {
  for (const [flipId, merged] of mergedPerId) {
    // writeOnly fields (e.g. browser SSO tokens) never cross to a client — the
    // merged config here carries the plugin's FULL previous block.
    // Spec add-browser-relay, browser-plugin-settings F2 / GAP A.
    broadcast({
      type: "plugin_config_update",
      id: flipId,
      config: redactPluginConfigForClient(flipId, merged, repoRoot),
    });
  }
}

/**
 * Re-enabling a discovered plugin whose server entry never loaded needs a restart: a refresh
 * loads NEW ids only (design D14, R20). Flag a row that was disabled at boot so the Plugins tab shows the hint and the
 * runtime client stays refused. Returns the ids it flagged (so a rollback can unflag them).
 */
function flagNeverLoadedReenables(flips: Array<{ id: string; enabled: boolean }>): string[] {
  const store = getPluginStatusStore();
  const flagged: string[] = [];
  for (const flip of flips) {
    if (!flip.enabled) continue;
    const row = store.getStoredStatus(flip.id);
    if (!row || row.loaded || row.enabled || row.source === "local-detected" || row.restartRequired) continue;
    store.setStatus({ ...row, restartRequired: true });
    flagged.push(flip.id);
  }
  return flagged;
}

/** One `plugins_changed` with the current status snapshot (after the per-id config updates). */
function broadcastPluginsChanged(broadcast: (msg: ServerToBrowserMessage) => void): void {
  broadcast({ type: "plugins_changed", plugins: getPluginStatusStore().listAll() });
}

/**
 * Live teardown of WS routes on disable (spec add-browser-relay /
 * plugin-ws-route: sockets close 1001, later upgrades 404) — without a restart.
 * REST routes the plugin mounted stay until restart, which is why
 * `restartRequired` stays true: this is the WS-scope teardown, not a full plugin
 * unload. Idempotent — a no-op for plugins owning no routes.
 */
function teardownDisabledWsRoutes(
  enabled: boolean,
  flips: Array<{ id: string; enabled: boolean }>,
): void {
  if (enabled) return;
  const registry = getWsRouteRegistry();
  for (const flip of flips) registry.teardownPlugin(flip.id);
}

const pluginsDisabledListeners = new Set<(ids: readonly string[]) => void>();

/**
 * Subscribe to plugins disabled at runtime (the toggle, including cascade). Lets a registry the plugin
 * loader does not know about (capability prefixes) drop a disabled plugin's registrations without a restart.
 * Returns the unsubscribe. See change: add-plugin-capability-routes (D2).
 */
export function onPluginsDisabled(listener: (ids: readonly string[]) => void): () => void {
  pluginsDisabledListeners.add(listener);
  return () => {
    pluginsDisabledListeners.delete(listener);
  };
}

function notifyPluginsDisabled(enabled: boolean, flips: Array<{ id: string; enabled: boolean }>): void {
  if (enabled) return;
  const ids = flips.filter((f) => !f.enabled).map((f) => f.id);
  for (const listener of pluginsDisabledListeners) {
    try {
      listener(ids);
    } catch (err) {
      console.error("[plugins] disable listener failed:", err);
    }
  }
}

export interface SetPluginsEnabledDeps {
  broadcast: (msg: ServerToBrowserMessage) => void;
  repoRoot?: string;
}

export type SetPluginsEnabledResult =
  | { ok: false; status: 404; error: string }
  | { ok: false; status: 409; blockers: string[] }
  | {
      ok: true;
      /** Every plugin id whose `enabled` flips, the toggled one first. */
      flips: Array<{ id: string; enabled: boolean }>;
      impact: { cascadeEnable: string[]; cascadeDisable: string[]; blockers: string[] };
      /** Put the plugin config back as it was before this call (and re-broadcast). */
      rollback: () => void;
    };

/**
 * Enable/disable plugin `id` with its dependency cascade in ONE config write,
 * broadcast one `plugin_config_update` per flipped id and tear down WS routes of
 * disabled plugins. Shared by `POST /api/plugins/:id/toggle` and the Add-ons hub
 * toggle (`POST /api/addons/:featureId/toggle`). `dryRun` computes the cascade
 * only. NOT locked: callers wrap it in `withSettingsWriteLock(PLUGIN_CONFIG_LOCK_KEY)`.
 *
 * See change: addons-hub-feature-catalog (design D5).
 */
export function setPluginsEnabled(
  id: string,
  enabled: boolean,
  deps: SetPluginsEnabledDeps,
  opts: { dryRun?: boolean } = {},
): SetPluginsEnabledResult {
  const { broadcast, repoRoot } = deps;
  const plugins = discoverPlugins(repoRoot);
  if (!plugins.some((p) => p.manifest.id === id)) {
    return { ok: false, status: 404, error: `Plugin "${id}" not found` };
  }

  const existing = readRawConfig();
  const existingPlugins = (existing.plugins as Record<string, unknown> | undefined) ?? {};
  const impact = toggleImpactFor(plugins, existingPlugins, id, enabled);
  if (enabled && impact.blockers.length > 0) {
    return { ok: false, status: 409, blockers: impact.blockers };
  }

  // Atomic cascade write: collect every id whose `enabled` flips, write them all
  // in a single config write, then emit one plugin_config_update per affected id.
  const flips = toggleFlips(id, enabled, impact);
  const noop = () => {};
  if (opts.dryRun) return { ok: true, flips, impact, rollback: noop };

  const { nextPlugins, mergedPerId } = applyToggleFlips(existingPlugins, flips);
  writeRawConfig({ ...existing, plugins: nextPlugins });
  const flagged = flagNeverLoadedReenables(flips);
  broadcastToggleUpdates(broadcast, mergedPerId, repoRoot);
  teardownDisabledWsRoutes(enabled, flips);
  notifyPluginsDisabled(enabled, flips);
  broadcastPluginsChanged(broadcast);

  const rollback = () => {
    const current = readRawConfig();
    const restored: Record<string, unknown> = { ...((current.plugins as Record<string, unknown> | undefined) ?? {}) };
    const restoredBlocks = new Map<string, Record<string, unknown>>();
    for (const flip of flips) {
      if (flip.id in existingPlugins) {
        restored[flip.id] = existingPlugins[flip.id];
        restoredBlocks.set(flip.id, (existingPlugins[flip.id] as Record<string, unknown>) ?? {});
      } else {
        delete restored[flip.id];
        restoredBlocks.set(flip.id, {});
      }
    }
    writeRawConfig({ ...current, plugins: restored });
    const store = getPluginStatusStore();
    for (const flaggedId of flagged) {
      const row = store.getStoredStatus(flaggedId);
      if (row) {
        const { restartRequired: _drop, ...rest } = row;
        store.setStatus(rest);
      }
    }
    broadcastToggleUpdates(broadcast, restoredBlocks, repoRoot);
    broadcastPluginsChanged(broadcast);
  };
  return { ok: true, flips, impact, rollback };
}

export function registerPluginActivationRoutes(
  fastify: FastifyInstance,
  deps: {
    networkGuard: NetworkGuard;
    broadcast: (msg: ServerToBrowserMessage) => void;
    repoRoot?: string;
  },
) {
  const { networkGuard, broadcast, repoRoot } = deps;

  // GET /api/plugins — every discovered plugin's manifest summary + status.
  fastify.get(
    "/api/plugins",
    { preHandler: networkGuard },
    async (_request, reply) => {
      const plugins = discoverPlugins(repoRoot);
      const store = getPluginStatusStore();
      const all = store.listAll();
      const statusById = new Map(all.map((s) => [s.id, s] as const));

      // Compute dependents per plugin for the cascade-impact preview UX.
      // See change: add-plugin-activation-ui (Layer 2 — dependency graph).
      const graph = buildGraph(
        plugins.map((p) => ({
          id: p.manifest.id,
          dependsOn: p.manifest.dependsOn ?? [],
        })),
        () => true,
      );

      const rows = plugins.map((p) => {
        const m = p.manifest;
        const status = statusById.get(m.id);
        const dependents = Array.from(transitiveDependents(graph, m.id)).sort();
        return {
          id: m.id,
          // Absolute directory the plugin was DISCOVERED from. Exposed so an
          // operator (and the clean-install smoke) can tell an install-prefix
          // plugin from a monorepo checkout that won discovery by id — the id
          // alone cannot distinguish them, and a checkout copy loads happily.
          packageDir: p.packageDir,
          displayName: m.displayName,
          priority: m.priority ?? 1000,
          // npm scope `@blackbelt-technology/` (NOT `priority`). Named
          // `firstParty`, not `trusted`: spawn/abort hooks use a different,
          // priority-based gate. See change: promote-model-roles-settings.
          firstParty: isFirstPartyPluginPackage(p.packageName),
          hasServer: Boolean(p.serverEntryPath),
          hasBridge: Boolean(p.bridgeEntryPath),
          hasClient: Boolean(p.clientEntryPath),
          claims: m.claims.map((c) => ({
            slot: c.slot,
            component: c.component,
            tab: c.tab,
            command: c.command,
            toolName: c.toolName,
            // Settings nav promotion hint, projected for EVERY plugin; the
            // client honours it only when `firstParty`. See change:
            // promote-model-roles-settings.
            ...(c.nav ? { nav: c.nav } : {}),
            // Settings placement (addons | rail | embed), validator-normalised; the
            // client honours rail/embed only when `firstParty`. See change:
            // settings-plugin-page-placement-seam.
            ...(c.placement ? { placement: c.placement } : {}),
          })),
          requires: m.requires ?? null,
          dependsOn: m.dependsOn ?? [],
          dependents,
          // Validated settings-search entries (plain text for the client index). See change: settings-hotfix.
          ...(m.searchEntries ? { searchEntries: m.searchEntries } : {}),
          status: status ?? null,
        };
      });

      // Rows with no discovered plugin behind them: a plugin whose server entry is still loaded
      // although its package disappeared (`restartRequired`), and local-detected plugins. One row per
      // id; any other id absent from discovery is not returned. See change: decouple-plugins-from-core (5.10).
      const discoveredIds = new Set(plugins.map((p) => p.manifest.id));
      for (const status of all) {
        if (discoveredIds.has(status.id)) continue;
        if (!(status.source === "local-detected" || (status.loaded && status.restartRequired))) continue;
        rows.push({
          id: status.id,
          // No discovered package behind the row: "" = unknown (the client's documented sentinel).
          packageDir: "",
          displayName: status.displayName,
          priority: 1000,
          firstParty: false,
          hasServer: status.loaded,
          hasBridge: false,
          hasClient: false,
          claims: [],
          requires: null,
          dependsOn: status.dependsOn ?? [],
          dependents: Array.from(transitiveDependents(graph, status.id)).sort(),
          status,
        });
      }

      return reply.status(200).send({ success: true, plugins: rows });
    },
  );

  // POST /api/plugins/:id/toggle — write config.plugins.<id>.enabled.
  //
  // Honors dependency-graph cascade per Robert's add-plugin-activation-ui
  // Layer 2: enabling cascades deps; disabling cascades dependents; enabling
  // with a missing dep returns 409 with the blocker list.
  fastify.post<{ Params: { id: string }; Body: { enabled?: boolean } }>(
    "/api/plugins/:id/toggle",
    { preHandler: networkGuard },
    async (request, reply) => {
      const { id } = request.params;
      const body = request.body ?? {};

      if (typeof body.enabled !== "boolean") {
        return reply
          .status(400)
          .send({ success: false, error: "body.enabled must be boolean" });
      }

      const result = await withSettingsWriteLock(PLUGIN_CONFIG_LOCK_KEY, async () =>
        setPluginsEnabled(id, body.enabled as boolean, { broadcast, repoRoot }),
      );
      if (!result.ok) {
        if (result.status === 404) {
          return reply.status(404).send({ success: false, error: result.error });
        }
        return reply
          .status(409)
          .send({ success: false, reason: "blockers", blockers: result.blockers });
      }
      const { impact } = result;

      return reply.status(200).send({
        success: true,
        restartRequired: true,
        cascade: {
          ...(body.enabled ? { enable: impact.cascadeEnable } : {}),
          ...(!body.enabled ? { disable: impact.cascadeDisable } : {}),
        },
      });
    },
  );
}
