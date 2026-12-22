import type { VisibleTranscriptsBrowserMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { useEffect } from "react";
import { subscribeVisibleTranscripts, visibleTranscriptIds } from "../lib/session/visible-transcripts.js";
import type { ConnectionStatus } from "./useWebSocket.js";

export interface UseVisibleTranscriptsDispatcherDeps {
  connectionStatus: ConnectionStatus;
  send: (msg: VisibleTranscriptsBrowserMessage) => void;
}

/**
 * Declare the on-screen transcripts to the server: on every (re)connect and on
 * every change while connected; none while the page is hidden. Changes of one
 * task are merged, so a session switch sends one declaration.
 * See change: reduce-live-stream-bandwidth (D5).
 */
export function useVisibleTranscriptsDispatcher({ connectionStatus, send }: UseVisibleTranscriptsDispatcherDeps): void {
  useEffect(() => {
    if (connectionStatus !== "connected") return;
    let lastDeclared: string | undefined;
    let queued = false;
    let active = true;

    const declare = () => {
      const sessionIds = document.visibilityState === "hidden" ? [] : visibleTranscriptIds();
      const key = JSON.stringify(sessionIds);
      if (key === lastDeclared) return;
      lastDeclared = key;
      send({ type: "visible_transcripts", sessionIds });
    };
    const schedule = () => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (active) declare();
      });
    };

    declare();
    const unsubscribe = subscribeVisibleTranscripts(schedule);
    document.addEventListener("visibilitychange", schedule);
    return () => {
      active = false;
      unsubscribe();
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [connectionStatus, send]);
}
