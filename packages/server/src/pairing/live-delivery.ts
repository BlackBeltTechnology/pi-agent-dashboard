/**
 * Per-socket delivery policy for live `event` frames (change:
 * reduce-live-stream-bandwidth, D1–D4).
 *
 * A browser declares which transcripts it shows. For a socket that declared, a
 * streaming snapshot of any OTHER session is held; a newer one replaces it, and
 * the latest is sent at the end of a fixed window or as soon as something that
 * must follow it is about to be sent. Every other frame passes through. A
 * socket that never declared is untouched.
 */
import type { EventMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { isTextSnapshot, isThinkingUpdate } from "@blackbelt-technology/pi-dashboard-shared/collapse-snapshot-runs.js";

/** Longest time a snapshot is held, counted from the first one held. */
export const HOLD_WINDOW_MS = 2_000;
/** Declared session ids kept per socket (untrusted input). */
export const MAX_VISIBLE_TRANSCRIPTS = 64;

interface HeldSnapshot {
  frame: EventMessage;
  /** `seq` of the first snapshot held; lower than `frame.seq` once one was omitted. */
  firstSeq: number;
  timer: ReturnType<typeof setTimeout>;
}

interface DeclaredSocket {
  visible: ReadonlySet<string>;
  /** sessionId → its held snapshot. */
  held: Map<string, HeldSnapshot>;
}

export interface LiveDelivery<S extends object> {
  /** Replace the socket's on-screen set (raw wire value; not a list → ignored). */
  declare(socket: S, sessionIds: unknown): void;
  /** Send a live event, or hold it when it is a snapshot of a hidden transcript. */
  deliver(socket: S, frame: EventMessage): void;
  /** Send the held snapshot now: call before any other frame that must follow it. */
  release(socket: S, sessionId: string): void;
  /** Drop the held snapshot: the stream restarts and a replay covers it. */
  discard(socket: S, sessionId: string): void;
  /** The frame as this socket should get it (duplicated content removed if it declared). */
  shape(socket: S, frame: EventMessage): EventMessage;
  /** Drop all state of a closed socket. */
  forget(socket: S): void;
  /** Snapshots superseded while held, since boot. */
  omittedSnapshots(): number;
}

/** `message_update` without the content the client reducer never reads. */
function slim(frame: EventMessage): EventMessage {
  const { event } = frame;
  if (event.eventType !== "message_update") return frame;
  const data = { ...event.data };
  const update = data.assistantMessageEvent;
  if (update && typeof update === "object") {
    const { partial: _partial, ...rest } = update as Record<string, unknown>;
    data.assistantMessageEvent = rest;
  }
  if (isThinkingUpdate(event)) delete data.message;
  return { ...frame, event: { ...event, data } };
}

export function createLiveDelivery<S extends object>(send: (socket: S, frame: EventMessage) => void): LiveDelivery<S> {
  const sockets = new Map<S, DeclaredSocket>();
  let omitted = 0;

  function take(socket: S, sessionId: string): HeldSnapshot | undefined {
    const held = sockets.get(socket)?.held;
    const entry = held?.get(sessionId);
    if (!entry) return undefined;
    clearTimeout(entry.timer);
    held?.delete(sessionId);
    return entry;
  }

  function release(socket: S, sessionId: string): void {
    const entry = take(socket, sessionId);
    if (!entry) return;
    const { frame, firstSeq } = entry;
    send(socket, slim(firstSeq < frame.seq ? { ...frame, coalescedFrom: firstSeq } : frame));
  }

  function shape(socket: S, frame: EventMessage): EventMessage {
    return sockets.has(socket) ? slim(frame) : frame;
  }

  return {
    declare(socket, sessionIds) {
      if (!Array.isArray(sessionIds)) return;
      const visible = new Set(
        sessionIds.filter((id): id is string => typeof id === "string").slice(0, MAX_VISIBLE_TRANSCRIPTS),
      );
      const state = sockets.get(socket);
      if (!state) {
        sockets.set(socket, { visible, held: new Map() });
        return;
      }
      state.visible = visible;
      for (const sessionId of [...state.held.keys()]) {
        if (visible.has(sessionId)) release(socket, sessionId);
      }
    },

    deliver(socket, frame) {
      const state = sockets.get(socket);
      const { sessionId } = frame;
      if (!state || state.visible.has(sessionId) || !isTextSnapshot(frame.event)) {
        release(socket, sessionId);
        send(socket, shape(socket, frame));
        return;
      }
      const entry = state.held.get(sessionId);
      if (entry) {
        entry.frame = frame;
        omitted++;
        return;
      }
      const timer = setTimeout(() => release(socket, sessionId), HOLD_WINDOW_MS);
      timer.unref?.();
      state.held.set(sessionId, { frame, firstSeq: frame.seq, timer });
    },

    release,

    discard(socket, sessionId) {
      take(socket, sessionId);
    },

    shape,

    forget(socket) {
      for (const { timer } of sockets.get(socket)?.held.values() ?? []) clearTimeout(timer);
      sockets.delete(socket);
    },

    omittedSnapshots: () => omitted,
  };
}
