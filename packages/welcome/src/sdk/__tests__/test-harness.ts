/** Shared test helper: an active client over a controllable in-memory transport. */
import type { HomeParentMessage } from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";
import { act } from "@testing-library/react";
import { createHomeClient, type HomeClient, setHomeClient } from "../client";
import type { WelcomeFrameMessage } from "../protocol";
import type { HomeTransport } from "../transport";

export interface Harness {
  client: HomeClient;
  sent: WelcomeFrameMessage[];
  /** Deliver a parent message to the frame (inside `act`). */
  emit(msg: HomeParentMessage): void;
  /** Answer the most recent `asset` request. */
  answerAsset(r: { ok: true; contentType?: string; bytes?: number[] } | { ok: false; error: "not-found" | "too-large" | "failed" }): void;
}

export function installHarness(initialLang = "en"): Harness {
  const sent: WelcomeFrameMessage[] = [];
  const listeners = new Set<(m: HomeParentMessage) => void>();
  const transport: HomeTransport = {
    send: (m) => void sent.push(m),
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  const client = createHomeClient({ transport, initialLang });
  setHomeClient(client);
  const emit = (msg: HomeParentMessage) => act(() => listeners.forEach((l) => l(msg)));
  return {
    client,
    sent,
    emit,
    answerAsset(r) {
      const req = [...sent].reverse().find((m) => m.type === "asset");
      if (req?.type !== "asset" || !req.id) throw new Error("no pending asset request");
      const path = req.payload.path;
      emit({
        type: "assetResult",
        id: req.id,
        payload: r.ok
          ? { ok: true, path, contentType: r.contentType ?? "image/webp", buffer: new Uint8Array(r.bytes ?? [1, 2, 3]).buffer }
          : { ok: false, path, error: r.error },
      });
    },
  };
}
