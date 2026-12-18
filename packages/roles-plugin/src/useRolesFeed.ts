/**
 * roles-plugin · client feed.
 *
 * Roles and models are GLOBAL (one role config on disk, one model registry per
 * pi process), so the frames carry no session dimension. The roles plugin reads
 * its own `roles_list` frame (relayed by this plugin's server entry) and the
 * host's `models_list` frame straight off the dashboard socket into a
 * module-level store. The frame subscription (`useRolesFeedFrames`) is mounted
 * for the life of the plugin by the headless `RolesFeedListener`, so frames that
 * arrive while Settings is closed are kept; the settings surface only READS the
 * store (`useRolesFeed`) and refreshes it on mount: the roles from the plugin's
 * own feed route (`GET /api/plugins/roles/feed`, no pi session needed — change:
 * extract-roles-from-core, divergence 2), the models from a live pi session.
 *
 * Previously core `useMessageHandler` wrote this into the plugin config; core
 * now names no roles frame. A plugin may not write its own config from the
 * client (that is shell-only), hence the plugin-local store.
 * See change: decouple-roles-plugin-bridge-wiring.
 */
import { usePluginMessage, usePluginSend } from "@blackbelt-technology/dashboard-plugin-runtime";
import { useEffect, useSyncExternalStore } from "react";
import { fetchRolesFeed } from "./roles-api.js";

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

/** Non-React read of the feed store (the browser alias provider's frame source). */
export function getRolesFeedState(): RolesFeedState {
  return state;
}

/** Fire `listener` on every store patch (each `roles_list` / `models_list` frame). Returns the unsubscribe fn. */
export const subscribeRolesFeed = subscribe;

/** Test helper: forget every frame received so far. */
export function resetRolesFeed(): void {
  state = {};
  for (const l of listeners) l();
}

/**
 * The session to route a roles/models request through: the first live pi
 * session (roles are pi-only; an ACP session refuses them), else any live one.
 * See change: add-acp-session-driver.
 */
export function pickLiveSessionId(sessions: ReadonlyArray<{ id: string; status?: string; driver?: string }>): string | undefined {
  const live = sessions.filter((s) => s.status !== "ended");
  return (live.find((s) => s.driver !== "acp") ?? live[0])?.id;
}

/** Patch the store with a `roles_list` frame's role fields. */
function patchRoles(msg: RolesListFrame): void {
  patch({
    roles: msg.roles,
    presets: msg.presets,
    activePreset: msg.activePreset,
    builtinRoleNames: msg.builtinRoleNames,
  });
}

/** Reload the roles from the plugin's feed route (session-less). Failures keep the store as is. */
export async function refreshRolesFeed(): Promise<void> {
  const frame = await fetchRolesFeed();
  if (frame) patchRoles(frame);
}

/**
 * Refresh the feed: the roles from the feed route (always), the models from
 * `sessionId` (a live pi session) when there is one.
 */
export function requestRolesFeed(send: (message: unknown) => void | Promise<void>, sessionId: string | undefined): void {
  void refreshRolesFeed();
  if (sessionId) void send({ type: "request_models", sessionId });
}

/** Keep the store current: subscribe to the global `roles_list` / `models_list` frames. */
export function useRolesFeedFrames(): void {
  usePluginMessage<RolesListFrame>("roles_list", patchRoles);

  usePluginMessage<ModelsListFrame>("models_list", (msg) => {
    if (Array.isArray(msg.models)) patch({ models: msg.models });
  });
}

/**
 * Read what the feed has received so far, and refresh it on mount (roles from
 * the feed route; models from `liveSessionId` when present).
 */
export function useRolesFeed(liveSessionId: string | undefined): RolesFeedState {
  const send = usePluginSend();

  // biome-ignore lint/correctness/useExhaustiveDependencies: `send` is the shell's stable send; re-request only when the routing session changes.
  useEffect(() => {
    requestRolesFeed(send, liveSessionId);
  }, [liveSessionId]);

  return useSyncExternalStore(subscribe, () => state);
}
