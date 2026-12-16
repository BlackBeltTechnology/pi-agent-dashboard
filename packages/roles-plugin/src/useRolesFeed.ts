/**
 * roles-plugin · client feed.
 *
 * Roles and models are GLOBAL (one role config on disk, one model registry per
 * pi process), so the frames carry no session dimension. The roles plugin reads
 * its own `roles_list` frame (relayed by this plugin's server entry) and the
 * host's `models_list` frame straight off the dashboard socket into a
 * module-level store that outlives the settings surface (re-opening Settings
 * shows the last copy at once, then refreshes). While mounted it asks any live
 * pi session for a fresh copy (`request_roles` / `request_models`): a frame sent
 * before the surface mounted is not replayed.
 *
 * Previously core `useMessageHandler` wrote this into the plugin config; core
 * now names no roles frame. A plugin may not write its own config from the
 * client (that is shell-only), hence the plugin-local store.
 * See change: decouple-roles-plugin-bridge-wiring.
 */
import { usePluginMessage, usePluginSend } from "@blackbelt-technology/dashboard-plugin-runtime";
import { useEffect, useSyncExternalStore } from "react";

/** The fields the feed supplies; each is absent until its frame first arrives. */
export interface RolesFeedState {
  roles?: Record<string, string>;
  presets?: Array<{ name: string; roles: Record<string, string> }>;
  activePreset?: string | null;
  /** Built-in (seeded default) role names; drives the Built-in/Custom split. See change: fix-builtin-role-names-relay. */
  builtinRoleNames?: string[];
  models?: unknown[];
}

interface RolesListFrame {
  roles?: Record<string, string>;
  presets?: RolesFeedState["presets"];
  activePreset?: string | null;
  builtinRoleNames?: string[];
}

interface ModelsListFrame {
  models?: unknown[];
}

let state: RolesFeedState = {};
const listeners = new Set<() => void>();

function patch(next: RolesFeedState): void {
  state = { ...state, ...next };
  for (const l of listeners) l();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Test helper: forget every frame received so far. */
export function resetRolesFeed(): void {
  state = {};
  for (const l of listeners) l();
}

/**
 * Subscribe to the global roles/models frames, request them from `liveSessionId`
 * on mount, and return what has arrived so far.
 */
export function useRolesFeed(liveSessionId: string | undefined): RolesFeedState {
  const send = usePluginSend();

  usePluginMessage<RolesListFrame>("roles_list", (msg) => {
    patch({
      roles: msg.roles,
      presets: msg.presets,
      activePreset: msg.activePreset,
      builtinRoleNames: msg.builtinRoleNames,
    });
  });

  usePluginMessage<ModelsListFrame>("models_list", (msg) => {
    if (Array.isArray(msg.models)) patch({ models: msg.models });
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: `send` is the shell's stable send; re-request only when the routing session changes.
  useEffect(() => {
    if (!liveSessionId) return;
    void send({ type: "request_roles", sessionId: liveSessionId });
    void send({ type: "request_models", sessionId: liveSessionId });
  }, [liveSessionId]);

  return useSyncExternalStore(subscribe, () => state);
}
