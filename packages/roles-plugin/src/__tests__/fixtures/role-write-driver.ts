/**
 * Swappable role-write driver for the write-path goldens (task 1.9). A driver
 * performs one dashboard role write and reports the observable result; the
 * golden compares only that result, so later phases swap the driver (WS verb →
 * plugin REST route) without touching the golden or its matching.
 *
 * P1 recorded the goldens through `wsVerbDriver` (dashboard WS verb → bridge
 * inbound handler → `roles:*` handler → `roles_list` plugin message). P6
 * swapped it for `restDriver` (the roles plugin REST routes); the cases whose
 * value moved are listed in `alias-parity.divergences.json` (reason 4:
 * corrupt-file refusal, 0600 durable write).
 * See change: extract-roles-from-core.
 */
import { createProvidersFileService } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { readRoleConfigFromDisk } from "@blackbelt-technology/pi-dashboard-shared/role-config-disk.js";
import Fastify from "fastify";
import { rolesFrameFromConfig } from "../../server/index.js";
import {
  mountRoleWriteRoutes,
  ROLES_BATCH_ROUTE,
  ROLES_FEED_ROUTE,
  ROLES_PRESET_ROUTE,
  ROLES_REMOVE_ROUTE,
} from "../../server/role-write-routes.js";

/** A dashboard role write, in today's WS verb vocabulary. */
export type RoleWrite =
  | { verb: "role_set"; role: string; modelId: string; preset?: string }
  | { verb: "role_remove"; role: string }
  | { verb: "role_preset_load"; presetName: string }
  | { verb: "role_preset_save"; presetName: string; fromPreset?: string }
  | { verb: "role_preset_delete"; presetName: string }
  | { verb: "request_roles" };

export interface RoleWriteResult {
  /** Write outcome as the dashboard sees it (`success` + any error string). */
  outcome: { success: boolean; error?: string } | null;
  /** The `roles_list` frame payload pushed after the write (null = none). */
  frame: unknown;
}

export interface RoleWriteDriver {
  name: string;
  write(w: RoleWrite): Promise<RoleWriteResult>;
}

/** The REST path body for one write: the route and its JSON body. */
function toRequest(w: Exclude<RoleWrite, { verb: "request_roles" }>): [string, Record<string, unknown>] {
  switch (w.verb) {
    case "role_set":
      return [ROLES_BATCH_ROUTE, { ...(w.preset !== undefined && { preset: w.preset }), set: { [w.role]: w.modelId } }];
    case "role_remove":
      return [ROLES_REMOVE_ROUTE, { role: w.role }];
    case "role_preset_load":
      return [ROLES_PRESET_ROUTE, { action: "load", name: w.presetName }];
    case "role_preset_save":
      return [ROLES_PRESET_ROUTE, { action: "save-as", name: w.presetName, ...(w.fromPreset !== undefined && { fromPreset: w.fromPreset }) }];
    case "role_preset_delete":
      return [ROLES_PRESET_ROUTE, { action: "delete", name: w.presetName }];
  }
}

/** The `roles_list` frame payload without its envelope `type` (the shape the bridge pushed). */
function payloadOf(frame: Record<string, unknown>): Record<string, unknown> {
  const { type: _type, ...payload } = frame;
  return payload;
}

/**
 * `restDriver` = the P6 path: the roles plugin REST routes over the host
 * `providersFile` service (HOME-resolved, like production); the frame is the
 * one `roles_list` the route broadcasts after a write (`request_roles` → the
 * feed snapshot route). The outcome is the HTTP verdict (2xx = success).
 */
export function restDriver(): RoleWriteDriver {
  return {
    name: "rest",
    async write(w) {
      const feed = () => rolesFrameFromConfig(readRoleConfigFromDisk());
      const frames: Array<Record<string, unknown>> = [];
      const app = Fastify();
      mountRoleWriteRoutes(app, {
        providersFile: createProvidersFileService({ warn: () => {} }),
        feed,
        warn: () => {},
        afterWrite: async () => void frames.push(feed()),
      });
      try {
        if (w.verb === "request_roles") {
          const res = await app.inject({ method: "GET", url: ROLES_FEED_ROUTE });
          return { outcome: null, frame: payloadOf(res.json()) };
        }
        const [url, body] = toRequest(w);
        const res = await app.inject({ method: "POST", url, payload: body });
        const frame = frames.at(-1);
        return { outcome: { success: res.statusCode >= 200 && res.statusCode < 300 }, frame: frame ? payloadOf(frame) : null };
      } finally {
        await app.close();
      }
    },
  };
}
