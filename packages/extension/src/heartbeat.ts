/**
 * Single builder for `session_heartbeat` (periodic send, reconnect-heal send and
 * every immediate send share it). Carries `agentRunning`, `settling` (true from
 * `agent_end` until `agent_settled`), `backgroundWork` (collected by a
 * synchronous `dashboard:background-work` probe whose responders PUSH entries,
 * never assign) and `sampledAt` (bridge clock at collection). The watchdog
 * reads neither `settling` nor `backgroundWork`.
 * See change: fix-reload-during-run (D2/D3).
 */
import { BACKGROUND_WORK_CHANGED, BACKGROUND_WORK_PROBE, type BackgroundWorkEntry } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";

export interface HeartbeatDeps {
  events: {
    emit: (channel: string, data: unknown) => void;
    on: (channel: string, handler: (data: unknown) => void) => (() => void) | void;
  };
  send: (msg: Record<string, unknown>) => void;
  sessionId: () => string;
  isAgentRunning: () => boolean;
  now?: () => number;
}

export interface Heartbeat {
  /** Build a heartbeat frame; `extra` (e.g. metrics) is merged in. Samples now. */
  build(extra?: Record<string, unknown>): Record<string, unknown>;
  /** Build and send one immediately. */
  sendNow(): void;
  setSettling(settling: boolean): void;
  isSettling(): boolean;
  /** Synchronous probe of the additive background-work channel. */
  probe(): BackgroundWorkEntry[];
  /** Subscribe to `dashboard:background-work-changed` -> `sendNow`. Returns the disposer. */
  listen(isActive?: () => boolean): () => void;
}

export function createHeartbeat(deps: HeartbeatDeps): Heartbeat {
  let settling = false;
  const now = deps.now ?? Date.now;

  function probe(): BackgroundWorkEntry[] {
    const payload: { entries: BackgroundWorkEntry[] } = { entries: [] };
    try {
      deps.events.emit(BACKGROUND_WORK_PROBE, payload);
    } catch { /* a throwing responder must not break the heartbeat */ }
    return payload.entries;
  }

  function build(extra?: Record<string, unknown>): Record<string, unknown> {
    const backgroundWork = probe();
    return {
      type: "session_heartbeat",
      sessionId: deps.sessionId(),
      // `=== true`: optional flag must not serialize away. See change: fix-stuck-streaming-status-latch.
      agentRunning: deps.isAgentRunning() === true,
      settling,
      backgroundWork,
      sampledAt: now(),
      ...extra,
    };
  }

  function sendNow(): void {
    deps.send(build());
  }

  return {
    build,
    sendNow,
    setSettling: (s) => { settling = s; },
    isSettling: () => settling,
    probe,
    listen: (isActive) => {
      const off = deps.events.on(BACKGROUND_WORK_CHANGED, () => {
        if (!isActive || isActive()) sendNow();
      });
      return typeof off === "function" ? off : () => {};
    },
  };
}
