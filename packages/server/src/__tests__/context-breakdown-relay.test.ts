/**
 * `breakdownRelay` lifecycle through the real `wireEvents` rig: latest-wins for
 * a late browser, eviction on session death and on removal.
 *
 * Harness: `event-wiring-usage.test.ts` rig + `btw-gate-gateway.test.ts` sockets.
 * test-plan #E42 #E45 #E46. See change: add-context-breakdown-view (4.5, 4.8, 4.9).
 */
import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { wireEvents } from "../event-wiring.js";
import { createBrowserGateway } from "../pairing/browser-gateway.js";
import { createPendingForkRegistry } from "../pending/pending-fork-registry.js";
import { createMemoryEventStore } from "../persistence/memory-event-store.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";
import { makeFakeDirectoryService } from "./helpers/load-fixtures.js";
import { mkBreakdown } from "./helpers/context-breakdown-fixtures.js";

function makeRig() {
  const sessionManager = createMemorySessionManager();
  const eventStore = createMemoryEventStore(() => false);
  const piGateway = {
    start: vi.fn(), stop: vi.fn(), sendToSession: vi.fn(), getConnectedSessionIds: vi.fn(() => []),
    isSessionConnected: vi.fn(() => true), onEvent: vi.fn(), clearHostPressure: vi.fn(),
  } as any;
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
  sessionManager.register({ id: "S-A", cwd: "/tmp/p", source: "cli", startedAt: 1 } as any);
  const send = (sid: string, msg: object) => piGateway.onEvent(sid, { sessionId: sid, ...msg });
  return { sessionManager, eventStore, browserGateway, send };
}

function fakeWs() {
  const ws: any = new EventEmitter();
  Object.assign(ws, { send: vi.fn(), close: vi.fn(), ping: vi.fn(), terminate: vi.fn(), readyState: 1, bufferedAmount: 0, OPEN: 1 });
  return ws;
}
const frames = (ws: any) => ws.send.mock.calls.map((c: any[]) => JSON.parse(String(c[0]))) as Array<Record<string, any>>;
const breakdownFrames = (ws: any) => frames(ws).filter((f) => f.type === "context_breakdown");
const tick = () => new Promise((r) => setTimeout(r, 30));

async function attach(r: ReturnType<typeof makeRig>, sid: string) {
  const ws = fakeWs();
  r.browserGateway.wss.emit("connection", ws, {});
  ws.emit("message", Buffer.from(JSON.stringify({ type: "subscribe", sessionId: sid })));
  await tick();
  return ws;
}

describe("breakdownRelay lifecycle", () => {
  it("E42: a late browser receives exactly 1 frame, the latest (measuredAt 2000)", async () => {
    const r = makeRig();
    r.send("S-A", mkBreakdown("S-A", { measuredAt: 1000 }));
    r.send("S-A", mkBreakdown("S-A", { measuredAt: 2000 }));
    const ws = await attach(r, "S-A");
    const got = breakdownFrames(ws);
    expect(got).toHaveLength(1);
    expect(got[0].measuredAt).toBe(2000);
  });

  it("E45: session death evicts the breakdown; a later attach receives none", async () => {
    const r = makeRig();
    r.send("S-A", mkBreakdown("S-A"));
    expect(r.browserGateway.breakdownRelay.get("S-A")).toBeDefined();
    r.sessionManager.unregister("S-A");
    expect(r.browserGateway.breakdownRelay.get("S-A")).toBeUndefined();
    const ws = await attach(r, "S-A");
    expect(breakdownFrames(ws)).toHaveLength(0);
  });

  it("E46: onRemoved evicts the breakdown", () => {
    const r = makeRig();
    r.send("S-A", mkBreakdown("S-A"));
    r.sessionManager.remove("S-A");
    expect(r.browserGateway.breakdownRelay.get("S-A")).toBeUndefined();
  });
});
