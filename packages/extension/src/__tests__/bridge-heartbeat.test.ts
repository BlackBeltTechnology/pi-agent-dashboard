/**
 * The single `session_heartbeat` builder (settling, background-work probe,
 * sampledAt) and its immediate-send triggers: the real `createHeartbeat` wired to
 * the real enriched forwarders + `registerSessionShutdown` over a fake EventBus.
 *
 * test-plan #E24 #E25 #E26.
 * @structural-pin bridge.ts opens sockets and timers at load and no test instantiates it; the one-builder wiring of both heartbeat send sites and the abort/session_start settling reset are pinned in its text
 * See change: fix-reload-during-run (D2/D3).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BACKGROUND_WORK_CHANGED, BACKGROUND_WORK_PROBE } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import { AbortLatch } from "../abort-latch.js";
import { registerEnrichedForwarders } from "../bridge-handlers/forwarders.js";
import { registerSessionShutdown } from "../bridge-handlers/lifecycle.js";
import { createHeartbeat } from "../heartbeat.js";
import { RetryTracker } from "../retry-tracker.js";
import { makeStubInstance, makeStubPi } from "./helpers/bridge-instance-stub.js";
import { readBridgeSource } from "./helpers/bridge-source.js";

const SID = "S1";

function makeBus() {
  const handlers = new Map<string, Array<(d: unknown) => void>>();
  return {
    emit: (ch: string, d: unknown) => { for (const h of handlers.get(ch) ?? []) h(d); },
    on: (ch: string, h: (d: unknown) => void) => {
      handlers.set(ch, [...(handlers.get(ch) ?? []), h]);
      return () => handlers.set(ch, (handlers.get(ch) ?? []).filter((x) => x !== h));
    },
  };
}
type Entries = Array<{ kind: string; count: number; label?: string }>;
const respond = (bus: ReturnType<typeof makeBus>, entry: Entries[number]) =>
  bus.on(BACKGROUND_WORK_PROBE, (p) => (p as { entries: Entries }).entries.push(entry));

function makeRig() {
  const bus = makeBus();
  const sent: any[] = [];
  const connection = { send: vi.fn((m: unknown) => { sent.push(m); }), disconnect: vi.fn(), pauseAutoStart: vi.fn() };
  const pi = makeStubPi();
  const shared: any = { generation: 1, isAgentStreaming: false };
  const heartbeat = createHeartbeat({
    events: bus,
    send: (m) => connection.send(m),
    sessionId: () => SID,
    isAgentRunning: () => shared.isAgentStreaming === true,
  });
  const { inst } = makeStubInstance({
    connection: connection as never,
    heartbeat,
    coalescer: { flush: () => {}, messageStart: () => {}, clear: () => {} } as never,
    polling: {} as never,
    abortLatch: new AbortLatch(),
    retryTracker: new RetryTracker({ maxRetries: 3, baseDelayMs: 2000 }),
    sendSyntheticRetryEvent: vi.fn(),
    drainUsage: vi.fn(),
    noteCompactionAnnounced: vi.fn(),
    flushCompactions: vi.fn(),
    runAutoNameOnTurnEnd: vi.fn(),
    emptyActionableGuard: { observe: () => ({ action: "none" }), reset: () => {} } as never,
    drainFollowupQueue: vi.fn(),
    mcpRegistrar: { onSessionShutdown: vi.fn() } as never,
  }, { pi, shared });
  registerEnrichedForwarders(inst);
  registerSessionShutdown(inst);
  const ctx = { isIdle: () => true, hasPendingMessages: () => false };
  const fire = async (type: string, event: Record<string, unknown> = {}) => {
    for (const h of pi.handlers.get(type) ?? []) await h({ type, ...event }, ctx);
  };
  const beats = () => sent.filter((m) => m.type === "session_heartbeat");
  return { bus, sent, beats, heartbeat, fire, shared };
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(5_000); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("heartbeat builder + immediate sends", () => {
  it("E24: every beat carries settling, backgroundWork, sampledAt, agentRunning (test-plan #E24)", () => {
    const r = makeRig();
    respond(r.bus, { kind: "flow", count: 1, label: "f" });
    const beat = r.heartbeat.build({ metrics: { a: 1 } });
    expect(beat).toMatchObject({
      type: "session_heartbeat", sessionId: SID, agentRunning: false, settling: false,
      backgroundWork: [{ kind: "flow", count: 1, label: "f" }], sampledAt: 5_000, metrics: { a: 1 },
    });
  });

  it("E24: immediate beat on agent_start / agent_end / agent_settled; settled beat sampled after settle (test-plan #E24)", async () => {
    const r = makeRig();
    await r.fire("agent_start");
    expect(r.beats()).toHaveLength(1);
    expect(r.beats()[0]).toMatchObject({ agentRunning: true, settling: false });

    await r.fire("agent_end", { messages: [] });
    expect(r.beats()).toHaveLength(2);
    expect(r.beats()[1]).toMatchObject({ agentRunning: false, settling: true });

    vi.setSystemTime(7_000);
    await r.fire("agent_settled");
    expect(r.beats()).toHaveLength(3);
    expect(r.beats()[2]).toMatchObject({ settling: false });
    expect(r.beats()[2].sampledAt).toBeGreaterThanOrEqual(7_000);
  });

  it("E24: dashboard:background-work-changed triggers an immediate beat (test-plan #E24)", () => {
    const r = makeRig();
    const off = r.heartbeat.listen();
    r.bus.emit(BACKGROUND_WORK_CHANGED, {});
    expect(r.beats()).toHaveLength(1);
    off();
    r.bus.emit(BACKGROUND_WORK_CHANGED, {});
    expect(r.beats()).toHaveLength(1);
  });

  it("E24: register, periodic and reconnect-heal sends all use the one builder (test-plan #E24)", () => {
    expect(readBridgeSource("bridge.ts")).toContain("heartbeat!.build()"); // reconnect heal
    expect(readBridgeSource("bridge.ts")).toContain("createHeartbeat(");
    expect(readBridgeSource("bridge-handlers/lifecycle.ts")).toContain("heartbeat!.build({"); // periodic beat
    expect(readBridgeSource("bridge-handlers/lifecycle.ts")).toContain("heartbeat?.sendNow()"); // register
  });
});

describe("settling reset", () => {
  it("E25: session_shutdown clears settling (test-plan #E25)", async () => {
    const r = makeRig();
    await r.fire("agent_end", { messages: [] });
    expect(r.heartbeat.isSettling()).toBe(true);
    const down = r.fire("session_shutdown", { reason: "quit" });
    await vi.runAllTimersAsync();
    await down;
    expect(r.heartbeat.build()).toMatchObject({ settling: false });
  });

  it("E25: agent_start (new turn) clears a settle that never arrived (test-plan #E25)", async () => {
    const r = makeRig();
    await r.fire("agent_end", { messages: [] });
    await r.fire("agent_start");
    expect(r.heartbeat.isSettling()).toBe(false);
  });

  it("E25: session_start and abort reset settling (pinned in source) (test-plan #E25)", () => {
    expect(readBridgeSource("bridge.ts")).toMatch(/abortLatch\.request\(sessionId\);[\s\S]{0,200}heartbeat\?\.setSettling\(false\)/);
    const life = readBridgeSource("bridge-handlers/lifecycle.ts");
    expect(life.match(/heartbeat\?\.setSettling\(false\)/g)?.length).toBe(2); // session_start + session_shutdown
  });
});

describe("additive probe", () => {
  it("E26: flows + subagents responders both land in the list (test-plan #E26)", () => {
    const r = makeRig();
    respond(r.bus, { kind: "flow", count: 1 });
    respond(r.bus, { kind: "subagent", count: 2 });
    expect(r.heartbeat.probe()).toEqual([{ kind: "flow", count: 1 }, { kind: "subagent", count: 2 }]);
  });

  it("E26: no responder → [] (test-plan #E26)", () => {
    expect(makeRig().heartbeat.probe()).toEqual([]);
  });
});
