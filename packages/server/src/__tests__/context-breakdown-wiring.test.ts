/**
 * Audience of `context_breakdown(S)` === audience of `stats_update(S)`:
 * subscribers of the session only. Through the real `wireEvents` rig.
 *
 * Harness: `event-wiring-usage.test.ts`. test-plan #E48.
 * See change: add-context-breakdown-view (task 4.11).
 */
import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { wireEvents } from "../event-wiring.js";
import { createBrowserGateway } from "../pairing/browser-gateway.js";
import { createPendingForkRegistry } from "../pending/pending-fork-registry.js";
import { createMemoryEventStore } from "../persistence/memory-event-store.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";
import { mkBreakdown } from "./helpers/context-breakdown-fixtures.js";
import { makeFakeDirectoryService } from "./helpers/load-fixtures.js";

const fakeWs = () => {
  const ws: any = new EventEmitter();
  Object.assign(ws, { send: vi.fn(), close: vi.fn(), ping: vi.fn(), terminate: vi.fn(), readyState: 1, bufferedAmount: 0, OPEN: 1 });
  return ws;
};
const frames = (ws: any) => ws.send.mock.calls.map((c: any[]) => JSON.parse(String(c[0]))) as Array<Record<string, any>>;
const tick = () => new Promise((r) => setTimeout(r, 30));

describe("context_breakdown audience", () => {
  it("E48: recipients of context_breakdown(S-A) === recipients of stats_update(S-A)", async () => {
    const sessionManager = createMemorySessionManager();
    const eventStore = createMemoryEventStore(() => false);
    const piGateway = { start: vi.fn(), stop: vi.fn(), sendToSession: vi.fn(), getConnectedSessionIds: vi.fn(() => []), isSessionConnected: vi.fn(() => true), onEvent: vi.fn(), clearHostPressure: vi.fn() } as any;
    const browserGateway = createBrowserGateway(sessionManager, eventStore, piGateway);
    wireEvents({
      sessionManager, eventStore, piGateway, browserGateway,
      sessionOrderManager: { insert: vi.fn(), remove: vi.fn(), getOrder: vi.fn(() => []), reorder: vi.fn(), getAllOrders: vi.fn(() => ({})), moveToFront: vi.fn(), rekey: vi.fn() } as any,
      preferencesStore: { getPinnedDirectories: () => [], setPinnedDirectories: () => {}, getSessionOrder: () => ({}), setSessionOrder: () => {}, getAutoNameSessions: () => false } as any,
      pendingForkRegistry: createPendingForkRegistry(),
      directoryService: makeFakeDirectoryService().service,
      knownSessionIds: new Set<string>(),
      pendingDashboardSpawns: new Map<string, number>(),
    });
    for (const id of ["S-A", "S-B"]) sessionManager.register({ id, cwd: "/tmp/p", source: "cli", startedAt: 1 } as any);
    const [w1, w2, w3] = [fakeWs(), fakeWs(), fakeWs()];
    for (const w of [w1, w2, w3]) browserGateway.wss.emit("connection", w, {});
    w1.emit("message", Buffer.from(JSON.stringify({ type: "subscribe", sessionId: "S-A" })));
    w2.emit("message", Buffer.from(JSON.stringify({ type: "subscribe", sessionId: "S-B" })));
    await tick();
    for (const w of [w1, w2, w3]) w.send.mockClear();

    const send = (msg: object) => piGateway.onEvent("S-A", { sessionId: "S-A", ...msg });
    send({ type: "session_register", cwd: "/tmp/p", source: "cli" });
    send({ type: "replay_complete" });
    await tick();
    for (const w of [w1, w2, w3]) w.send.mockClear();
    send({ type: "event_forward", event: { eventType: "turn_end", timestamp: 1, data: { message: { role: "assistant", content: [], usage: { input: 5, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 10, cost: { total: 0.1 } } } } } });
    send(mkBreakdown("S-A"));
    await tick();

    const who = (pred: (f: Record<string, any>) => boolean) => [w1, w2, w3].map((w, i) => (frames(w).some(pred) ? i : -1)).filter((i) => i >= 0);
    const statsAudience = who((f) => f.type === "event" && f.event?.eventType === "stats_update");
    const breakdownAudience = who((f) => f.type === "context_breakdown");
    expect(statsAudience).toEqual([0]);
    expect(breakdownAudience).toEqual(statsAudience);
  });
});
