/**
 * Consolidated event-wiring unit tests (merged from 11 tiny satellite files to eliminate per-file fork startup overhead).
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { mergeSessionMeta, readSessionMeta } from "@blackbelt-technology/pi-dashboard-shared/session-meta.js";
import { replayEntriesAsEvents } from "@blackbelt-technology/pi-dashboard-shared/state-replay.js";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { __resetRefusalLedger, isRefused } from "../access/refusal-ledger.js";
import { wireEvents } from "../event-wiring.js";
import { createBrowserGateway } from "../pairing/browser-gateway.js";
import { createPendingForkRegistry } from "../pending/pending-fork-registry.js";
import { createMemoryEventStore } from "../persistence/memory-event-store.js";
import { buildPluginOwnership, createPluginOwnership } from "../plugin-ownership.js";
import { createServer, type DashboardServer, type ServerConfig } from "../server.js";
import { createReplayState } from "../session/hydration-state.js";
import { createInFlightToolCalls } from "../session/in-flight-tool-calls.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";
import { createSessionArchive } from "../session/session-archive.js";
import { proofFetch } from "../test-support/local-credential-stamp.js";
import { makeFakeDirectoryService } from "./helpers/load-fixtures.js";

/** Liveness ceiling for polled outcomes (below the test timeout), not a budget. */
const POLL = { timeout: 20_000, interval: 10 };

describe("event-wiring-agent-yolo", () => {
/**
 * Event wiring for the agent path gate × YOLO frames.
 * See change: yolo-covers-agent-path-gate — test-plan #E26, #E27.
 */

const baseConfig: ServerConfig = {
  port: 0, piPort: 0, host: "127.0.0.1", gatewayTcp: true, dev: true, autoShutdown: false, shutdownIdleSeconds: 999, tunnel: false,
};

describe("agent path gate × YOLO wiring", () => {
  let server: DashboardServer;
  let tmp: string;
  const sockets: WebSocket[] = [];

  beforeEach(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ew-yolo-")));
    process.env.PI_ACCESS_REFUSALS_STORE = path.join(tmp, "refusals.json");
    __resetRefusalLedger();
  });
  afterEach(async () => {
    for (const s of sockets) s.close();
    sockets.length = 0;
    await server.stop();
    delete process.env.PI_ACCESS_REFUSALS_STORE;
    __resetRefusalLedger();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  async function bridge() {
    server = await createServer({ ...baseConfig });
    await server.start();
    const ws = new WebSocket(`ws://127.0.0.1:${server.piPort()}`);
    const frames: any[] = [];
    ws.on("message", (raw) => {
      try { frames.push(JSON.parse(String(raw))); } catch { /* ignore */ }
    });
    await new Promise<void>((resolve) => ws.on("open", () => resolve()));
    sockets.push(ws);
    return { ws, frames };
  }
  const send = (ws: WebSocket, msg: Record<string, unknown>) => ws.send(JSON.stringify(msg));

  it("#E26 dashboard_identity always carries features:[path-yolo]", async () => {
    const { ws, frames } = await bridge();
    send(ws, { type: "session_register", sessionId: "s1", cwd: "/tmp", source: "cli" });
    const id = await vi.waitFor(() => {
      const f = frames.find((m) => m.type === "dashboard_identity");
      expect(f, "dashboard_identity must arrive").toBeDefined();
      return f;
    }, POLL);
    // `vault-delivery` rides the same capability list (change: add-credential-vault).
    expect(id?.features).toEqual(expect.arrayContaining(["path-yolo"]));
    if (id && "grantStoreId" in id) expect(typeof id.grantStoreId).toBe("string");
  });

  it("#E27 a gate select prompt is observed, so a deny report is remembered once", async () => {
    const { ws, frames } = await bridge();
    send(ws, { type: "session_register", sessionId: "s1", cwd: "/tmp", source: "cli" });
    send(ws, { type: "replay_complete", sessionId: "s1" });
    const dir = path.join(tmp, "denied");
    const yoloRequest = (requestId: string) =>
      send(ws, { type: "path_yolo_request", requestId, sessionId: "s1", path: path.join(dir, "b.txt"), access: "w", tool: "write" });
    const yoloResult = (requestId: string) =>
      vi.waitFor(() => {
        const f = frames.find((m) => m.type === "path_yolo_result" && m.requestId === requestId);
        expect(f, `path_yolo_result for ${requestId} must arrive`).toBeDefined();
        return f;
      }, POLL);
    send(ws, {
      type: "prompt_request", sessionId: "s1", promptId: "p1",
      prompt: { question: "q", type: "select", options: ["Allow once", "Deny"], metadata: { kind: "agent-path-gate", path: path.join(dir, "a.txt"), subject: dir } },
      component: { type: "generic-dialog", props: {} }, placement: "inline",
    });
    // An unobserved prompt id records nothing. An absence cannot be polled for: messages on one socket are
    // handled in order, so once the request sent after the report is answered, the report has been handled.
    send(ws, { type: "path_gate_refusal", sessionId: "s1", promptId: "nope", path: path.join(dir, "a.txt"), subject: dir });
    yoloRequest("after-unknown-report");
    await yoloResult("after-unknown-report");
    expect(isRefused("agent-path", dir)).toBe(false);
    send(ws, { type: "path_gate_refusal", sessionId: "s1", promptId: "p1", path: path.join(dir, "a.txt"), subject: dir });
    await vi.waitFor(() => expect(isRefused("agent-path", dir)).toBe(true), POLL);
    // no YOLO session → a request declines
    yoloRequest("r1");
    expect(await yoloResult("r1")).toMatchObject({ requestId: "r1", verdict: expect.stringMatching(/decline|refused/) });
  });
});
});

describe("event-wiring-commands-list-invalidation", () => {
/**
 * `commands_list` fans a pi-resources invalidation out with the reporting
 * session's cwd; an unknown session emits nothing (test-plan #X8).
 * Harness: the `wireEvents` stub from `event-wiring-name-provenance.test.ts`.
 * See change: add-skill-atlas-screen (design D5).
 */

function makeRig() {
  const sessionManager = createMemorySessionManager();
  const eventStore = createMemoryEventStore(() => false);
  const piGateway = {
    start: vi.fn(), stop: vi.fn(), sendToSession: vi.fn(), getConnectedSessionIds: vi.fn(() => []),
    isSessionConnected: vi.fn(() => true), onEvent: vi.fn(),
  } as any;
  const browserGateway = createBrowserGateway(sessionManager, eventStore, piGateway);
  const directoryService = makeFakeDirectoryService().service as any;
  const notify = vi.fn();
  directoryService.notifyPiResourcesInvalidated = notify;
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
    directoryService,
    knownSessionIds: new Set<string>(),
    pendingDashboardSpawns: new Map<string, number>(),
    viewedSessionTracker: browserGateway.viewedSessionTracker,
  });
  const send = (sessionId: string, msg: Record<string, unknown>) => piGateway.onEvent!(sessionId, { sessionId, ...msg } as any);
  return { sessionManager, send, notify };
}

describe("X8: commands_list → pi-resources invalidation", () => {
  it("known session notifies with its cwd", () => {
    const r = makeRig();
    r.sessionManager.register({ id: "s1", cwd: "/repo", source: "cli", startedAt: 1 } as any);
    r.send("s1", { type: "commands_list", commands: [] });
    expect(r.notify).toHaveBeenCalledWith("/repo");
  });

  it("unknown session notifies nothing", () => {
    const r = makeRig();
    r.send("ghost", { type: "commands_list", commands: [] });
    expect(r.notify).not.toHaveBeenCalled();
  });
});
});

describe("event-wiring-frame-oversize-log", () => {
/**
 * The server logs a bridge `frame_oversize` diagnostic with the session id
 * through the generic `bridge_diagnostic` line. Covers test-plan row E32.
 * Harness: `event-wiring-legacy-flows-list.test.ts` (wireEvents with a fake gateway).
 * See change: bound-bridge-event-payloads (D4).
 */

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
});

describe("event-wiring-in-flight-hint", () => {
/**
 * Wiring of the live-only in-flight tool-call hint. Folded from test-plan
 * E6 and the route side of E1b.
 *
 * Harness: the `wireEvents` rig from `event-wiring-usage.test.ts`.
 * See change: distinguish-tool-result-pending-vs-gone (D2).
 */

function makeRig() {
  const sessionManager = createMemorySessionManager();
  const eventStore = createMemoryEventStore(() => false);
  const inFlightToolCalls = createInFlightToolCalls();
  const piGateway = {
    start: vi.fn(),
    stop: vi.fn(),
    sendToSession: vi.fn(),
    getConnectedSessionIds: vi.fn(() => []),
    isSessionConnected: vi.fn(() => true),
    clearHostPressure: vi.fn(),
    onEvent: vi.fn(),
  } as any;
  const browserGateway = createBrowserGateway(sessionManager, eventStore, piGateway);
  wireEvents({
    sessionManager,
    eventStore,
    piGateway,
    browserGateway,
    inFlightToolCalls,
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
  });
  const send = (sessionId: string, msg: Record<string, unknown>) =>
    piGateway.onEvent!(sessionId, { sessionId, ...msg } as any);
  const event = (sessionId: string, eventType: string, data: Record<string, unknown> = {}) =>
    send(sessionId, { type: "event_forward", event: { eventType, timestamp: Date.now(), data } });
  const register = (sessionId: string) => {
    sessionManager.register({ id: sessionId, cwd: "/tmp/proj", source: "cli", startedAt: 1 } as any);
    send(sessionId, { type: "session_register", cwd: "/tmp/proj", source: "cli" });
  };
  return { sessionManager, eventStore, inFlightToolCalls, send, event, register };
}

describe("event-wiring: in-flight tool-call hint", () => {
  it("E6: a live start is observed; a register clears it; replayed events never feed it", () => {
    const { inFlightToolCalls: h, event, send, register } = makeRig();
    register("s");
    send("s", { type: "replay_complete" });

    event("s", "tool_execution_start", { toolCallId: "a", toolName: "bash" });
    expect(h.isInFlight("s", "a")).toBe(true);

    // Reconnect: the register clears, and the replay that follows is ignored.
    send("s", { type: "session_register", cwd: "/tmp/proj", source: "cli" });
    expect(h.isInFlight("s", "a")).toBe(false);
    event("s", "tool_execution_start", { toolCallId: "b", toolName: "bash" });
    event("s", "tool_execution_end", { toolCallId: "a" });
    event("s", "agent_settled");
    expect(h.isInFlight("s", "b")).toBe(false);

    // After replay_complete the stream is live again.
    send("s", { type: "replay_complete" });
    event("s", "tool_execution_start", { toolCallId: "c", toolName: "bash" });
    expect(h.isInFlight("s", "c")).toBe(true);
    event("s", "agent_settled");
    expect(h.isInFlight("s", "c")).toBe(false);
  });

  it("E6: session end clears the hint", () => {
    const { inFlightToolCalls: h, sessionManager, event, send, register } = makeRig();
    register("s");
    send("s", { type: "replay_complete" });
    event("s", "tool_execution_start", { toolCallId: "a", toolName: "bash" });
    expect(h.isInFlight("s", "a")).toBe(true);
    sessionManager.unregister("s");
    expect(h.isInFlight("s", "a")).toBe(false);
  });

  it("E6: session removal clears the hint", () => {
    const { inFlightToolCalls: h, sessionManager, event, send, register } = makeRig();
    register("s");
    send("s", { type: "replay_complete" });
    event("s", "tool_execution_start", { toolCallId: "a", toolName: "bash" });
    sessionManager.remove("s");
    expect(h.isInFlight("s", "a")).toBe(false);
  });

  it("E1b: a live top-level start forgets a recorded eviction; a nested one does not", () => {
    const { eventStore, event, send, register } = makeRig();
    const forget = vi.spyOn(eventStore, "forgetEvictedToolEnd");
    register("s");
    send("s", { type: "replay_complete" });
    event("s", "tool_execution_start", { toolCallId: "a", toolName: "bash" });
    expect(forget).toHaveBeenCalledWith("s", "a");
    forget.mockClear();
    event("s", "tool_execution_start", { toolCallId: "n", toolName: "bash", parentToolCallId: "a" });
    expect(forget).not.toHaveBeenCalled();
  });
});
});

describe("event-wiring-legacy-flows-list", () => {
/**
 * An older bridge's `flows_list` message is ignored: no throw, nothing sent to
 * browsers, no sibling `request_flows_refresh`. The flow list is plugin-owned
 * (flows plugin catalog event). Harness: `event-wiring-commands-list-invalidation.test.ts`.
 * See change: flows-dock-chip-and-panel-actions (D8; test-plan E29).
 */

function makeRig() {
  const sessionManager = createMemorySessionManager();
  const eventStore = createMemoryEventStore(() => false);
  const piGateway = {
    start: vi.fn(), stop: vi.fn(), sendToSession: vi.fn(), getConnectedSessionIds: vi.fn(() => ["s1", "s2"]),
    isSessionConnected: vi.fn(() => true), onEvent: vi.fn(),
  } as any;
  const browserGateway = createBrowserGateway(sessionManager, eventStore, piGateway);
  const toSubscribers = vi.spyOn(browserGateway, "sendToSubscribers");
  const broadcast = vi.spyOn(browserGateway, "broadcast");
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
  return { sessionManager, piGateway, toSubscribers, broadcast, send };
}

describe("E29: legacy flows_list from an old bridge", () => {
  it("is ignored without error: no browser message, no request_flows_refresh", () => {
    const r = makeRig();
    r.sessionManager.register({ id: "s1", cwd: "/repo", source: "cli", startedAt: 1 } as any);
    r.sessionManager.register({ id: "s2", cwd: "/repo", source: "cli", startedAt: 1 } as any);
    r.toSubscribers.mockClear();
    r.broadcast.mockClear();
    r.piGateway.sendToSession.mockClear();
    expect(() => r.send("s1", { type: "flows_list", flows: [{ name: "batch:apply", description: "", taskRequired: false }] })).not.toThrow();
    const sentTypes = [...r.toSubscribers.mock.calls.map((c) => (c[1] as { type?: string })?.type), ...r.broadcast.mock.calls.map((c) => (c[0] as { type?: string })?.type)];
    expect(sentTypes).not.toContain("flows_list");
    expect(r.piGateway.sendToSession.mock.calls.map((c: unknown[]) => (c[1] as { type?: string })?.type)).not.toContain("request_flows_refresh");
  });
});
});

describe("event-wiring-model-state", () => {
const SID = "model-state-regression";
const QWEN = "m5-qwen/halogen-qwen3.8-flash-next";
const BONSAI = "prism-local/bonsai2-27b-mtp";
const cleanups: Array<() => void> = [];
afterEach(() => { for (const cleanup of cleanups.splice(0)) cleanup(); });

function makeRig() {
  const sessionManager = createMemorySessionManager();
  const eventStore = createMemoryEventStore(() => false);
  const replayState = createReplayState();
  const piGateway = {
    start: vi.fn(), stop: vi.fn(), sendToSession: vi.fn(),
    getConnectedSessionIds: vi.fn(() => []), isSessionConnected: vi.fn(() => true),
    clearHostPressure: vi.fn(), onEvent: vi.fn(),
  } as any;
  const browserGateway = createBrowserGateway(sessionManager, eventStore, piGateway);
  const broadcast = vi.spyOn(browserGateway, "broadcastSessionUpdated");
  const broadcastEvent = vi.spyOn(browserGateway, "broadcastEvent");
  wireEvents({
    sessionManager, eventStore, piGateway, browserGateway, replayState,
    sessionOrderManager: {
      insert: vi.fn(), remove: vi.fn(), getOrder: vi.fn(() => []),
      reorder: vi.fn(), getAllOrders: vi.fn(() => ({})),
      moveToFront: vi.fn(), rekey: vi.fn(),
    } as any,
    preferencesStore: {
      getPinnedDirectories: () => [], setPinnedDirectories: () => {},
      getSessionOrder: () => ({}), setSessionOrder: () => {},
      getAutoNameSessions: () => false,
    } as any,
    pendingForkRegistry: createPendingForkRegistry(),
    directoryService: makeFakeDirectoryService().service,
    knownSessionIds: new Set<string>(), pendingDashboardSpawns: new Map<string, number>(),
  });
  // The gateway registers the live model before delivering replay frames.
  sessionManager.register({
    id: SID, cwd: "/tmp/model-state-test", source: "dashboard", model: QWEN,
    thinkingLevel: "high", startedAt: 1,
  } as any);
  // `pluginId`: the stamp the bridge's forward registry puts on a plugin-declared forward;
  // a manifest-owned type without its owner's stamp is rejected (move-subagents-to-plugin D1).
  const event = (eventType: string, data: Record<string, unknown>, replay = false, pluginId?: string) =>
    piGateway.onEvent(SID, {
      type: "event_forward", sessionId: SID, ...(replay ? { replay: true } : {}),
      ...(pluginId ? { pluginId } : {}),
      event: { eventType, timestamp: Date.now(), data },
    });
  cleanups.push(() => replayState.controller.release(SID));
  return { sessionManager, eventStore, replayState, broadcast, broadcastEvent, event };
}

const historicalSelection = {
  model: { provider: "prism-local", id: "bonsai2-27b-mtp" }, thinkingLevel: "low",
};

describe("event-wiring: current model is not historical model state", () => {
  it.each([false, true])("preserves the registered snapshot during replay (skipWipe=%s)", (skipped) => {
    const { sessionManager, eventStore, replayState, event } = makeRig();
    replayState.controller.begin(SID, { skipped });
    event("model_select", historicalSelection, true);
    expect(sessionManager.get(SID)).toMatchObject({ model: QWEN, thinkingLevel: "high" });
    // Still keep the historical selection for transcript replay, unless the
    // identical history is already resident (skipWipe).
    if (!skipped) {
      expect(eventStore.getEvents(SID, 1)).toEqual(expect.arrayContaining([
        expect.objectContaining({ event: expect.objectContaining({ eventType: "model_select", data: historicalSelection }) }),
      ]));
    }
  });

  it("ignores a late marked historical selection after replay has completed", () => {
    const { sessionManager, event } = makeRig();
    event("model_select", historicalSelection, true);
    expect(sessionManager.get(SID)).toMatchObject({ model: QWEN, thinkingLevel: "high" });
  });

  it.each([false, true])("honors a live selection inside an open replay window (skipWipe=%s)", (skipped) => {
    const { sessionManager, replayState, event } = makeRig();
    replayState.controller.begin(SID, { skipped });
    event("model_select", historicalSelection);
    expect(sessionManager.get(SID)).toMatchObject({ model: BONSAI, thinkingLevel: "low" });
    event("model_select", {
      model: { provider: "m5-qwen", id: "halogen-qwen3.8-flash-next" }, thinkingLevel: "high",
    }, true);
    expect(sessionManager.get(SID)).toMatchObject({ model: BONSAI, thinkingLevel: "low" });
  });

  it.each([false, true])("publishes a live selection made inside a replay window at replay exit (skipWipe=%s)", (skipped) => {
    const { replayState, broadcast, event } = makeRig();
    replayState.controller.begin(SID, { skipped });
    event("model_select", historicalSelection);
    // Suppressed while replaying (no status flicker)...
    expect(broadcast).not.toHaveBeenCalledWith(SID, expect.objectContaining({ model: BONSAI }));
    replayState.controller.complete(SID);
    // ...but the replay-exit update must carry it, or the browser keeps the
    // registered model (clients prefer live session metadata).
    expect(broadcast).toHaveBeenCalledWith(SID, expect.objectContaining({ model: BONSAI, thinkingLevel: "low" }));
  });

  it("still honors a later live user selection", () => {
    const { sessionManager, broadcast, event } = makeRig();
    event("model_select", historicalSelection);
    expect(sessionManager.get(SID)).toMatchObject({ model: BONSAI, thinkingLevel: "low" });
    // The broadcast also carries the re-resolved window (authoritative-context-window).
    expect(broadcast).toHaveBeenCalledWith(SID, expect.objectContaining({ model: BONSAI, thinkingLevel: "low" }));
  });
});

/**
 * E58: plugin-declared event types (e.g. the new `flow_decision`) are stored
 * and broadcast like any other forwarded event — core needs no per-type entry.
 * See change: update-flows-plugin (shared-protocol).
 */
describe("event-wiring: plugin-declared event types (E58)", () => {
  it("stores and broadcasts flow_decision and flow_started with data unchanged", () => {
    const { eventStore, broadcastEvent, event } = makeRig();
    const decision = { stepId: "triage", labels: ["bug"], routes: [{ branch: "bug", itemCount: 2 }] };
    const started = { flowName: "research", steps: [] };
    event("flow_decision", decision, false, "flows");
    event("flow_started", started, false, "flows");
    const stored = eventStore.getEvents(SID, 1).map((e) => e.event);
    expect(stored).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ eventType: "flow_decision", data: decision }),
        expect.objectContaining({ eventType: "flow_started", data: started }),
      ]),
    );
    const sent = broadcastEvent.mock.calls.map((c) => c[2] as { eventType: string; data: unknown });
    expect(sent).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ eventType: "flow_decision", data: decision }),
        expect.objectContaining({ eventType: "flow_started", data: started }),
      ]),
    );
  });
});
});

describe("event-wiring-name-provenance", () => {
/**
 * `wireEvents` wiring of name provenance: the bridge `session_name_update` guard
 * (E10/E11/X6) and the register-time `auto_name_state_restore` (E17).
 * Harness: the `wireEvents` dependency stub from `event-wiring-push.test.ts`.
 * See change: investigate-auto-name-provenance-relabel.
 */

function makeRig() {
  const sessionManager = createMemorySessionManager();
  const eventStore = createMemoryEventStore(() => false);
  const piGateway = {
    start: vi.fn(), stop: vi.fn(), sendToSession: vi.fn(), getConnectedSessionIds: vi.fn(() => []),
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
      setSessionOrder: () => {}, getAutoNameSessions: () => false, getClaudeSubscriptionCompat: () => false,
    } as any,
    pendingForkRegistry: createPendingForkRegistry(),
    directoryService: makeFakeDirectoryService().service,
    knownSessionIds: new Set<string>(),
    pendingDashboardSpawns: new Map<string, number>(),
    viewedSessionTracker: browserGateway.viewedSessionTracker,
  });
  const send = (sessionId: string, msg: Record<string, unknown>) => piGateway.onEvent!(sessionId, { sessionId, ...msg } as any);
  const seed = (id: string, fields: Record<string, unknown> = {}) => {
    sessionManager.register({ id, cwd: "/tmp/proj", source: "cli", startedAt: 1 } as any);
    if (Object.keys(fields).length) sessionManager.update(id, fields as any);
  };
  const nameUpdate = (id: string, name: string, nameSource?: string) =>
    send(id, { type: "session_name_update", name, ...(nameSource ? { nameSource } : {}) });
  const restores = (id: string) =>
    piGateway.sendToSession.mock.calls.filter((c: any[]) => c[0] === id && c[1].type === "auto_name_state_restore").map((c: any[]) => c[1]);
  const register = (id: string) => piGateway.onSessionRegistered?.(id, "/tmp/proj");
  return { sessionManager, send, seed, nameUpdate, restores, register, piGateway };
}

describe("E10: session_name_update guard through wireEvents", () => {
  it("user claim on the witness keeps provenance; a different name latches user and clears the witness", () => {
    const r = makeRig();
    r.seed("s1", { name: "W", nameSource: "system", nameSourceFor: "W" });
    r.nameUpdate("s1", "W", "user");
    expect(r.sessionManager.get("s1")).toMatchObject({ name: "W", nameSource: "system", nameSourceFor: "W" });
    r.nameUpdate("s1", "X", "user");
    const s = r.sessionManager.get("s1")!;
    expect(s).toMatchObject({ name: "X", nameSource: "user" });
    expect(s.nameSourceFor).toBeUndefined();
  });
  it("an auto claim while system/user is dropped entirely (name and provenance)", () => {
    const r = makeRig();
    r.seed("s1", { name: "add-x", nameSource: "system", nameSourceFor: "add-x" });
    r.nameUpdate("s1", "Auto Title", "auto");
    expect(r.sessionManager.get("s1")).toMatchObject({ name: "add-x", nameSource: "system", nameSourceFor: "add-x" });
    r.seed("s2", { name: "mine", nameSource: "user" });
    r.nameUpdate("s2", "Auto Title", "auto");
    expect(r.sessionManager.get("s2")).toMatchObject({ name: "mine", nameSource: "user" });
  });
  it("an auto claim on an unnamed / auto session is applied with a witness", () => {
    const r = makeRig();
    r.seed("s1");
    r.nameUpdate("s1", "Fix login", "auto");
    expect(r.sessionManager.get("s1")).toMatchObject({ name: "Fix login", nameSource: "auto", nameSourceFor: "Fix login" });
  });
});

describe("E11 / X6: provenance survives plain names and the old-bridge echo", () => {
  it("E11: plain name then the user claim for the same name keeps auto + witness", () => {
    const r = makeRig();
    r.seed("s1", { name: "Fix login", nameSource: "auto", nameSourceFor: "Fix login" });
    r.nameUpdate("s1", "Fix login");
    r.nameUpdate("s1", "Fix login", "user");
    expect(r.sessionManager.get("s1")).toMatchObject({ nameSource: "auto", nameSourceFor: "Fix login" });
  });
  it("X6: old bridge echoing a system name as user keeps system", () => {
    const r = makeRig();
    r.seed("s1", { name: "add-x", nameSource: "system", nameSourceFor: "add-x" });
    r.nameUpdate("s1", "add-x", "user");
    expect(r.sessionManager.get("s1")?.nameSource).toBe("system");
  });
});

describe("E17: register-time restore", () => {
  const stop = (extra: object = {}) => ({
    hardStopped: true, errorEmitted: false, attemptsUsed: 0, starvedCount: 0, waitingCount: 0, sawStarved: false, hasAutoName: false, ...extra,
  });
  it("no state and no provenance → no restore", () => {
    const r = makeRig();
    r.seed("s1");
    r.register("s1");
    expect(r.restores("s1")).toHaveLength(0);
  });
  it("system without state → restore system + witness", () => {
    const r = makeRig();
    r.seed("s1", { nameSource: "system", nameSourceFor: "add-x" });
    r.register("s1");
    expect(r.restores("s1")[0]).toMatchObject({ nameSource: "system", nameSourceFor: "add-x" });
  });
  it("auto with a persisted user-latched cause-less stop → restore auto, hardStopped:false", () => {
    const r = makeRig();
    r.seed("s1", { nameSource: "auto", nameSourceFor: "A", autoNamerState: stop({ nameSource: "user" }) });
    r.register("s1");
    const m = r.restores("s1")[0];
    expect(m.nameSource).toBe("auto");
    expect(m.state.hardStopped).toBe(false);
  });
  it("user + stopped → restore user, hardStopped:true", () => {
    const r = makeRig();
    r.seed("s1", { nameSource: "user", autoNamerState: stop() });
    r.register("s1");
    const m = r.restores("s1")[0];
    expect(m.nameSource).toBe("user");
    expect(m.state.hardStopped).toBe(true);
  });
});
});

describe("event-wiring-plugin-ownership", () => {
/**
 * Plugin ownership on the bridge socket (D1): the server sends the manifest-derived
 * `plugin_ownership` table on `session_register`, and rejects an `event_forward` of
 * an owned type whose `pluginId` stamp is not the owner (test-plan #X4).
 * Harness: the `wireEvents` stub from `event-wiring-commands-list-invalidation.test.ts`.
 * See change: move-subagents-to-plugin (tasks 1.1, 1.11).
 */

const PLUGINS = [
  {
    manifest: {
      id: "subagents",
      eventTypes: ["subagent_*"],
      claims: [{ slot: "settings-section" }, { slot: "tool-renderer", toolName: "Agent" }],
    },
  },
  { manifest: { id: "flows", eventTypes: ["flow_*"], claims: [] } },
];

function makeRig() {
  const sessionManager = createMemorySessionManager();
  const eventStore = createMemoryEventStore(() => false);
  const piGateway = {
    start: vi.fn(), stop: vi.fn(), sendToSession: vi.fn(), getConnectedSessionIds: vi.fn(() => []),
    isSessionConnected: vi.fn(() => true), onEvent: vi.fn(),
  } as any;
  const browserGateway = createBrowserGateway(sessionManager, eventStore, piGateway);
  const pluginOwnership = createPluginOwnership(() => PLUGINS);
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
    pluginOwnership,
  });
  sessionManager.register({ id: "s1", cwd: "/repo", source: "cli", startedAt: 1 } as any);
  const send = (msg: Record<string, unknown>) => piGateway.onEvent!("s1", { sessionId: "s1", ...msg } as any);
  const forward = (eventType: string, pluginId?: string) =>
    send({
      type: "event_forward",
      event: { eventType, timestamp: 1, data: { id: "a1" } },
      ...(pluginId !== undefined ? { pluginId } : {}),
    });
  const storedTypes = () => eventStore.getEvents("s1", 0).map((e: any) => e.eventType ?? e.event?.eventType);
  return { piGateway, pluginOwnership, send, forward, storedTypes };
}

describe("buildPluginOwnership", () => {
  it("maps manifest eventTypes and tool-renderer claims to their plugin", () => {
    expect(buildPluginOwnership(PLUGINS)).toEqual({
      type: "plugin_ownership",
      eventTypes: { "subagent_*": "subagents", "flow_*": "flows" },
      toolClaims: { Agent: "subagents" },
    });
  });
});

describe("X4: owned forward mis-stamped", () => {
  it("drops an owned event_forward stamped with another plugin and counts it", () => {
    const r = makeRig();
    r.forward("subagent_created", "other");
    expect(r.storedTypes()).not.toContain("subagent_created");
    expect(r.pluginOwnership.stats.rejectedMisstamped).toBe(1);
  });

  it("drops an owned event_forward carrying no stamp", () => {
    const r = makeRig();
    r.forward("subagent_created");
    expect(r.storedTypes()).not.toContain("subagent_created");
    expect(r.pluginOwnership.stats.rejectedMisstamped).toBe(1);
  });

  it("stores an owned event_forward stamped by its owner, and an unowned type unstamped", () => {
    const r = makeRig();
    r.forward("subagent_created", "subagents");
    r.forward("custom_unowned_type");
    expect(r.storedTypes()).toEqual(expect.arrayContaining(["subagent_created", "custom_unowned_type"]));
    expect(r.pluginOwnership.stats.rejectedMisstamped).toBe(0);
  });
});

describe("session_register sends the ownership table", () => {
  it("sends plugin_ownership to the registering bridge", () => {
    const r = makeRig();
    r.send({ type: "session_register", cwd: "/repo", source: "cli", startedAt: 1 });
    expect(r.piGateway.sendToSession).toHaveBeenCalledWith("s1", buildPluginOwnership(PLUGINS));
  });
});
});

describe("event-wiring-preferences-before-initial-prompt", () => {
/**
 * E10: a session spawned with an initial prompt receives the current
 * preferences snapshot BEFORE its first `send_prompt`, so its first agent run
 * already uses the Claude subscription compat switch value.
 *
 * Drives the real server: a fake bridge registers over the pi WebSocket and
 * the test records the order of inbound control messages.
 * See change: retire-anthropic-messages-bridge (design D3, test-plan #E10).
 */

describe("preferences snapshot precedes the initial prompt (E10)", () => {
  let server: DashboardServer;
  let piPort: number;
  let browserPort: number;

  beforeEach(async () => {
    server = await createServer({
      port: 0, piPort: 0, host: "127.0.0.1", dev: true,
      autoShutdown: false, shutdownIdleSeconds: 999, tunnel: false,
    });
    await server.start();
    piPort = server.piPort()!;
    browserPort = server.httpPort()!;
  });

  afterEach(async () => {
    await server.stop();
  });

  it("sends preferences_update with the compat value before send_prompt", async () => {
    const patch = await proofFetch(`http://127.0.0.1:${browserPort}/api/preferences/claude-subscription-compat`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ value: true }),
    });
    expect(patch.ok).toBe(true);

    const cwd = "/tmp/e10-initial-prompt";
    expect(server.pendingInitialPromptRegistry.enqueue(cwd, "/skill:project-init")).toBe(true);

    const inbound: Array<{ type: string; [k: string]: unknown }> = [];
    const ws = new WebSocket(`ws://127.0.0.1:${piPort}`);
    ws.on("message", (raw) => {
      try { inbound.push(JSON.parse(raw.toString())); } catch { /* ignore */ }
    });
    await new Promise<void>((resolve) => ws.on("open", () => resolve()));
    ws.send(JSON.stringify({ type: "session_register", sessionId: "e10", cwd, source: "cli" }));
    ws.send(JSON.stringify({ type: "replay_complete", sessionId: "e10" }));
    const promptIdx = await vi.waitFor(() => {
      const idx = inbound.findIndex((m) => m.type === "send_prompt");
      expect(idx, "initial prompt must be dispatched").toBeGreaterThan(-1);
      return idx;
    }, POLL);
    ws.close();

    const prefsIdx = inbound.findIndex(
      (m) => m.type === "preferences_update" && m.claudeSubscriptionCompat === true,
    );
    expect(prefsIdx, "compat snapshot must be pushed").toBeGreaterThan(-1);
    expect(prefsIdx).toBeLessThan(promptIdx);
  });
});
});

describe("event-wiring-sessionfile-supersede", () => {
/**
 * Register-time `sessionFile` supersede (test-plan #E7-#E11, #X6).
 *
 * When a new registrant claims a transcript an ENDED resident session still
 * holds, that predecessor is evicted (never left as a fileless, un-archivable
 * orphan). A non-ended holder keeps the legacy clear-and-broadcast.
 *
 * Harness: `archive-on-end-wiring.test.ts` (real wireEvents + memory session
 * manager + browser gateway) with a REAL archive owner.
 * See change: fix-orphaned-ended-session-archive.
 */

describe("register sessionFile supersede", () => {
  let tmp: string;
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "supersede-"));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  function setup(opts: { withArchive?: boolean } = {}) {
    const withArchive = opts.withArchive ?? true;
    const sessionManager = createMemorySessionManager();
    const piGateway = {
      start: vi.fn(), stop: vi.fn(), sendToSession: vi.fn(), clearHostPressure: vi.fn(),
      getConnectedSessionIds: vi.fn(() => []), hasSession: vi.fn(() => true), onEvent: undefined,
      isSessionConnected: vi.fn(() => false),
    } as any;
    const eventStore = createMemoryEventStore(() => false);
    const browserGateway = createBrowserGateway(sessionManager, eventStore, piGateway);
    const archivedMsgs: Array<{ sessionId: string; cwd: string; count: number }> = [];
    const updates: Array<{ id: string; updates: any }> = [];
    const realUpdated = browserGateway.broadcastSessionUpdated.bind(browserGateway);
    vi.spyOn(browserGateway, "broadcastSessionUpdated").mockImplementation((id: string, u: any) => {
      updates.push({ id, updates: u });
      realUpdated(id, u);
    });
    const sessionArchive = createSessionArchive({
      sessionManager,
      metaPersistence: { flush: () => {} },
      getPinnedDirs: () => [],
      platform: "linux",
      deleteEvents: (id) => { eventStore.deleteEventsForSession(id); },
    });
    sessionArchive.setEmitter({
      sessionArchived: (sessionId, cwd, count) => archivedMsgs.push({ sessionId, cwd, count }),
      archivedCountUpdated: () => {},
      sessionAdded: () => {},
    });
    wireEvents({
      sessionManager,
      eventStore,
      piGateway,
      browserGateway,
      sessionOrderManager: {
        insert: vi.fn(), remove: vi.fn(), getOrder: vi.fn(() => []), reorder: vi.fn(),
        getAllOrders: vi.fn(() => ({})), moveToFront: vi.fn(), rekey: vi.fn(),
      } as any,
      preferencesStore: {
        getPinnedDirectories: () => [], setPinnedDirectories: () => {},
        getSessionOrder: () => ({}), setSessionOrder: () => {},
        getAutoNameSessions: () => false,
      } as any,
      pendingForkRegistry: createPendingForkRegistry(),
      directoryService: makeFakeDirectoryService().service,
      knownSessionIds: new Set<string>(),
      pendingDashboardSpawns: new Map<string, number>(),
      ...(withArchive ? { sessionArchive } : {}),
    } as any);
    return { sessionManager, piGateway, sessionArchive, archivedMsgs, updates };
  }

  function transcript(name = "F"): string {
    const file = path.join(tmp, `2026-09-24T00-00-00-000Z_${name}.jsonl`);
    fs.writeFileSync(file, "");
    return file;
  }

  function endedHolder(sessionManager: ReturnType<typeof createMemorySessionManager>, id: string, file: string, over: Partial<DashboardSession> = {}) {
    sessionManager.restore({
      id, cwd: "/repo", source: "tui", status: "ended", startedAt: 1, endedAt: 2, sessionFile: file, ...over,
    } as DashboardSession);
  }

  /** Mirrors the real order: the gateway registers the session, then the event is dispatched. */
  function register(rig: ReturnType<typeof setup>, id: string, file: string) {
    rig.sessionManager.register({ id, cwd: "/repo", source: "tui", startedAt: 3, sessionFile: file } as any);
    rig.piGateway.onEvent(id, { type: "session_register", sessionId: id, cwd: "/repo", source: "tui", sessionFile: file });
  }

  it("#E7 evicts an ended predecessor; the new owner keeps the file; sidecar untouched", () => {
    const rig = setup();
    const F = transcript();
    mergeSessionMeta(F, { name: "x" });
    endedHolder(rig.sessionManager, "S1", F);

    register(rig, "S2", F);

    expect(rig.sessionManager.get("S1")).toBeUndefined();
    expect(rig.archivedMsgs.filter((m) => m.sessionId === "S1")).toHaveLength(1);
    expect(rig.updates.filter((u) => u.id === "S1" && u.updates.sessionFile === null)).toEqual([]);
    expect(rig.sessionManager.get("S2")?.sessionFile).toBe(F);
    const meta = readSessionMeta(F);
    expect(meta?.name).toBe("x");
    expect(meta).not.toHaveProperty("archived");
  });

  it("#E8 evicts an ended predecessor that is marked live", () => {
    const rig = setup();
    const F = transcript();
    endedHolder(rig.sessionManager, "S1", F, { live: true });

    register(rig, "S2", F);

    expect(rig.sessionManager.get("S1")).toBeUndefined();
  });

  it("#E9 a non-ended holder keeps the legacy clear-and-broadcast", () => {
    const rig = setup();
    const F = transcript();
    endedHolder(rig.sessionManager, "S1", F, { status: "idle", endedAt: undefined });

    register(rig, "S2", F);

    const s1 = rig.sessionManager.get("S1");
    expect(s1).toBeDefined();
    expect(s1?.sessionFile).toBeUndefined();
    expect(rig.updates.some((u) => u.id === "S1" && u.updates.sessionFile === null)).toBe(true);
    expect(rig.archivedMsgs).toEqual([]);
  });

  it("#E10 a same-id re-register never evicts", () => {
    const rig = setup();
    const F = transcript();
    endedHolder(rig.sessionManager, "S1", F);

    register(rig, "S1", F);

    expect(rig.sessionManager.get("S1")).toBeDefined();
    expect(rig.sessionManager.get("S1")?.status).not.toBe("ended");
    expect(rig.archivedMsgs).toEqual([]);
  });

  it("#E11 leaves no fileless ended orphan behind and does not touch unrelated sessions", () => {
    const rig = setup();
    const F = transcript();
    const G = transcript("G");
    endedHolder(rig.sessionManager, "S1", F);
    endedHolder(rig.sessionManager, "S3", G, { cwd: "/other" });

    register(rig, "S2", F);

    const orphans = rig.sessionManager.listAll().filter((s) => s.status === "ended" && !s.sessionFile);
    expect(orphans).toEqual([]);
    expect(rig.sessionManager.get("S3")?.sessionFile).toBe(G);
    expect(rig.archivedMsgs.map((m) => m.sessionId)).toEqual(["S1"]);
  });

  it("an ended holder from a different origin device is not evicted (same path, different transcript)", () => {
    const rig = setup();
    const F = transcript();
    endedHolder(rig.sessionManager, "S1", F, { originDeviceId: "remote-dev" });

    register(rig, "S2", F);

    expect(rig.sessionManager.get("S1")).toBeDefined();
    expect(rig.archivedMsgs).toEqual([]);
  });

  it("#X6 without an archive service the legacy clear applies and a skip is logged", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const rig = setup({ withArchive: false });
    const F = transcript();
    endedHolder(rig.sessionManager, "S1", F);

    register(rig, "S2", F);

    expect(rig.sessionManager.get("S1")?.sessionFile).toBeUndefined();
    expect(info.mock.calls.flat().join("\n")).toContain("[archive] supersede skipped: archive unavailable");
  });
});

/**
 * `sessions_list` records are bound to the REPORTING socket's origin; a dispatch that lost `conn` seeds and
 * rewrites nothing. See change: harden-bridge-session-claim (BE49).
 */
describe("sessions_list without a conn (a hop dropped it)", () => {
  it("BE49: seeds no unseen id and rewrites no existing sessionFile", () => {
    const sessionManager = createMemorySessionManager();
    const piGateway = {
      start: vi.fn(), stop: vi.fn(), sendToSession: vi.fn(), clearHostPressure: vi.fn(),
      getConnectedSessionIds: vi.fn(() => []), hasSession: vi.fn(() => true), onEvent: undefined,
      isSessionConnected: vi.fn(() => false),
    } as any;
    const eventStore = createMemoryEventStore(() => false);
    const browserGateway = createBrowserGateway(sessionManager, eventStore, piGateway);
    wireEvents({
      sessionManager, eventStore, piGateway, browserGateway,
      sessionOrderManager: { insert: vi.fn(), remove: vi.fn(), getOrder: vi.fn(() => []), reorder: vi.fn(), getAllOrders: vi.fn(() => ({})), moveToFront: vi.fn(), rekey: vi.fn() } as any,
      preferencesStore: { getPinnedDirectories: () => [], setPinnedDirectories: () => {}, getSessionOrder: () => ({}), setSessionOrder: () => {}, getAutoNameSessions: () => false } as any,
      pendingForkRegistry: createPendingForkRegistry(),
      directoryService: makeFakeDirectoryService().service,
      knownSessionIds: new Set<string>(),
      pendingDashboardSpawns: new Map<string, number>(),
    } as any);
    sessionManager.register({ id: "E", cwd: "/w", source: "tui", sessionFile: "/a.jsonl", sessionDir: "/a" } as never);
    piGateway.onEvent("S", {
      type: "sessions_list",
      cwd: "/w",
      sessions: [
        { id: "NEW", path: "/n.jsonl", cwd: "/w", name: "n", firstMessage: "x" },
        { id: "E", path: "/b.jsonl", cwd: "/w", name: "e", firstMessage: "x" },
      ],
    });
    expect(sessionManager.get("NEW")).toBeUndefined();
    expect(sessionManager.get("E")!.sessionFile).toBe("/a.jsonl");
  });
});
});

describe("event-wiring-usage", () => {
/**
 * Live server accumulation of non-message usage: tool-result `message_end`,
 * bridge-drained `usage_recorded`, and the replay invariant that keeps
 * register-time history replay from re-counting.
 *
 * Harness: the `wireEvents` rig from `event-wiring-push.test.ts`.
 * test-plan #E4 (live) #E5 #E6 #E18. See change: count-non-message-usage.
 */

function makeRig() {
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
  const broadcastEvent = vi.spyOn(browserGateway, "broadcastEvent");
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
  });

  const send = (sessionId: string, msg: Record<string, unknown>) =>
    piGateway.onEvent!(sessionId, { sessionId, ...msg } as any);
  const event = (sessionId: string, eventType: string, data: Record<string, unknown> = {}) =>
    send(sessionId, { type: "event_forward", event: { eventType, timestamp: Date.now(), data } });
  const register = (sessionId: string, live = true) => {
    sessionManager.register({ id: sessionId, cwd: "/tmp/proj", source: "cli", startedAt: 1 } as any);
    send(sessionId, { type: "session_register", cwd: "/tmp/proj", source: "cli" });
    if (live) send(sessionId, { type: "replay_complete" });
  };
  const statsEvents = (sessionId: string) =>
    eventStore.getEvents(sessionId, 0).filter((e) => e.event.eventType === "stats_update").map((e) => e.event);
  const totals = (sessionId: string) => {
    const s = sessionManager.get(sessionId)!;
    return { tokensIn: s.tokensIn, tokensOut: s.tokensOut, cacheRead: s.cacheRead ?? 0, cacheWrite: s.cacheWrite ?? 0, cost: s.cost };
  };
  return { sessionManager, eventStore, broadcastEvent, send, event, register, statsEvents, totals };
}

const usage = (u: { input?: number; output?: number; cacheRead?: number; cacheWrite?: number; cost?: number }) => ({
  input: u.input ?? 0,
  output: u.output ?? 0,
  cacheRead: u.cacheRead ?? 0,
  cacheWrite: u.cacheWrite ?? 0,
  totalTokens: (u.input ?? 0) + (u.output ?? 0),
  cost: { total: u.cost ?? 0 },
});

afterEach(() => vi.restoreAllMocks());

describe("live non-message usage accumulation", () => {
  it("#E4 tool-result usage counted exactly once (message_end, not turn_end.toolResults)", () => {
    const r = makeRig();
    r.register("s1");
    const toolResult = { role: "toolResult", toolCallId: "t1", toolName: "classify", content: [], usage: usage({ input: 300 }) };
    r.event("s1", "message_end", { message: toolResult });
    r.event("s1", "turn_end", {
      message: { role: "assistant", content: [], usage: usage({ input: 0 }) },
      toolResults: [toolResult],
    });
    expect(r.totals("s1").tokensIn).toBe(300);
    const tool = r.statsEvents("s1").filter((e) => e.data.usageKind === "tool");
    expect(tool).toHaveLength(1);
    expect(tool[0].data.turnUsage).toMatchObject({ input: 300 });
    expect(tool[0].data).not.toHaveProperty("contextUsage");
  });

  it("#E5 assistant message_end is not counted; turn_end is the only source", () => {
    const r = makeRig();
    r.register("s1");
    const assistant = { role: "assistant", content: [], usage: usage({ input: 1000 }) };
    r.event("s1", "message_end", { message: assistant });
    r.event("s1", "turn_end", { message: assistant });
    expect(r.totals("s1").tokensIn).toBe(1000);
    const stats = r.statsEvents("s1");
    expect(stats).toHaveLength(1);
    expect(stats[0].data).not.toHaveProperty("usageKind");
  });

  it("#E6 usage_recorded accumulates all totals and stores + broadcasts a kind-marked stats_update", () => {
    const r = makeRig();
    r.register("s1");
    r.send("s1", { type: "usage_recorded", kind: "usage:cache_warm", provider: "anthropic", model: "m", usage: usage({ cacheRead: 50000, cost: 0.015 }) });
    expect(r.totals("s1").cacheRead).toBe(50000);
    expect(r.totals("s1").cost).toBeCloseTo(0.015, 10);
    const stats = r.statsEvents("s1");
    expect(stats).toHaveLength(1);
    expect(stats[0].data.usageKind).toBe("usage:cache_warm");
    expect(stats[0].data.turnUsage).toMatchObject({ cacheRead: 50000 });
    expect(stats[0].data).not.toHaveProperty("contextUsage");
    const broadcastStats = r.broadcastEvent.mock.calls.filter((c) => (c[2] as any)?.eventType === "stats_update");
    expect(broadcastStats).toHaveLength(1);
    expect((broadcastStats[0][2] as any).data.usageKind).toBe("usage:cache_warm");
  });

  it("every token field of a compaction usage_recorded accumulates", () => {
    const r = makeRig();
    r.register("s1");
    r.send("s1", { type: "usage_recorded", kind: "compaction", usage: usage({ input: 40000, output: 900, cacheWrite: 5, cost: 0.12 }) });
    expect(r.totals("s1")).toMatchObject({ tokensIn: 40000, tokensOut: 900, cacheWrite: 5 });
    expect(r.totals("s1").cost).toBeCloseTo(0.12, 10);
  });

  it("untrusted usage_recorded / tool-result usage: negative or non-finite values never lower totals", () => {
    const r = makeRig();
    r.register("s1");
    r.send("s1", { type: "usage_recorded", kind: "compaction", usage: usage({ input: 100, cost: 0.5 }) });
    r.send("s1", {
      type: "usage_recorded",
      kind: "usage:evil",
      usage: { input: -100, output: -1, cacheRead: -5, cacheWrite: Number.POSITIVE_INFINITY, cost: { total: -0.5 } },
    });
    r.event("s1", "message_end", {
      message: { role: "toolResult", toolCallId: "t", content: [], usage: { input: -7, cost: { total: -1 } } },
    });
    expect(r.totals("s1")).toEqual({ tokensIn: 100, tokensOut: 0, cacheRead: 0, cacheWrite: 0, cost: 0.5 });
  });

  it("#E18 register-time replay adds no usage (no tool-result message_end in replay)", () => {
    const r = makeRig();
    const history = [
      { type: "message", id: "u1", message: { role: "user", content: "go" } },
      { type: "message", id: "a1", message: { role: "assistant", content: [{ type: "toolCall", id: "t1", name: "classify", arguments: {} }], usage: usage({ input: 10 }) } },
      { type: "message", id: "r1", message: { role: "toolResult", toolCallId: "t1", toolName: "classify", content: [], usage: usage({ input: 300 }) } },
      { type: "usage", id: "w1", kind: "cache_warm", provider: "p", model: "m", usage: usage({ cacheRead: 50000, cost: 0.015 }) },
    ];
    const replay = replayEntriesAsEvents("s1", history);
    const types = replay.map((m) => m.event.eventType);
    expect(types).toContain("tool_execution_end");
    expect(
      replay.some((m) => m.event.eventType === "message_end" && (m.event.data as any).message?.role === "toolResult"),
    ).toBe(false);

    r.register("s1", false); // replay window open
    for (const m of replay) r.send("s1", m as any);
    r.send("s1", { type: "replay_complete" });
    expect(r.totals("s1")).toEqual({ tokensIn: 0, tokensOut: 0, cacheRead: 0, cacheWrite: 0, cost: 0 });
  });
});
});
