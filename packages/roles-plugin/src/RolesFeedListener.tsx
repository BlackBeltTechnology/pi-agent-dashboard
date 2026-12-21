/**
 * Always-mounted, zero-UI receiver of the global roles / models frames.
 *
 * Claimed on `shell-headless`, so every connected browser keeps the roles feed
 * current whether or not Settings is open, and refreshes it when the socket
 * (re)connects — a role change made during an outage would otherwise stay
 * stale while Settings stays open. Roles come from the feed route (no pi
 * session needed), models from a live pi session. The settings surface only
 * reads the store.
 *
 * Manifest claim: `{ "slot": "shell-headless", "component": "RolesFeedListener" }`.
 * See change: decouple-roles-plugin-bridge-wiring, extract-roles-from-core.
 */
import { useAllSessions, usePluginSend, useShellConnectionStatus } from "@blackbelt-technology/dashboard-plugin-runtime";
import { useEffect } from "react";
import { pickLiveSessionId, requestRolesFeed, useRolesFeedFrames } from "./useRolesFeed.js";

export function RolesFeedListener(): null {
  useRolesFeedFrames();
  const send = usePluginSend();
  const status = useShellConnectionStatus();
  const liveSessionId = pickLiveSessionId(useAllSessions() as ReadonlyArray<{ id: string; status?: string; driver?: string }>);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `send` is the shell's stable send; refresh on (re)connect or when the routing session changes.
  useEffect(() => {
    if (status === "connected") requestRolesFeed(send, liveSessionId);
  }, [status, liveSessionId]);

  return null;
}
