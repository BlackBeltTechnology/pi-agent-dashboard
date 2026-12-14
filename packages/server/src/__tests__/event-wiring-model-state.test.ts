/**
 * Event wiring: the session's context window is bound to its model and reconciled
 * after every register, model_update, model_select and live turn_end.
 * Harness: the `wireEvents` rig of `event-wiring-core.test.ts`.
 * See change: authoritative-context-window (test-plan #E11-#E17).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const settled = vi.hoisted(() => ({ map: null as Map<string, { contextWindow: number; defaulted: boolean }> | null }));
vi.mock("../model-proxy/settled-model-windows.js", () => ({
  getSettledModelWindows: () => settled.map,
  setSettledModelWindows: () => {},
}));

import { wireEvents } from "../event-wiring.js";
import { createBrowserGateway } from "../pairing/browser-gateway.js";
import { createPendingForkRegistry } from "../pending/pending-fork-registry.js";
import { createMemoryEventStore } from "../persistence/memory-event-store.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";
import { makeFakeDirectoryService } from "./helpers/load-fixtures.js";

const M1 = "anthropic/claude-opus-4";
const M2 = "openai/gpt-5";

function makeRig() {
  const sessionManager = createMemorySessionManager();
  const eventStore = createMemoryEventStore(() => false);
  const piGateway = {
    start: vi.fn(), stop: vi.fn(), sendToSession: vi.fn(), getConnectedSessionIds: vi.fn(() => []),
    isSessionConnected: vi.fn(() => true), onEvent: vi.fn(),
  } as any;
  const browserGateway = createBrowserGateway(sessionManager, eventStore, piGateway);
  const broadcast = vi.spyOn(browserGateway, "broadcastSessionUpdated");
  wireEvents({
    sessionManager, eventStore, piGateway, browserGateway,
    sessionOrderManager: {
      insert: vi.fn(), remove: vi.fn(), getOrder: vi.fn(() => []), reorder: vi.fn(),
      getAllOrders: vi.fn(() => ({})), moveToFront: vi.fn(), rekey: vi.fn(),
    } as any,
    preferencesStore: {
      getPinnedDirectories: () => [], setPinnedDirectories: () => {}, getSessionOrder: () => ({}),
      setSessionOrder: () => {}, getAutoNameSessions: () => false,
    } as any,
    pendingForkRegistry: createPendingForkRegistry(),
    directoryService: makeFakeDirectoryService().service as any,
    knownSessionIds: new Set<string>(),
    pendingDashboardSpawns: new Map<string, number>(),
    viewedSessionTracker: browserGateway.viewedSessionTracker,
  });
  const send = (sessionId: string, msg: Record<string, unknown>) => piGateway.onEvent!(sessionId, { sessionId, ...msg } as any);
  const seed = (extra: Record<string, unknown> = {}) => {
    sessionManager.register({ id: "s1", cwd: "/repo", source: "cli", startedAt: 1, model: M1 } as any);
    sessionManager.update("s1", { model: M1, ...extra } as any);
    return sessionManager.get("s1")!;
  };
  const lastBroadcast = () => broadcast.mock.calls.filter((c) => c[0] === "s1").map((c) => c[1] as any);
  const statsEvents = () =>
    eventStore.getEvents("s1", 0).map((e: any) => e.event ?? e).filter((e: any) => e.eventType === "stats_update");
  return { sessionManager, send, seed, lastBroadcast, browserGateway, statsEvents };
}

const bridgeWindow = (contextWindow: number, model = M1) => ({
  contextWindow, contextWindowSource: "bridge" as const, contextWindowModel: model,
});

const turnEnd = (extra: Record<string, unknown>, contextUsage?: Record<string, unknown>, replay?: boolean) => ({
  type: "event_forward",
  ...(replay ? { replay: true } : {}),
  event: {
    eventType: "turn_end",
    timestamp: 1,
    data: {
      message: { usage: { input: 10, output: 5, cost: { total: 0.5 } } },
      ...(contextUsage ? { contextUsage } : {}),
      ...extra,
    },
  },
});

beforeEach(() => {
  settled.map = null;
});

describe("model binding of the context window", () => {
  it("E11: model_update without a window re-resolves from the registry, even after pi-gateway pre-wrote `model`", () => {
    settled.map = new Map([[M2, { contextWindow: 200_000, defaulted: false }]]);
    const r = makeRig();
    r.seed(bridgeWindow(1_000_000));
    // pi-gateway writes `model` before event-wiring sees the message.
    r.sessionManager.update("s1", { model: M2 });
    r.send("s1", { type: "model_update", model: M2 });
    expect(r.sessionManager.get("s1")).toMatchObject({
      contextWindow: 200_000, contextWindowSource: "registry", contextWindowModel: M2,
    });
    expect(r.lastBroadcast().at(-1)).toMatchObject({ model: M2, contextWindow: 200_000 });
  });

  it("model_update carrying a valid bridge window applies it at bridge rank", () => {
    const r = makeRig();
    r.seed();
    r.send("s1", { type: "model_update", model: M1, contextWindow: 400_000 });
    expect(r.sessionManager.get("s1")).toMatchObject({
      contextWindow: 400_000, contextWindowSource: "bridge", contextWindowModel: M1,
    });
  });

  it("model_update with a malformed window ignores it and falls back", () => {
    const r = makeRig();
    r.seed();
    r.send("s1", { type: "model_update", model: M1, contextWindow: -5 });
    expect(r.sessionManager.get("s1")).toMatchObject({ contextWindow: 200_000, contextWindowSource: "heuristic" });
  });

  it("E12: a live model_select re-resolves the window, normally and inside the replay-skip window; exitReplay publishes it", () => {
    settled.map = new Map([[M2, { contextWindow: 200_000, defaulted: false }]]);
    const r = makeRig();
    r.seed(bridgeWindow(1_000_000));
    const select = (model: string) => ({
      type: "event_forward",
      event: { eventType: "model_select", timestamp: 1, data: { model: { provider: model.split("/")[0], id: model.split("/")[1] } } },
    });

    // Normal live branch.
    r.send("s1", select(M2));
    expect(r.sessionManager.get("s1")).toMatchObject({ model: M2, contextWindow: 200_000, contextWindowSource: "registry" });
    expect(r.lastBroadcast().at(-1)).toMatchObject({ model: M2, contextWindow: 200_000 });

    // Back to M1 live; then a register opens a replay window whose skip branch handles the next select.
    r.sessionManager.update("s1", { model: M1, ...bridgeWindow(1_000_000) });
    r.send("s1", { type: "session_register", model: M1, cwd: "/repo", source: "cli", eventCount: 0, leafEntryId: undefined });
    r.send("s1", select(M2));
    expect(r.sessionManager.get("s1")).toMatchObject({ model: M2, contextWindow: 200_000, contextWindowModel: M2 });
    // Inside the replay window nothing was broadcast; the exit publishes the re-resolved window.
    r.send("s1", { type: "replay_complete" });
    expect(r.lastBroadcast().at(-1)).toMatchObject({ model: M2, contextWindow: 200_000 });
  });

  it("E13: a register with a different model re-resolves the stale window", () => {
    const r = makeRig();
    r.seed(bridgeWindow(1_000_000));
    r.sessionManager.update("s1", { model: M2 });
    r.send("s1", { type: "session_register", model: M2, cwd: "/repo", source: "cli" });
    const s = r.sessionManager.get("s1")!;
    expect(s.contextWindowModel).toBe(M2);
    expect(s.contextWindow).not.toBe(1_000_000);
    expect(s.contextWindowSource).toBe("heuristic");
  });

  it("E14: an idle session shows the true window from register, with an empty registry", () => {
    const r = makeRig();
    r.sessionManager.register({ id: "s1", cwd: "/repo", source: "cli", startedAt: 1 } as any);
    r.sessionManager.update("s1", { model: M1 });
    r.send("s1", { type: "session_register", model: M1, contextWindow: 1_000_000, cwd: "/repo", source: "cli" });
    r.sessionManager.update("s1", { contextTokens: 50_000 });
    expect(r.sessionManager.get("s1")).toMatchObject({
      contextWindow: 1_000_000, contextWindowSource: "bridge", contextTokens: 50_000,
    });
  });

  it("E17: an old bridge (no contextWindow) against a settled registry gets the registry window", () => {
    settled.map = new Map([[M1, { contextWindow: 1_000_000, defaulted: false }]]);
    const r = makeRig();
    r.seed();
    expect(() => r.send("s1", { type: "session_register", model: M1, cwd: "/repo", source: "cli" })).not.toThrow();
    expect(r.sessionManager.get("s1")).toMatchObject({ contextWindow: 1_000_000, contextWindowSource: "registry" });
  });
});

describe("turn_end window handling", () => {
  it("E15: a replayed turn_end accumulates tokens and cost but never sets the window", () => {
    const r = makeRig();
    r.seed(bridgeWindow(1_000_000));
    r.send("s1", turnEnd({}, { tokens: 10, contextWindow: 200_000 }, true));
    const s = r.sessionManager.get("s1")!;
    expect(s.tokensIn).toBe(10);
    expect(s.cost).toBe(0.5);
    expect(s.contextWindow).toBe(1_000_000);
    expect(s.contextWindowSource).toBe("bridge");
  });

  it("E16: a malformed live window is dropped; the synthesized stats_update carries the resolved window", () => {
    const r = makeRig();
    r.seed(bridgeWindow(1_000_000));
    r.send("s1", turnEnd({}, { tokens: 1234, contextWindow: -1 }));
    expect(r.sessionManager.get("s1")!.contextWindow).toBe(1_000_000);
    expect(r.sessionManager.get("s1")!.contextTokens).toBe(1234);
    expect(r.statsEvents().at(-1)?.data.contextUsage).toEqual({ tokens: 1234, contextWindow: 1_000_000 });
  });

  it("a valid live window is applied at bridge rank", () => {
    const r = makeRig();
    r.seed({ contextWindow: 200_000, contextWindowSource: "heuristic", contextWindowModel: M1 });
    r.send("s1", turnEnd({}, { tokens: 10, contextWindow: 1_000_000 }));
    expect(r.sessionManager.get("s1")).toMatchObject({ contextWindow: 1_000_000, contextWindowSource: "bridge" });
  });
});
