/**
 * App-level feed for off-screen `spawn_error` events. Mounted once at the top of the React tree;
 * reads from the `spawn-error-toast-bus` singleton and pushes each item (keyed by request id,
 * sticky) into the notification stack. Renders no DOM.
 * See changes: harden-worktree-spawn, addons-queue-strip-and-result-banners.
 */
import { useEffect } from "react";
import { notificationStack } from "../../lib/state/notification-stack.js";
import {
  dismissSpawnErrorToast,
  subscribeSpawnErrorToasts,
} from "../../lib/state/spawn-error-toast-bus.js";

const OWNER = "spawn-error";

export function SpawnErrorToastHost() {
  useEffect(() => {
    // stack key (request id, else item id) -> bus id last pushed under it
    const pushed = new Map<string, number>();
    const off = subscribeSpawnErrorToasts((entries) => {
      const live = new Set<string>();
      for (const e of entries) {
        const key = e.requestId ?? String(e.id);
        live.add(key);
        if (pushed.get(key) === e.id && notificationStack.has(OWNER, key)) continue;
        pushed.set(key, e.id);
        notificationStack.push({
          owner: OWNER,
          key,
          variant: "error",
          text: e.message,
          durationMs: 0,
          onDismiss: () => dismissSpawnErrorToast(e.id),
        });
      }
      for (const key of [...pushed.keys()]) {
        if (live.has(key)) continue;
        pushed.delete(key);
        notificationStack.remove(OWNER, key);
      }
    });
    return () => {
      off();
      notificationStack.removeOwner(OWNER);
    };
  }, []);
  return null;
}
