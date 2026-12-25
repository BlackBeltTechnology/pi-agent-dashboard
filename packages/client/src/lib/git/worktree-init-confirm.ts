/**
 * Browser half of `worktree_init_confirm` (change: worktree-init-confirm-over-ws, design D7): sends the
 * user's approval of a setup script over the dashboard socket and settles with the server's answer.
 *
 * A confirm always settles, exactly once: with the matching result, as `connection_lost` when the message
 * was not handed to an open socket or the socket / server went away, or as `confirm_timeout` after 15 s
 * (an older server, or a tier gate that dropped the message). It is never queued and never retried here.
 */
import type {
  BrowserToServerMessage,
  ServerToBrowserMessage,
  WorktreeInitConfirmCode,
  WorktreeInitConfirmMessage,
} from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { useEffect } from "react";
import type { SendVerdict } from "../../hooks/useWebSocket.js";
import { randomUuid } from "../util/random-uuid.js";

export type ConfirmFailureCode = WorktreeInitConfirmCode | "confirm_timeout" | "connection_lost";
export type ConfirmOutcome = { ok: true } | { ok: false; code: ConfirmFailureCode };

const CONFIRM_TIMEOUT_MS = 15_000;

type Send = (msg: BrowserToServerMessage) => SendVerdict;
type OnMessage = (handler: (msg: ServerToBrowserMessage) => void) => () => void;

let currentSend: Send | null = null;
const pending = new Map<string, (outcome: ConfirmOutcome) => void>();

function connect(onMessage: OnMessage, send: Send): () => void {
  currentSend = send;
  const off = onMessage((msg) => {
    if (msg.type !== "worktree_init_confirm_result") return;
    pending.get(msg.requestId)?.(msg.ok ? { ok: true } : { ok: false, code: msg.code ?? "internal_error" });
  });
  return () => {
    off();
    if (currentSend === send) currentSend = null;
    for (const settle of [...pending.values()]) settle({ ok: false, code: "connection_lost" });
  };
}

export const worktreeInitConfirm = {
  /** Wire to the socket; the returned disconnect settles every pending confirm as `connection_lost`. */
  connect,

  confirm(params: Omit<WorktreeInitConfirmMessage, "type" | "requestId">): Promise<ConfirmOutcome> {
    return new Promise((resolve) => {
      const requestId = randomUuid();
      const settle = (outcome: ConfirmOutcome): void => {
        clearTimeout(timer);
        pending.delete(requestId);
        resolve(outcome);
      };
      const timer = setTimeout(() => settle({ ok: false, code: "confirm_timeout" }), CONFIRM_TIMEOUT_MS);
      pending.set(requestId, settle);
      const verdict = currentSend?.({ type: "worktree_init_confirm", ...params, requestId });
      if (verdict?.status !== "handed") settle({ ok: false, code: "connection_lost" });
    });
  },
};

/**
 * App wiring. Reconnects when the socket or the server URL changes: on a server switch the new socket can
 * still be waiting for its ticket, so `ws` alone would settle a pending confirm too late.
 */
export function useWorktreeInitConfirmConnection({ onMessage, send, ws, wsUrl }: {
  onMessage: OnMessage;
  send: Send;
  ws: WebSocket | null;
  wsUrl: string;
}): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: `ws` and `wsUrl` are the triggers, see above.
  useEffect(() => connect(onMessage, send), [onMessage, send, ws, wsUrl]);
}
