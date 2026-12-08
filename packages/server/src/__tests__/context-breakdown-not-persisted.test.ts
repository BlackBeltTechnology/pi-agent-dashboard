/**
 * A breakdown never enters the event store, the connect snapshot, or the
 * persisted session record (tool names stay in the relay only).
 *
 * Harness: `browser-gateway-snapshot-on-connect.test.ts` / `context-breakdown-relay.test.ts` rig.
 * test-plan #E47. See change: add-context-breakdown-view (task 4.10).
 */
import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { wireEvents } from "../event-wiring.js";
import { createBrowserGateway } from "../pairing/browser-gateway.js";
import { createPendingForkRegistry } from "../pending/pending-fork-registry.js";
import { createMemoryEventStore } from "../persistence/memory-event-store.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";
import { mkBreakdown, tool } from "./helpers/context-breakdown-fixtures.js";
import { makeFakeDirectoryService } from "./helpers/load-fixtures.js";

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
