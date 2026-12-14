/**
 * Browser half of the pipeline-trust web approval (change: dashboard-grant-pipeline-trust,
 * design D3/D7): the open-request queue, the refusals the server answered, and the
 * "trust was granted" signal the folder rows refetch on.
 *
 * Fed by the frames the server sends to capability-holding operate sockets
 * (`pipeline_trust_request` / `_state` / `_reply`); answers and opens leave over the same socket.
 * Memory only. `connect` is wired eagerly from App (this file stays tiny and Dialog-free), so a
 * snapshot frame that arrives before the lazy host chunk loads is not lost.
 */
import type {
  BrowserToServerMessage,
  PipelineTrustCode,
  PipelineTrustRequestMessage,
  ServerToBrowserMessage,
} from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { randomUuid } from "../util/random-uuid.js";

export interface PipelineTrustSnapshot {
  /** Open requests, oldest first; the host shows `queue[0]`. */
  readonly queue: readonly PipelineTrustRequestMessage[];
  /** The code the server refused this request's last answer with, by request id. */
  readonly refusals: Readonly<Record<string, PipelineTrustCode>>;
  /** The code the server refused an open with, by `clientRequestId`. */
  readonly openRefusals: Readonly<Record<string, PipelineTrustCode>>;
  /** Bumped on every `pipeline_trust_state` `approved`: folder rows refetch their status. */
  readonly approvedTick: number;
}

type Send = (msg: BrowserToServerMessage) => unknown;
type OnMessage = (handler: (msg: ServerToBrowserMessage) => void) => () => void;

const EMPTY: PipelineTrustSnapshot = { queue: [], refusals: {}, openRefusals: {}, approvedTick: 0 };

function without<T>(record: Readonly<Record<string, T>>, key: string): Readonly<Record<string, T>> {
  if (!(key in record)) return record;
  const { [key]: _dropped, ...rest } = record;
  return rest;
}

export class PipelineTrustStore {
  private snapshot: PipelineTrustSnapshot = EMPTY;
  private readonly listeners = new Set<() => void>();
  private send: Send | null = null;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): PipelineTrustSnapshot => this.snapshot;

  /** Feed from the socket's frames and answer over `send`; returns the disconnect. */
  connect(onMessage: OnMessage, send: Send): () => void {
    this.send = send;
    const off = onMessage((msg) => this.apply(msg));
    return () => {
      off();
      if (this.send === send) this.send = null;
    };
  }

  /** Apply a server frame; frames of other types are ignored. */
  apply(msg: ServerToBrowserMessage): void {
    if (msg.type === "pipeline_trust_request") {
      const { queue } = this.snapshot;
      const i = queue.findIndex((r) => r.id === msg.id);
      this.set({ queue: i < 0 ? [...queue, msg] : queue.map((r, j) => (j === i ? msg : r)) });
    } else if (msg.type === "pipeline_trust_state") {
      this.set({
        queue: this.snapshot.queue.filter((r) => r.id !== msg.id),
        refusals: without(this.snapshot.refusals, msg.id),
        approvedTick: this.snapshot.approvedTick + (msg.state === "approved" ? 1 : 0),
      });
    } else if (msg.type === "pipeline_trust_reply") {
      this.applyReply(msg);
    }
  }

  private applyReply(msg: Extract<ServerToBrowserMessage, { type: "pipeline_trust_reply" }>): void {
    const { id, clientRequestId, ok } = msg;
    const code = msg.code ?? "invalid_request";
    if (clientRequestId !== undefined && !ok) {
      this.set({ openRefusals: { ...this.snapshot.openRefusals, [clientRequestId]: code } });
    }
    // An ok reply to an OPEN echoes the new request's id after its `pipeline_trust_request` frame: the
    // request must stay queued (its dialog is what the open asked for). Only a RESPONSE reply settles it.
    if (id === undefined || clientRequestId !== undefined) return;
    if (ok) {
      this.set({ queue: this.snapshot.queue.filter((r) => r.id !== id), refusals: without(this.snapshot.refusals, id) });
    } else if (this.snapshot.queue.some((r) => r.id === id)) {
      this.set({ refusals: { ...this.snapshot.refusals, [id]: code } });
    }
  }

  /**
   * Answer a request. A denial leaves the queue at once (late answers are never sent twice);
   * an approval stays until the server settles it, so a refusal can be shown.
   */
  answer(id: string, decision: "approve" | "deny", phrase: string): void {
    if (!this.snapshot.queue.some((r) => r.id === id)) return;
    this.send?.({ type: "pipeline_trust_response", id, decision, phrase });
    this.set({
      refusals: without(this.snapshot.refusals, id),
      queue: decision === "deny" ? this.snapshot.queue.filter((r) => r.id !== id) : this.snapshot.queue,
    });
  }

  /** Remove a request from this browser only; nothing is sent (the desktop app decides it). */
  dismiss(id: string): void {
    this.set({ queue: this.snapshot.queue.filter((r) => r.id !== id), refusals: without(this.snapshot.refusals, id) });
  }

  /** "Review & trust": ask the server to open a request for `cwd`. Returns the `clientRequestId`. */
  open(cwd: string): string {
    const clientRequestId = randomUuid();
    this.set({ openRefusals: without(this.snapshot.openRefusals, clientRequestId) });
    this.send?.({ type: "pipeline_trust_open", cwd, clientRequestId });
    return clientRequestId;
  }

  /** Forget everything (socket closed: the next connect snapshot repopulates). */
  clear(): void {
    if (this.snapshot.queue.length === 0 && Object.keys(this.snapshot.refusals).length === 0) return;
    this.set({ queue: [], refusals: {} });
  }

  private set(patch: Partial<PipelineTrustSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const l of this.listeners) l();
  }
}

/** The app-wide store: wired by App, read by `PipelineTrustHost` and the OpenSpec folder rows. */
export const pipelineTrustStore = new PipelineTrustStore();
