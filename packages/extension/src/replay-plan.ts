/**
 * Bridge side of the replay plan: ask the server on a reconnect whether it needs
 * the branch, and hold the connection's other frames until it answers.
 * See change: negotiate-bridge-replay (D2, D3).
 */
import { REPLAY_PLAN_FEATURE, type ReplayPlan } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";

/** Longest wait for a plan. Below the server's 5 s idle exit from replay mode. */
export const REPLAY_PLAN_WAIT_MS = 2_000;

interface HoldingConnection {
  holdFlush(finish: () => void, timeoutMs: number): () => void;
}

export interface ReplayPlanLink {
  /** Ask for a plan? Only an idle agent, and only a server that announced the feature. */
  shouldAsk(liveTailOpen: boolean): boolean;
  /** Call from `onReconnect`, after the register. `finish` runs once, or never when the socket closes first. */
  wait(connection: HoldingConnection, sessionId: string, finish: (plan: ReplayPlan) => void): void;
  /** Consumes `replay_plan`; only observes `dashboard_identity`. */
  onServerMessage(msg: unknown): boolean;
}

export function createReplayPlanLink(): ReplayPlanLink {
  let supported = false;
  let waiting: { sessionId: string; settle: (plan: ReplayPlan) => void } | undefined;
  return {
    shouldAsk: (liveTailOpen) => supported && !liveTailOpen,
    wait(connection, sessionId, finish) {
      let plan: ReplayPlan = "full";
      const release = connection.holdFlush(() => {
        waiting = undefined;
        finish(plan);
      }, REPLAY_PLAN_WAIT_MS);
      waiting = {
        sessionId,
        settle: (p) => {
          plan = p;
          release();
        },
      };
    },
    onServerMessage(raw) {
      const msg = raw as { type?: unknown; features?: unknown; sessionId?: unknown; plan?: unknown } | null;
      if (msg?.type === "dashboard_identity") {
        supported = Array.isArray(msg.features) && msg.features.includes(REPLAY_PLAN_FEATURE);
        return false;
      }
      if (msg?.type !== "replay_plan") return false;
      if (waiting?.sessionId === msg.sessionId) waiting?.settle(msg.plan === "none" ? "none" : "full");
      return true;
    },
  };
}
