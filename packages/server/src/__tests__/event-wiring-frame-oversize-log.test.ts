/**
 * The server logs a bridge `frame_oversize` diagnostic with the session id
 * through the generic `bridge_diagnostic` line. Covers test-plan row E32.
 * Harness: `event-wiring-legacy-flows-list.test.ts` (wireEvents with a fake gateway).
 * See change: bound-bridge-event-payloads (D4).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { wireEvents } from "../event-wiring.js";
import { createBrowserGateway } from "../pairing/browser-gateway.js";
import { createPendingForkRegistry } from "../pending/pending-fork-registry.js";
import { createMemoryEventStore } from "../persistence/memory-event-store.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";
import { makeFakeDirectoryService } from "./helpers/load-fixtures.js";

function makeRig() {
  const sessionManager = createMemorySessionManager();
  const eventStore = createMemoryEventStore(() => false);
  const piGateway = {
    start: vi.fn(), stop: vi.fn(), sendToSession: vi.fn(), getConnectedSessionIds: vi.fn(() => ["S"]),
    isSessionConnected: vi.fn(() => true), onEvent: vi.fn(),
  } as any;
  const browserGateway = createBrowserGateway(sessionManager, eventStore, piGateway);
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
  return { sessionManager, send };
}

afterEach(() => vi.restoreAllMocks());

describe("event-wiring: frame_oversize bridge diagnostic", () => {
  it("E32: logs frame_oversize with the session id", () => {
    const r = makeRig();
    r.sessionManager.register({ id: "S", cwd: "/repo", source: "cli", startedAt: 1 } as any);
    const lines: string[] = [];
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      lines.push(args.map(String).join(" "));
    });
    const detail = "type=event_forward eventType=turn_end count=1 bytes=205520896 stage=2 sent=1024 cap=67108864";
    r.send("S", { type: "bridge_diagnostic", event: "frame_oversize", detail });
    expect(lines).toContain(`[bridge-transport] session=S frame_oversize: ${detail}`);
  });
});
