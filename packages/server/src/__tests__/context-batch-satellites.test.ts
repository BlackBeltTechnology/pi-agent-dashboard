/**
 * Consolidated context tiny satellite tests (merged from 4 files).
 */
import { applyBounds } from "../../../extension/src/context-breakdown/bounds.js";
import { createBreakdownRelay } from "../context-breakdown-relay.js";
import { wireEvents } from "../event-wiring.js";
import { createBrowserGateway } from "../pairing/browser-gateway.js";
import { createPendingForkRegistry } from "../pending/pending-fork-registry.js";
import { createMemoryEventStore } from "../persistence/memory-event-store.js";
import { createPiGateway } from "../pi/pi-gateway.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";
import { mkBreakdown, tool } from "./helpers/context-breakdown-fixtures.js";
import { makeFakeDirectoryService } from "./helpers/load-fixtures.js";
import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";

describe("context-breakdown-gateway.size-agreement", () => {
/**
 * The bridge bounds helper's output at exactly the 64 KiB UTF-8 limit is accepted
 * by the server gateway (both sides use the same byte unit; no envelope growth).
 * test-plan #E23. See change: add-context-breakdown-view (task 7.1).
 */

const gateways: Array<{ stop: () => void }> = [];
const sockets: WebSocket[] = [];
afterEach(() => {
  for (const ws of sockets.splice(0)) ws.terminate();
  for (const g of gateways.splice(0)) g.stop();
});
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("bounds helper ↔ server size gate agreement", () => {
  it("E23: bounds output of exactly 65,536 bytes is stored", async () => {
    const gw = createPiGateway(createMemorySessionManager(), { pingInterval: 0 });
    const relay = createBreakdownRelay({ sendToSubscribers: () => {} });
    gw.onEvent = (sid, msg) => { if (msg.type === "context_breakdown") relay.set(sid, msg as never); };
    gw.start(0, "127.0.0.1");
    gateways.push(gw);
    let addr = gw.address();
    for (let i = 0; typeof addr !== "number" && i < 300; i++) { await delay(10); addr = gw.address(); }

    // Pad to exactly 65,536 bytes: multi-byte tool names, then ASCII in `model`.
    const sizeOf = (m: unknown) => Buffer.byteLength(JSON.stringify(m), "utf8");
    const base = { ...mkBreakdown("S-A"), model: "" };
    const withTools = (tools: typeof base.tools) =>
      ({ ...base, tools, counts: { ...base.counts, tools: tools.length } }) as typeof base;
    const tools: typeof base.tools = [...base.tools];
    const padTool = (i: number, n: number) => ({ name: `${i}-${"≈".repeat(n)}`, kind: "unknown" as const, chars: 1 });
    while (tools.length < 290 && 65_536 - sizeOf(withTools(tools)) > 900) tools.push(padTool(tools.length, 190));
    const rest = 65_536 - sizeOf(withTools(tools));
    tools.push(padTool(tools.length, Math.max(1, Math.min(190, Math.floor((rest - 80) / 3)))));
    let bounded = withTools(tools);
    const rem = 65_536 - sizeOf(bounded);
    expect(rem).toBeGreaterThanOrEqual(0);
    expect(rem).toBeLessThanOrEqual(200);
    bounded = { ...bounded, model: "m".repeat(rem) };
    expect(sizeOf(bounded)).toBe(65_536);
    expect(applyBounds(bounded)).toEqual(bounded);

    const ws = new WebSocket(`ws://127.0.0.1:${addr}`);
    ws.on("error", () => {});
    sockets.push(ws);
    await new Promise<void>((res, rej) => { ws.once("open", () => res()); ws.once("error", rej); });
    ws.send(JSON.stringify({ type: "session_register", sessionId: "S-A", cwd: "/tmp/cb", source: "tui" }));
    await delay(100);
    ws.send(JSON.stringify(bounded));
    for (let i = 0; !relay.get("S-A") && i < 300; i++) await delay(10);
    expect(relay.get("S-A")).toEqual(bounded);
  });
});
});

describe("context-breakdown-not-persisted", () => {
/**
 * A breakdown never enters the event store, the connect snapshot, or the
 * persisted session record (tool names stay in the relay only).
 *
 * Harness: `browser-gateway-snapshot-on-connect.test.ts` / `context-breakdown-relay.test.ts` rig.
 * test-plan #E47. See change: add-context-breakdown-view (task 4.10).
 */

describe("context_breakdown is not persisted", () => {
  it("E47: 0 event-store entries; snapshot and session record lack the tool name", async () => {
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
    sessionManager.register({ id: "S-A", cwd: "/tmp/p", source: "cli", startedAt: 1 } as any);
    const send = (m: object) => piGateway.onEvent("S-A", { sessionId: "S-A", ...m });
    send({ type: "session_register", cwd: "/tmp/p", source: "cli" });
    send({ type: "replay_complete" });
    await new Promise((r) => setTimeout(r, 30));
    send(mkBreakdown("S-A", { tools: [tool("zz-marker-tool", 5)] }));
    await new Promise((r) => setTimeout(r, 30));
    expect(browserGateway.breakdownRelay.get("S-A")).toBeDefined(); // it did arrive

    // Connect a browser that does NOT subscribe: only the bootstrap snapshot frames.
    const ws: any = new EventEmitter();
    Object.assign(ws, { send: vi.fn(), close: vi.fn(), ping: vi.fn(), terminate: vi.fn(), readyState: 1, bufferedAmount: 0, OPEN: 1 });
    browserGateway.wss.emit("connection", ws, {});
    await new Promise((r) => setTimeout(r, 30));
    const wire = ws.send.mock.calls.map((c: any[]) => String(c[0])).join("\n");

    const stored = eventStore.getEvents("S-A", 0);
    expect(stored.filter((e) => (e.event as any).eventType === "context_breakdown")).toHaveLength(0);
    expect(JSON.stringify(stored)).not.toContain("zz-marker-tool");
    expect(wire).not.toContain("zz-marker-tool");
    expect(JSON.stringify(sessionManager.get("S-A"))).not.toContain("zz-marker-tool");
  });
});
});

describe("context-breakdown-relay", () => {
/**
 * `breakdownRelay` lifecycle through the real `wireEvents` rig: latest-wins for
 * a late browser, eviction on session death and on removal.
 *
 * Harness: `event-wiring-usage.test.ts` rig + `btw-gate-gateway.test.ts` sockets.
 * test-plan #E42 #E45 #E46. See change: add-context-breakdown-view (4.5, 4.8, 4.9).
 */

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
});

describe("context-breakdown-wiring", () => {
/**
 * Audience of `context_breakdown(S)` === audience of `stats_update(S)`:
 * subscribers of the session only. Through the real `wireEvents` rig.
 *
 * Harness: `event-wiring-usage.test.ts`. test-plan #E48.
 * See change: add-context-breakdown-view (task 4.11).
 */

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
});
