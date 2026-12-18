/**
 * Swappable role-write driver for the write-path goldens (task 1.9). A driver
 * performs one dashboard role write and reports the observable result; the
 * golden compares only that result, so later phases swap the driver (WS verb →
 * plugin REST route) without touching the golden or its matching.
 *
 * `wsVerbDriver` = TODAY's path: dashboard WS verb → bridge inbound handler →
 * `roles:*` channel handler → `roles_list` plugin message.
 * See change: extract-roles-from-core.
 */
import {
  clearBridgeInboundHandlers,
  getBridgeInboundHandler,
} from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/bridge-seams.js";
import activate from "../../bridge/index.js";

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

export function wsVerbDriver(): RoleWriteDriver {
  return {
    name: "ws-verb",
    async write(w) {
      clearBridgeInboundHandlers();
      const handlers = new Map<string, Array<(d: unknown) => void>>();
      const frames: unknown[] = [];
      const channelData: Array<Record<string, unknown>> = [];
      const events = {
        on: (c: string, h: (d: unknown) => void) => handlers.set(c, [...(handlers.get(c) ?? []), h]),
        emit: (c: string, d: unknown) => {
          if (c === "dashboard:plugin-message") frames.push((d as { payload: unknown }).payload);
          else if (c.startsWith("roles:") && c !== "roles:get-all") channelData.push(d as Record<string, unknown>);
          for (const h of handlers.get(c) ?? []) h(d);
        },
      };
      activate({ events });
      const { verb, ...msg } = w;
      getBridgeInboundHandler(verb)?.({ type: verb, ...msg });
      clearBridgeInboundHandlers();
      const d = channelData[0];
      return {
        outcome: d ? { success: d.success === true, ...(typeof d.error === "string" ? { error: d.error } : {}) } : null,
        frame: frames.at(-1) ?? null,
      };
    },
  };
}
