/**
 * Rig for the push fan-out wiring tests: the `wireEvents` dependency stub plus a recording push dispatcher.
 * Shared by `event-wiring-push.test.ts` and its budget sibling.
 * See change: add-server-push-notifications (test-plan #E1–#E8, #P1); migrate-budget-assertions.
 */
import { vi } from "vitest";
import { wireEvents } from "../../event-wiring.js";
import { createBrowserGateway } from "../../pairing/browser-gateway.js";
import { createPendingForkRegistry } from "../../pending/pending-fork-registry.js";
import { createMemoryEventStore } from "../../persistence/memory-event-store.js";
import type { PushDispatcher } from "../../push/push-dispatcher.js";
import { createMemorySessionManager } from "../../session/memory-session-manager.js";
import { makeFakeDirectoryService } from "./load-fixtures.js";

export type FanoutCall = Parameters<PushDispatcher["fanout"]>;

export function makeRig(opts: { withPush?: boolean; withTracker?: boolean; pushDispatcher?: PushDispatcher } = {}) {
  const sessionManager = createMemorySessionManager();
  const eventStore = createMemoryEventStore(() => false);
  const piGateway = {
    start: vi.fn(),
    stop: vi.fn(),
    sendToSession: vi.fn(),
    getConnectedSessionIds: vi.fn(() => []),
    isSessionConnected: vi.fn(() => true),
    onEvent: vi.fn(),
  } as any;
  const browserGateway = createBrowserGateway(sessionManager, eventStore, piGateway);
  const fanoutCalls: FanoutCall[] = [];
  const pushDispatcher: PushDispatcher =
    opts.pushDispatcher ??
    ({
      fanout: vi.fn((...args: FanoutCall) => {
        fanoutCalls.push(args);
      }),
      test: vi.fn(async () => []),
      shutdown: vi.fn(),
    } as PushDispatcher);

  wireEvents({
    sessionManager,
    eventStore,
    piGateway,
    browserGateway,
    sessionOrderManager: {
      insert: vi.fn(),
      remove: vi.fn(),
      getOrder: vi.fn(() => []),
      reorder: vi.fn(),
      getAllOrders: vi.fn(() => ({})),
      moveToFront: vi.fn(),
      rekey: vi.fn(),
    } as any,
    preferencesStore: {
      getPinnedDirectories: () => [],
      setPinnedDirectories: () => {},
      getSessionOrder: () => ({}),
      setSessionOrder: () => {},
      getAutoNameSessions: () => false,
    } as any,
    pendingForkRegistry: createPendingForkRegistry(),
    directoryService: makeFakeDirectoryService().service,
    knownSessionIds: new Set<string>(),
    pendingDashboardSpawns: new Map<string, number>(),
    ...(opts.withTracker === false ? {} : { viewedSessionTracker: browserGateway.viewedSessionTracker }),
    ...(opts.withPush === false ? {} : { pushDispatcher }),
  });

  const send = (sessionId: string, msg: Record<string, unknown>) =>
    piGateway.onEvent!(sessionId, { sessionId, ...msg } as any);
  const event = (sessionId: string, eventType: string, data: Record<string, unknown> = {}) =>
    send(sessionId, { type: "event_forward", event: { eventType, timestamp: Date.now(), data } });
  // pi-gateway registers the session record, then forwards `session_register`
  // (which opens the replay window) to the wiring.
  const register = (sessionId: string, live = true) => {
    sessionManager.register({ id: sessionId, cwd: "/tmp/proj", source: "cli", startedAt: 1 } as any);
    send(sessionId, { type: "session_register", cwd: "/tmp/proj", source: "cli" });
    if (live) send(sessionId, { type: "replay_complete" });
  };

  return { sessionManager, browserGateway, fanoutCalls, pushDispatcher, send, event, register };
}
