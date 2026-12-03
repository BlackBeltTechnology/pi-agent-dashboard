// @vitest-environment node
/**
 * Moved from the core server suite (same assertions, subagents-specific blocks only): these assert the REAL
 * subagents store / delivery / replay-carry policies, which core suites no longer register (they use the
 * fixture plugin). Core keeps the generic remainder. See change: externalize-flows-and-subagents (task 5.2).
 */
/**
 * Tasks 1.2 + 3.4 for change: fix-stuck-tool-card-on-dropped-event.
 *
 * The server→browser fanout silently drops a frame when a browser socket's
 * `bufferedAmount` crosses MAX_WS_BUFFER. This suite:
 *  - documents the drop (1.2 — the frame never reaches the socket)
 *  - proves the drop is now COUNTED per-session + rate-limited-LOGGED (3.4)
 *  - proves the counters are surfaced via `getDroppedFrameStats()` (3.3/3.4)
 */

import type { ServerToBrowserMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDrainingWs } from "../../../../server/src/__tests__/helpers/draining-ws.js";
import { type buildLoadGateway, makeStubPiGateway, seedSessions, subscribeWs } from "../../../../server/src/__tests__/helpers/load-fixtures.js";
import { asWs, attachCapturedWs, buildDebtGateway, TEST_MAX_WS_BUFFER } from "../../../../server/src/__tests__/helpers/status-debt-fixtures.js";
import { createBrowserGateway, deferKeyOfEvent, frameClassOf, projectDeferredEventFrame } from "../../../../server/src/pairing/browser-gateway.js";
import { createMemoryEventStore } from "../../../../server/src/persistence/memory-event-store.js";
import { resetPluginPolicyRegistry } from "../../../../server/src/plugin-policy-registry.js";
import { createMemorySessionManager } from "../../../../server/src/session/memory-session-manager.js";
import { createSubagentsPolicyRegistry, SUBAGENT_END_DEFER_TEXT_BYTES } from "../../test-support/server-policy-slice.js";

const MAX_WS_BUFFER = 4 * 1024 * 1024; // gateway default

// Subagent defer keys and the bounded deferred copy come from the subagents
// plugin's delivery policy now: the process-wide registry carries the real one.
// See change: move-subagents-to-plugin (D10).
beforeEach(() => {
  resetPluginPolicyRegistry(createSubagentsPolicyRegistry());
});
afterEach(() => {
  resetPluginPolicyRegistry();
});


/** Fill a subscribed socket's send buffer past MAX_WS_BUFFER via broadcastEvent. */
function overloadSocket(gateway: ReturnType<typeof buildLoadGateway>, sessionId: string) {
  // Slow drain so the buffer never clears between sends.
  const ws = createDrainingWs({ drainRateBytesPerMs: 1 });
  subscribeWs(gateway, ws, sessionId);
  // ~5 MB single frame pushes bufferedAmount over the 4 MB cap immediately.
  gateway.broadcastEvent(sessionId, 1, { type: "message_update", text: "x".repeat(5 * 1024 * 1024) });
  return ws;
}

// ── Subagent end / liveness frames are deferred, never shed (D6) ─────────
// See change: fix-background-subagent-ghost-rows (test-plan #E15, #E16, #F7–#F10, #X6).

const evFrame = (sessionId: string, eventType: string, data: Record<string, unknown>, seq = 1) =>
  ({ type: "event", sessionId, seq, event: { eventType, timestamp: 1, data } }) as unknown as ServerToBrowserMessage;

describe("deferKeyOfEvent — subagent end and liveness frames (#E15)", () => {
  it("keys real ends, heals, stop answers and snapshots; nothing else", () => {
    const S = "S";
    expect(deferKeyOfEvent(evFrame(S, "subagent_completed", { id: "A" }))).toBe("subagent_end:S:A");
    expect(deferKeyOfEvent(evFrame(S, "subagent_failed", { id: "A" }))).toBe("subagent_end:S:A");
    expect(deferKeyOfEvent(evFrame(S, "subagent_failed", { id: "A", healedBy: "session_ended" }))).toBe("subagent_heal:S:A");
    expect(deferKeyOfEvent(evFrame(S, "subagent_stop_result", { agentId: "A" }))).toBe("subagent_stop_result:S:A");
    expect(deferKeyOfEvent(evFrame(S, "subagent_registry_snapshot", {}))).toBe("subagent_registry_snapshot:S");
    expect(deferKeyOfEvent(evFrame(S, "subagent_completed", {}))).toBeUndefined();
    expect(deferKeyOfEvent(evFrame(S, "subagent_completed", { id: 42 }))).toBeUndefined();
    expect(deferKeyOfEvent(evFrame(S, "tool_execution_end", { id: "A" }))).toBeUndefined();
  });
});

describe("projectDeferredEventFrame — the owner policy's bounded copy (#E16)", () => {
  const dataOf = (m: ServerToBrowserMessage) => (m as unknown as { event: { data: Record<string, unknown> } }).event.data;
  const big = (n: number) => "r".repeat(n);

  it("drops the timeline and nested objects, cuts result/error, marks the copy", () => {
    const entries = Array.from({ length: 2000 }, (_, i) => ({ i, text: "e".repeat(1000) })); // ~2 MB
    for (const [len, want] of [[0, 0], [8192, 8192], [8193, 8192], [100_000, 8192]] as const) {
      const msg = evFrame("S", "subagent_completed", {
        id: "A",
        result: big(len),
        error: "x".repeat(50 * 1024),
        durationMs: 5,
        details: { status: "completed", entries, liveBlock: { blockId: 1 }, nested: { deep: true }, displayName: "w" },
      });
      const projected = projectDeferredEventFrame(msg);
      const data = dataOf(projected);
      const details = data.details as Record<string, unknown>;
      expect(details.entries).toBeUndefined();
      expect(details.liveBlock).toBeUndefined();
      expect(details.nested).toBeUndefined();
      expect(details.status).toBe("completed");
      expect(details.displayName).toBe("w");
      expect((data.result as string).length).toBe(want);
      expect(Buffer.byteLength(data.error as string)).toBeLessThanOrEqual(SUBAGENT_END_DEFER_TEXT_BYTES);
      expect(data.deferredProjection).toBe(true);
      expect(data.id).toBe("A");
      expect(data.durationMs).toBe(5);
      expect(Buffer.byteLength(JSON.stringify(projected))).toBeLessThanOrEqual(20 * 1024);
    }
  });
});

describe("sendTo defers subagent end frames on a saturated socket (#F7–#F10, #X6)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** A captured socket subscribed to `S`, bootstrap frames discarded. */
  function subscribed(maxWsBuffer = TEST_MAX_WS_BUFFER) {
    const { gateway } = buildDebtGateway(["S"], maxWsBuffer);
    const client = attachCapturedWs(gateway, maxWsBuffer);
    client.ws.emit("message", Buffer.from(JSON.stringify({ type: "subscribe", sessionId: "S" })));
    vi.advanceTimersByTime(0);
    client.drain();
    client.frames.length = 0;
    return { gateway, client };
  }
  const eventsOf = (client: ReturnType<typeof attachCapturedWs>) =>
    client
      .framesOfType<{ event: { eventType: string; data: Record<string, unknown> } }>("event")
      .map((m) => m.event);

  it("defers a saturated end, delivers its projection once on drain (#F7)", () => {
    const { gateway, client } = subscribed();
    client.saturate();
    gateway.broadcastEvent("S", 5, { eventType: "subagent_completed", timestamp: 1, data: { id: "A", result: "done" } });
    expect(eventsOf(client)).toHaveLength(0);
    client.drain();
    vi.advanceTimersByTime(250);
    const ends = eventsOf(client).filter((e) => e.eventType === "subagent_completed");
    expect(ends).toHaveLength(1);
    expect(ends[0].data).toMatchObject({ id: "A", result: "done", deferredProjection: true });
    const stats = gateway.getDroppedFrameStats();
    expect(stats.total).toBe(0);
    expect(stats.deferredFramesByOwner).toEqual({ subagents: 1 });
  });

  it("counts a deferral as deferred, not dropped: 0 before, 1 after (1.7a)", () => {
    const { gateway, client } = subscribed();
    expect(gateway.getDroppedFrameStats().deferredFramesByOwner).toEqual({});
    const totalBefore = gateway.getDroppedFrameStats().total;
    client.saturate();
    gateway.broadcastEvent("S", 5, { eventType: "subagent_failed", timestamp: 1, data: { id: "A", error: "x" } });
    expect(gateway.getDroppedFrameStats().deferredFramesByOwner).toEqual({ subagents: 1 });
    expect(gateway.getDroppedFrameStats().total).toBe(totalBefore);
  });

  it("keeps the real end, the stop answer and the heal, in order (#F9)", () => {
    const { gateway, client } = subscribed();
    client.saturate();
    gateway.broadcastEvent("S", 5, { eventType: "subagent_completed", timestamp: 1, data: { id: "A" } });
    gateway.broadcastEvent("S", 6, { eventType: "subagent_stop_result", timestamp: 2, data: { agentId: "A", phase: "terminal" } });
    gateway.broadcastEvent("S", 7, { eventType: "subagent_failed", timestamp: 3, data: { id: "A", healedBy: "session_ended" } });
    client.drain();
    vi.advanceTimersByTime(250);
    expect(eventsOf(client).map((e) => e.eventType)).toEqual(["subagent_completed", "subagent_stop_result", "subagent_failed"]);
  });

  it("delivers ten projected ends with 2 MB timelines without terminating (#F10)", () => {
    const { gateway, client } = subscribed(4 * 1024 * 1024);
    const entries = Array.from({ length: 2000 }, (_, i) => ({ i, text: "e".repeat(1000) }));
    client.ws.bufferedAmount = 4 * 1024 * 1024 + 1;
    for (let i = 0; i < 10; i++) {
      gateway.broadcastEvent("S", 10 + i, { eventType: "subagent_completed", timestamp: 1, data: { id: `A${i}`, details: { entries } } });
    }
    client.drain();
    vi.advanceTimersByTime(250);
    const ends = eventsOf(client).filter((e) => e.eventType === "subagent_completed");
    expect(ends.map((e) => e.data.id)).toEqual(Array.from({ length: 10 }, (_, i) => `A${i}`));
    expect(client.ws.terminatedCount()).toBe(0);
    expect(gateway.getDroppedFrameStats().stalledSocketsTerminated).toBe(0);
  });
});
