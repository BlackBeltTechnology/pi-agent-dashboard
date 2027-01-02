import { clearSessionEvents } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import type { ImageContent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { SessionState } from "../lib/chat/event-reducer.js";
import type { HistoryGapState } from "../lib/chat/history-gap.js";
import {
  clearLoadingHistory,
  type LoadingHistorySetter,
  type LoadingHistoryTimersRef,
} from "../lib/replay/loading-history.js";
import type { ReplayPersister } from "../lib/replay/replay-persist.js";
import {
  createSessionEvictor,
  DEFAULT_MAX_RETAINED_SESSIONS,
  DEFAULT_UNSELECTED_TTL_MS,
} from "../lib/replay/session-evictor.js";
import { hasSessionPromptDraft } from "../lib/state/prompt-draft-storage.js";

export interface UseSessionSubscriptionEvictionOptions {
  selectedId: string | undefined;
  status: string;
  drafts: Map<string, string>;
  pendingImagesMap: Map<string, ImageContent[]>;
  subscribedRef: React.MutableRefObject<Set<string>>;
  maxSeqMapRef: React.MutableRefObject<Map<string, number>>;
  rehydratedRef: React.MutableRefObject<Set<string>>;
  replayPersisterRef: React.MutableRefObject<ReplayPersister>;
  historyGapsRef: React.MutableRefObject<Map<string, HistoryGapState>>;
  setHistoryGaps: React.Dispatch<React.SetStateAction<Map<string, HistoryGapState>>>;
  loadingHistoryTimersRef: LoadingHistoryTimersRef;
  setLoadingHistory: LoadingHistorySetter;
  replayInFlightTimersRef: LoadingHistoryTimersRef;
  setReplayInFlight: LoadingHistorySetter;
  clearHistoryLoadFailed: (sessionId: string) => void;
  setSessionStates: React.Dispatch<React.SetStateAction<Map<string, SessionState>>>;
  send: (msg: { type: "unsubscribe"; sessionId: string }) => void;
  purgeSessionQueuesRef?: React.MutableRefObject<((sessionId: string) => void) | null>;
  pluginSubscribedRef?: React.MutableRefObject<Set<string>>;
  subscribeGenRef?: React.MutableRefObject<Map<string, number>>;
  maxRetained?: number;
  ttlMs?: number;
}

export function useSessionSubscriptionEviction({
  selectedId,
  status,
  drafts,
  pendingImagesMap,
  subscribedRef,
  maxSeqMapRef,
  rehydratedRef,
  replayPersisterRef,
  historyGapsRef,
  setHistoryGaps,
  loadingHistoryTimersRef,
  setLoadingHistory,
  replayInFlightTimersRef,
  setReplayInFlight,
  clearHistoryLoadFailed,
  setSessionStates,
  send,
  purgeSessionQueuesRef,
  pluginSubscribedRef,
  subscribeGenRef,
  maxRetained = DEFAULT_MAX_RETAINED_SESSIONS,
  ttlMs = DEFAULT_UNSELECTED_TTL_MS,
}: UseSessionSubscriptionEvictionOptions): { trackSubscription: (sid: string) => void } {
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const statusRef = useRef(status);
  statusRef.current = status;
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;
  const pendingImagesMapRef = useRef(pendingImagesMap);
  pendingImagesMapRef.current = pendingImagesMap;
  const sendRef = useRef(send);
  sendRef.current = send;
  const clearHistoryLoadFailedRef = useRef(clearHistoryLoadFailed);
  clearHistoryLoadFailedRef.current = clearHistoryLoadFailed;

  const evictor = useMemo(
    () =>
      createSessionEvictor({
        maxRetained,
        ttlMs,
        isPinned: (sid) =>
          sid === selectedIdRef.current ||
          Boolean(pluginSubscribedRef?.current.has(sid)) ||
          (draftsRef.current.get(sid)?.length ?? 0) > 0 ||
          (pendingImagesMapRef.current.get(sid)?.length ?? 0) > 0 ||
          hasSessionPromptDraft(sid),
        onEvict: (sid) => {
          if (subscribeGenRef) {
            subscribeGenRef.current.set(sid, (subscribeGenRef.current.get(sid) ?? 0) + 1);
          }
          purgeSessionQueuesRef?.current?.(sid);
          if (subscribedRef.current.has(sid)) {
            subscribedRef.current.delete(sid);
            if (statusRef.current === "connected") {
              sendRef.current({ type: "unsubscribe", sessionId: sid });
            }
          }
          maxSeqMapRef.current.delete(sid);
          rehydratedRef.current.delete(sid);
          void replayPersisterRef.current.release(sid);
          clearSessionEvents(sid);
          clearLoadingHistory(setLoadingHistory, loadingHistoryTimersRef, sid);
          clearLoadingHistory(setReplayInFlight, replayInFlightTimersRef, sid);
          clearHistoryLoadFailedRef.current(sid);
          historyGapsRef.current.delete(sid);
          setHistoryGaps((prev) => {
            if (!prev.has(sid)) return prev;
            const next = new Map(prev);
            next.delete(sid);
            return next;
          });
          setSessionStates((prev) => {
            if (!prev.has(sid)) return prev;
            const next = new Map(prev);
            next.delete(sid);
            return next;
          });
        },
      }),
    [
      maxRetained,
      ttlMs,
      subscribedRef,
      maxSeqMapRef,
      rehydratedRef,
      replayPersisterRef,
      historyGapsRef,
      setHistoryGaps,
      loadingHistoryTimersRef,
      setLoadingHistory,
      replayInFlightTimersRef,
      setReplayInFlight,
      setSessionStates,
      purgeSessionQueuesRef,
      pluginSubscribedRef,
      subscribeGenRef,
    ],
  );

  useEffect(() => {
    evictor.setActive(selectedIdRef.current);
    for (const sid of subscribedRef.current) {
      if (pluginSubscribedRef?.current.has(sid)) continue;
      if (sid !== selectedIdRef.current) {
        evictor.track(sid);
      }
    }
    if (
      selectedIdRef.current &&
      subscribedRef.current.has(selectedIdRef.current) &&
      !pluginSubscribedRef?.current.has(selectedIdRef.current)
    ) {
      evictor.track(selectedIdRef.current);
    }
    return () => evictor.dispose();
  }, [evictor, subscribedRef, pluginSubscribedRef]);

  useEffect(() => {
    evictor.setActive(selectedId);
  }, [evictor, selectedId]);

  useEffect(() => {
    draftsRef.current = drafts;
    pendingImagesMapRef.current = pendingImagesMap;
    evictor.sweep();
  }, [evictor, drafts, pendingImagesMap]);

  const trackSubscription = useCallback((sid: string) => evictor.track(sid), [evictor]);

  return { trackSubscription };
}
