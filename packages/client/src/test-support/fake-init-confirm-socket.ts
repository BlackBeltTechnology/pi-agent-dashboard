/** A fake dashboard socket for `worktree_init_confirm`. See change: worktree-init-confirm-over-ws. */
import type {
  BrowserToServerMessage,
  ServerToBrowserMessage,
  WorktreeInitConfirmMessage,
} from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { act } from "@testing-library/react";
import type { SendVerdict } from "../hooks/useWebSocket.js";
import { type ConfirmFailureCode, worktreeInitConfirm } from "../lib/git/worktree-init-confirm.js";

export interface FakeInitConfirmSocket {
  /** Every confirm sent, in order. */
  sent: WorktreeInitConfirmMessage[];
  /** Answer the latest confirm. */
  answer(code?: ConfirmFailureCode): Promise<void>;
  /** The socket goes away. */
  disconnect(): void;
}

/** `autoOk`: answer every confirm with `ok: true` at once. */
export function connectFakeInitConfirmSocket({ autoOk = false }: { autoOk?: boolean } = {}): FakeInitConfirmSocket {
  const sent: WorktreeInitConfirmMessage[] = [];
  let handler: ((msg: ServerToBrowserMessage) => void) | null = null;
  const reply = (code?: ConfirmFailureCode): void => {
    const requestId = sent[sent.length - 1].requestId;
    handler?.({ type: "worktree_init_confirm_result", requestId, ok: !code, ...(code ? { code } : {}) } as ServerToBrowserMessage);
  };
  const send = (msg: BrowserToServerMessage): SendVerdict => {
    sent.push(msg as WorktreeInitConfirmMessage);
    if (autoOk) queueMicrotask(() => reply());
    return { status: "handed" };
  };
  const disconnect = worktreeInitConfirm.connect((h) => {
    handler = h;
    return () => {
      handler = null;
    };
  }, send);
  return { sent, answer: (code) => act(async () => reply(code)), disconnect };
}
