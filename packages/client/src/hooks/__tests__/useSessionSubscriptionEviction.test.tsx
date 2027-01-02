import type { ImageContent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { act, renderHook } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialState, type SessionState } from "../../lib/chat/event-reducer.js";
import type { HistoryGapState } from "../../lib/chat/history-gap.js";
import type { ReplayPersister } from "../../lib/replay/replay-persist.js";
import { DEFAULT_UNSELECTED_TTL_MS } from "../../lib/replay/session-evictor.js";
import { resetPromptDraftMemory, setPromptDraft } from "../../lib/state/prompt-draft-storage.js";
import { useSessionSubscriptionEviction } from "../useSessionSubscriptionEviction.js";

function makeHarness() {
  const send = vi.fn();
  const clearHistoryLoadFailed = vi.fn();
  const release = vi.fn(async () => {});
  const subscribedRef = { current: new Set<string>() };
  const maxSeqMapRef = { current: new Map<string, number>() };
  const rehydratedRef = { current: new Set<string>() };
  const replayPersisterRef = {
    current: {
      record: vi.fn(),
      seed: vi.fn(),
      drop: vi.fn(async () => {}),
      flush: vi.fn(async () => {}),
      resetBuffers: vi.fn(),
      abandon: vi.fn(),
      release,
    } as unknown as ReplayPersister,
  };
  const historyGapsRef = { current: new Map<string, HistoryGapState>() };
  const loadingHistoryTimersRef = { current: new Map<string, ReturnType<typeof setTimeout>>() };
  const replayInFlightTimersRef = { current: new Map<string, ReturnType<typeof setTimeout>>() };

  let sessionStates = new Map<string, SessionState>();
  const setSessionStates = vi.fn((updater: React.SetStateAction<Map<string, SessionState>>) => {
    sessionStates = typeof updater === "function" ? updater(sessionStates) : updater;
  });

  let historyGaps = new Map<string, HistoryGapState>();
  const setHistoryGaps = vi.fn((updater: React.SetStateAction<Map<string, HistoryGapState>>) => {
    historyGaps = typeof updater === "function" ? updater(historyGaps) : updater;
  });

  let loadingHistory = new Map<string, boolean>();
  const setLoadingHistory = vi.fn((updater: React.SetStateAction<Map<string, boolean>>) => {
    loadingHistory = typeof updater === "function" ? updater(loadingHistory) : updater;
  });

  let replayInFlight = new Map<string, boolean>();
  const setReplayInFlight = vi.fn((updater: React.SetStateAction<Map<string, boolean>>) => {
    replayInFlight = typeof updater === "function" ? updater(replayInFlight) : updater;
  });

  const subscribeSession = (sid: string, trackSubscription: (id: string) => void) => {
    subscribedRef.current.add(sid);
    maxSeqMapRef.current.set(sid, 10);
    rehydratedRef.current.add(sid);
    sessionStates.set(sid, createInitialState());
    historyGapsRef.current.set(sid, { gapCount: 1 } as HistoryGapState);
    historyGaps.set(sid, { gapCount: 1 } as HistoryGapState);
    trackSubscription(sid);
  };

  return {
    send,
    clearHistoryLoadFailed,
    release,
    subscribedRef,
    maxSeqMapRef,
    rehydratedRef,
    replayPersisterRef,
    historyGapsRef,
    loadingHistoryTimersRef,
    replayInFlightTimersRef,
    setSessionStates,
    setHistoryGaps,
    setLoadingHistory,
    setReplayInFlight,
    getSessionStates: () => sessionStates,
    getHistoryGaps: () => historyGaps,
    getLoadingHistory: () => loadingHistory,
    getReplayInFlight: () => replayInFlight,
    subscribeSession,
  };
}

describe("useSessionSubscriptionEviction", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetPromptDraftMemory();
  });

  afterEach(() => {
    resetPromptDraftMemory();
    vi.useRealTimers();
  });

  it("evicts unselected sessions after 5-minute TTL and cleans up all state", () => {
    const h = makeHarness();
    const { result, rerender } = renderHook(
      ({ selectedId, status }: { selectedId: string | undefined; status: string }) =>
        useSessionSubscriptionEviction({
          selectedId,
          status,
          drafts: new Map(),
          pendingImagesMap: new Map(),
          subscribedRef: h.subscribedRef,
          maxSeqMapRef: h.maxSeqMapRef,
          rehydratedRef: h.rehydratedRef,
          replayPersisterRef: h.replayPersisterRef,
          historyGapsRef: h.historyGapsRef,
          setHistoryGaps: h.setHistoryGaps,
          loadingHistoryTimersRef: h.loadingHistoryTimersRef,
          setLoadingHistory: h.setLoadingHistory,
          replayInFlightTimersRef: h.replayInFlightTimersRef,
          setReplayInFlight: h.setReplayInFlight,
          clearHistoryLoadFailed: h.clearHistoryLoadFailed,
          setSessionStates: h.setSessionStates,
          send: h.send,
        }),
      { initialProps: { selectedId: "s1", status: "connected" } },
    );

    act(() => {
      h.subscribeSession("s1", result.current.trackSubscription);
    });
    rerender({ selectedId: "s2", status: "connected" });
    act(() => {
      h.subscribeSession("s2", result.current.trackSubscription);
    });

    act(() => {
      vi.advanceTimersByTime(DEFAULT_UNSELECTED_TTL_MS);
    });

    expect(h.send).toHaveBeenCalledWith({ type: "unsubscribe", sessionId: "s1" });
    expect(h.subscribedRef.current.has("s1")).toBe(false);
    expect(h.maxSeqMapRef.current.has("s1")).toBe(false);
    expect(h.rehydratedRef.current.has("s1")).toBe(false);
    expect(h.release).toHaveBeenCalledWith("s1");
    expect(h.clearHistoryLoadFailed).toHaveBeenCalledWith("s1");
    expect(h.getSessionStates().has("s1")).toBe(false);
    expect(h.historyGapsRef.current.has("s1")).toBe(false);
    expect(h.getHistoryGaps().has("s1")).toBe(false);
  });

  it("evicts oldest unselected sessions beyond maxRetained=5 under rapid switching", () => {
    const h = makeHarness();
    const { result, rerender } = renderHook(
      ({ selectedId }: { selectedId: string | undefined }) =>
        useSessionSubscriptionEviction({
          selectedId,
          status: "connected",
          drafts: new Map(),
          pendingImagesMap: new Map(),
          subscribedRef: h.subscribedRef,
          maxSeqMapRef: h.maxSeqMapRef,
          rehydratedRef: h.rehydratedRef,
          replayPersisterRef: h.replayPersisterRef,
          historyGapsRef: h.historyGapsRef,
          setHistoryGaps: h.setHistoryGaps,
          loadingHistoryTimersRef: h.loadingHistoryTimersRef,
          setLoadingHistory: h.setLoadingHistory,
          replayInFlightTimersRef: h.replayInFlightTimersRef,
          setReplayInFlight: h.setReplayInFlight,
          clearHistoryLoadFailed: h.clearHistoryLoadFailed,
          setSessionStates: h.setSessionStates,
          send: h.send,
        }),
      { initialProps: { selectedId: "s1" } },
    );

    for (const id of ["s1", "s2", "s3", "s4", "s5", "s6"]) {
      rerender({ selectedId: id });
      act(() => {
        h.subscribeSession(id, result.current.trackSubscription);
      });
    }

    expect(h.send).toHaveBeenCalledWith({ type: "unsubscribe", sessionId: "s1" });
    expect(h.subscribedRef.current.has("s1")).toBe(false);
    expect(h.subscribedRef.current.has("s6")).toBe(true);
  });

  it("pins sessions with drafts, pending images, or prompt drafts, and evicts once cleared", () => {
    const h = makeHarness();
    const initialDrafts = new Map([["s1", "unsent text"]]);
    const initialImages = new Map<string, ImageContent[]>([
      ["s2", [{ type: "image", data: "abc", mimeType: "image/png" }]],
    ]);
    setPromptDraft("s3", "p1", { answer: "yes" });

    const { result, rerender } = renderHook(
      ({
        selectedId,
        drafts,
        pendingImagesMap,
      }: {
        selectedId: string | undefined;
        drafts: Map<string, string>;
        pendingImagesMap: Map<string, ImageContent[]>;
      }) =>
        useSessionSubscriptionEviction({
          selectedId,
          status: "connected",
          drafts,
          pendingImagesMap,
          subscribedRef: h.subscribedRef,
          maxSeqMapRef: h.maxSeqMapRef,
          rehydratedRef: h.rehydratedRef,
          replayPersisterRef: h.replayPersisterRef,
          historyGapsRef: h.historyGapsRef,
          setHistoryGaps: h.setHistoryGaps,
          loadingHistoryTimersRef: h.loadingHistoryTimersRef,
          setLoadingHistory: h.setLoadingHistory,
          replayInFlightTimersRef: h.replayInFlightTimersRef,
          setReplayInFlight: h.setReplayInFlight,
          clearHistoryLoadFailed: h.clearHistoryLoadFailed,
          setSessionStates: h.setSessionStates,
          send: h.send,
        }),
      { initialProps: { selectedId: "s1", drafts: initialDrafts, pendingImagesMap: initialImages } },
    );

    for (const id of ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8", "s9"]) {
      rerender({ selectedId: id, drafts: initialDrafts, pendingImagesMap: initialImages });
      act(() => {
        h.subscribeSession(id, result.current.trackSubscription);
      });
    }

    // s1, s2, s3 are pinned; s4 (outside the last 5 [s5..s9] and unpinned) was evicted.
    expect(h.subscribedRef.current.has("s1")).toBe(true);
    expect(h.subscribedRef.current.has("s2")).toBe(true);
    expect(h.subscribedRef.current.has("s3")).toBe(true);
    expect(h.subscribedRef.current.has("s4")).toBe(false);

    // Advance past TTL: pinned s1..s3 stay, s5 expires.
    act(() => {
      vi.advanceTimersByTime(DEFAULT_UNSELECTED_TTL_MS);
    });
    expect(h.subscribedRef.current.has("s1")).toBe(true);
    expect(h.subscribedRef.current.has("s5")).toBe(false);

    // Clear s1's draft → sweep() immediately evicts expired s1.
    rerender({ selectedId: "s9", drafts: new Map(), pendingImagesMap: initialImages });
    expect(h.subscribedRef.current.has("s1")).toBe(false);
  });

  it("does not send unsubscribe when disconnected and disposes timers on unmount", () => {
    const h = makeHarness();
    const { result, rerender, unmount } = renderHook(
      ({ selectedId, status }: { selectedId: string | undefined; status: string }) =>
        useSessionSubscriptionEviction({
          selectedId,
          status,
          drafts: new Map(),
          pendingImagesMap: new Map(),
          subscribedRef: h.subscribedRef,
          maxSeqMapRef: h.maxSeqMapRef,
          rehydratedRef: h.rehydratedRef,
          replayPersisterRef: h.replayPersisterRef,
          historyGapsRef: h.historyGapsRef,
          setHistoryGaps: h.setHistoryGaps,
          loadingHistoryTimersRef: h.loadingHistoryTimersRef,
          setLoadingHistory: h.setLoadingHistory,
          replayInFlightTimersRef: h.replayInFlightTimersRef,
          setReplayInFlight: h.setReplayInFlight,
          clearHistoryLoadFailed: h.clearHistoryLoadFailed,
          setSessionStates: h.setSessionStates,
          send: h.send,
        }),
      { initialProps: { selectedId: "s1", status: "disconnected" } },
    );

    act(() => {
      h.subscribeSession("s1", result.current.trackSubscription);
    });
    rerender({ selectedId: "s2", status: "disconnected" });
    act(() => {
      vi.advanceTimersByTime(DEFAULT_UNSELECTED_TTL_MS);
    });

    // Local cleanup happened, but no ws unsubscribe sent while disconnected.
    expect(h.subscribedRef.current.has("s1")).toBe(false);
    expect(h.send).not.toHaveBeenCalled();

    // Unmount clears remaining timers cleanly.
    act(() => {
      h.subscribeSession("s2", result.current.trackSubscription);
    });
    rerender({ selectedId: "s3", status: "connected" });
    unmount();
    act(() => {
      vi.advanceTimersByTime(DEFAULT_UNSELECTED_TTL_MS);
    });
    expect(h.send).not.toHaveBeenCalled();
  });

  it("calls purgeSessionQueuesRef on eviction", () => {
    const h = makeHarness();
    const purge = vi.fn();
    const purgeSessionQueuesRef = { current: purge };
    const { result, rerender } = renderHook(
      ({ selectedId }: { selectedId: string | undefined }) =>
        useSessionSubscriptionEviction({
          selectedId,
          status: "connected",
          drafts: new Map(),
          pendingImagesMap: new Map(),
          subscribedRef: h.subscribedRef,
          maxSeqMapRef: h.maxSeqMapRef,
          rehydratedRef: h.rehydratedRef,
          replayPersisterRef: h.replayPersisterRef,
          historyGapsRef: h.historyGapsRef,
          setHistoryGaps: h.setHistoryGaps,
          loadingHistoryTimersRef: h.loadingHistoryTimersRef,
          setLoadingHistory: h.setLoadingHistory,
          replayInFlightTimersRef: h.replayInFlightTimersRef,
          setReplayInFlight: h.setReplayInFlight,
          clearHistoryLoadFailed: h.clearHistoryLoadFailed,
          setSessionStates: h.setSessionStates,
          send: h.send,
          purgeSessionQueuesRef,
        }),
      { initialProps: { selectedId: "s1" } },
    );

    act(() => {
      h.subscribeSession("s1", result.current.trackSubscription);
    });
    rerender({ selectedId: "s2" });
    act(() => {
      vi.advanceTimersByTime(DEFAULT_UNSELECTED_TTL_MS);
    });

    expect(purge).toHaveBeenCalledWith("s1");
  });

  it("preserves initial selectedId tracking across React StrictMode double-mount and evicts after switching away", () => {
    const h = makeHarness();
    h.subscribedRef.current.add("s1");
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <React.StrictMode>{children}</React.StrictMode>
    );
    const { rerender } = renderHook(
      ({ selectedId }: { selectedId: string | undefined }) =>
        useSessionSubscriptionEviction({
          selectedId,
          status: "connected",
          drafts: new Map(),
          pendingImagesMap: new Map(),
          subscribedRef: h.subscribedRef,
          maxSeqMapRef: h.maxSeqMapRef,
          rehydratedRef: h.rehydratedRef,
          replayPersisterRef: h.replayPersisterRef,
          historyGapsRef: h.historyGapsRef,
          setHistoryGaps: h.setHistoryGaps,
          loadingHistoryTimersRef: h.loadingHistoryTimersRef,
          setLoadingHistory: h.setLoadingHistory,
          replayInFlightTimersRef: h.replayInFlightTimersRef,
          setReplayInFlight: h.setReplayInFlight,
          clearHistoryLoadFailed: h.clearHistoryLoadFailed,
          setSessionStates: h.setSessionStates,
          send: h.send,
        }),
      { initialProps: { selectedId: "s1" }, wrapper },
    );

    rerender({ selectedId: "s2" });
    act(() => {
      vi.advanceTimersByTime(DEFAULT_UNSELECTED_TTL_MS);
    });

    expect(h.subscribedRef.current.has("s1")).toBe(false);
    expect(h.send).toHaveBeenCalledWith({ type: "unsubscribe", sessionId: "s1" });
  });

  it("pins sessions in pluginSubscribedRef so open plugin panes are not evicted", () => {
    const h = makeHarness();
    const pluginSubscribedRef = { current: new Set<string>(["s1"]) };
    const { result, rerender } = renderHook(
      ({ selectedId }: { selectedId: string | undefined }) =>
        useSessionSubscriptionEviction({
          selectedId,
          status: "connected",
          drafts: new Map(),
          pendingImagesMap: new Map(),
          subscribedRef: h.subscribedRef,
          maxSeqMapRef: h.maxSeqMapRef,
          rehydratedRef: h.rehydratedRef,
          replayPersisterRef: h.replayPersisterRef,
          historyGapsRef: h.historyGapsRef,
          setHistoryGaps: h.setHistoryGaps,
          loadingHistoryTimersRef: h.loadingHistoryTimersRef,
          setLoadingHistory: h.setLoadingHistory,
          replayInFlightTimersRef: h.replayInFlightTimersRef,
          setReplayInFlight: h.setReplayInFlight,
          clearHistoryLoadFailed: h.clearHistoryLoadFailed,
          setSessionStates: h.setSessionStates,
          send: h.send,
          pluginSubscribedRef,
        }),
      { initialProps: { selectedId: "s1" } },
    );

    for (const id of ["s1", "s2", "s3", "s4", "s5", "s6", "s7"]) {
      rerender({ selectedId: id });
      act(() => {
        h.subscribeSession(id, result.current.trackSubscription);
      });
    }

    act(() => {
      vi.advanceTimersByTime(DEFAULT_UNSELECTED_TTL_MS);
    });

    expect(h.subscribedRef.current.has("s1")).toBe(true);
    expect(h.subscribedRef.current.has("s2")).toBe(false);
  });
});
