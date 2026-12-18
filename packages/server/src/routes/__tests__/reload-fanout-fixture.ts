/**
 * Shared fixture for the fire-and-forget reload fan-out (`reloadConnectedSessions`)
 * used by the pi-settings / pi-retry route tests. Mirrors server.ts: per target,
 * `classifyReload` decides synchronously (started vs queued) and the route never
 * awaits a respawn. Two sessions: `idle` and `flow` (running a flow); `respawn`
 * never resolves. See change: fix-reload-during-run (test-plan #E19).
 */
import { vi } from "vitest";
import { classifyReload, type DispatchReloadContext } from "../../rpc-keeper/dispatch-reload.js";
import { _setReloadLiveness } from "../../rpc-keeper/reload-liveness.js";

export function createFireAndForgetReload() {
  _setReloadLiveness("idle", { everConnected: true });
  _setReloadLiveness("flow", {
    everConnected: true,
    capable: true,
    working: true,
    backgroundWork: [{ kind: "flow", count: 1 }],
  });
  const respawn = vi.fn(() => new Promise<"completed">(() => {}));
  const feedback: Array<{ sessionId: string; status: string }> = [];
  const ctx: DispatchReloadContext = {
    headlessPidRegistry: { getPid: () => 1, listSessions: () => [] },
    getSession: () => ({ status: "idle" }),
    isSessionConnected: () => true,
    sendToSession: () => true,
    respawn,
    emitCommandFeedback: (sessionId, _command, status) => feedback.push({ sessionId, status }),
    serverStartedAt: 0,
  };
  const reloadConnectedSessions = (trigger?: string) => {
    let reloadedSessions = 0;
    let deferredSessions = 0;
    for (const id of ["idle", "flow"]) {
      const c = classifyReload(id, ctx, { trigger });
      if ("queued" in c) deferredSessions++;
      else {
        reloadedSessions++;
        c.started.catch(() => {});
      }
    }
    return { reloadedSessions, deferredSessions };
  };
  return { reloadConnectedSessions, respawn, feedback };
}
