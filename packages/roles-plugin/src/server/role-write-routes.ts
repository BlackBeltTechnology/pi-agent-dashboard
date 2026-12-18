/**
 * The roles plugin's mutating REST routes (operate tier via the manifest
 * `routeTiers`; MCP-denylisted via the manifest `mcpDenylist`) plus the
 * read-only feed snapshot the Settings section loads without a pi session:
 *
 *   POST /api/plugins/roles/batch        { preset?, set: {role: model}, remove?: [role] }
 *   POST /api/plugins/roles/preset       { action: "load" | "save-as" | "delete", name, fromPreset? }
 *   POST /api/plugins/roles/remove-role  { role }
 *   GET  /api/plugins/roles/feed         → the `roles_list` frame of the config on disk
 *
 * Names travel only in the JSON body; bodies are capped at 64 KB. Each write is
 * ONE `providersFile.update` over the role slice (refuses a corrupt file with a
 * quarantine copy, 0600 + fsync, serialized with provider CRUD), so a refused
 * request writes nothing. Responses never carry file content: `{ ok: true }` or
 * `{ error }`. After a write, `afterWrite` (bindings pass, pi re-mirror, one
 * `roles_list` broadcast, watcher baselines) runs BEFORE the response.
 *
 * See change: extract-roles-from-core (design D6).
 */
import type { PluginProvidersFile } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { applyRoleSlice } from "@blackbelt-technology/pi-dashboard-shared/role-config-store.js";
import { parseRoleConfig, type RoleConfig } from "@blackbelt-technology/pi-dashboard-shared/role-schema.js";
import type { FastifyInstance, FastifyReply } from "fastify";
import { ROLES_API, ROLES_BATCH_ROUTE, ROLES_FEED_ROUTE, ROLES_PRESET_ROUTE, ROLES_REMOVE_ROUTE } from "../shared/role-routes.js";
import {
  applyBatch,
  applyPresetAction,
  applyRemoveRole,
  parseBatch,
  parsePresetAction,
  parseRemoveRole,
  RoleWriteError,
} from "./role-mutations.js";

export { ROLES_API, ROLES_BATCH_ROUTE, ROLES_FEED_ROUTE, ROLES_PRESET_ROUTE, ROLES_REMOVE_ROUTE };

/** The role slice of `providers.json` (spec dashboard-roles-ownership); `providers` is never among them. */
export const ROLE_SLICE_KEYS = ["roles", "rolePresets", "activePreset", "roleNames", "removedRoles"] as const;

/** Request body cap (bytes). */
export const ROLES_BODY_LIMIT = 64 * 1024;

export interface RoleWriteRouteDeps {
  /** Host `providersFile` seam; absent (untrusted plugin / older host) → writes answer 503. */
  providersFile: PluginProvidersFile | undefined;
  /** Runs after every successful write, before the response. */
  afterWrite: () => Promise<void>;
  /** The `roles_list` frame of the config on disk. */
  feed: () => Record<string, unknown>;
  warn?: (msg: string) => void;
}

export function mountRoleWriteRoutes(fastify: FastifyInstance, deps: RoleWriteRouteDeps): void {
  const warn = deps.warn ?? ((m: string) => console.warn(m));

  async function write(reply: FastifyReply, mutate: (cfg: RoleConfig) => void): Promise<FastifyReply> {
    if (!deps.providersFile) return reply.code(503).send({ error: "role writes are unavailable on this host" });
    let result: Awaited<ReturnType<PluginProvidersFile["update"]>>;
    try {
      result = await deps.providersFile.update(ROLE_SLICE_KEYS, (draft) => {
        const cfg = parseRoleConfig(draft);
        mutate(cfg);
        applyRoleSlice(draft, cfg);
        return draft;
      });
    } catch (err) {
      if (err instanceof RoleWriteError) return reply.code(err.status).send({ error: err.message });
      warn(`[roles] role write failed: ${err instanceof Error ? err.name : "error"}`);
      return reply.code(500).send({ error: "role write failed" });
    }
    if (!result.ok) {
      if (result.code === "corrupt") {
        return reply.code(409).send({ error: "providers.json is corrupt; refusing to write (fix or restore the file first)" });
      }
      return reply.code(500).send({ error: "role write refused" });
    }
    await deps.afterWrite();
    return reply.send({ ok: true });
  }

  const opts = { bodyLimit: ROLES_BODY_LIMIT };

  fastify.post(ROLES_BATCH_ROUTE, opts, async (req, reply) => {
    let batch: ReturnType<typeof parseBatch>;
    try {
      batch = parseBatch(req.body);
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
    return write(reply, (cfg) => applyBatch(cfg, batch));
  });

  fastify.post(ROLES_PRESET_ROUTE, opts, async (req, reply) => {
    let action: ReturnType<typeof parsePresetAction>;
    try {
      action = parsePresetAction(req.body);
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
    return write(reply, (cfg) => applyPresetAction(cfg, action));
  });

  fastify.post(ROLES_REMOVE_ROUTE, opts, async (req, reply) => {
    let role: string;
    try {
      role = parseRemoveRole(req.body);
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
    return write(reply, (cfg) => applyRemoveRole(cfg, role));
  });

  fastify.get(ROLES_FEED_ROUTE, async () => deps.feed());
}
