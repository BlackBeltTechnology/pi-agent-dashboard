/**
 * Transport seam of the frame: how envelopes leave to / arrive from the parent. The real one is
 * `window.parent.postMessage`; tests and `?mock=1` use in-memory transports.
 * See change: add-welcome-tutorial (task 3.2).
 */
import type { HomeParentMessage } from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";
import { frameEnvelope, parseHomeParentMessage, type WelcomeFrameMessage } from "./protocol";

export interface HomeTransport {
  /** Frame → parent. */
  send(msg: WelcomeFrameMessage): void;
  /** Parent → frame. Returns an unsubscribe function. */
  subscribe(listener: (msg: HomeParentMessage) => void): () => void;
}

/**
 * Real transport. The frame has an opaque origin, so `"*"` is the only `targetOrigin` that reaches
 * the parent; incoming messages count only when `event.source` IS the parent window.
 */
export function createWindowTransport(win: Window = window): HomeTransport {
  return {
    send(msg) {
      win.parent.postMessage(frameEnvelope(msg), "*");
    },
    subscribe(listener) {
      const onMessage = (e: MessageEvent) => {
        if (e.source !== win.parent) return;
        const msg = parseHomeParentMessage(e.data);
        if (msg) listener(msg);
      };
      win.addEventListener("message", onMessage);
      return () => win.removeEventListener("message", onMessage);
    },
  };
}
