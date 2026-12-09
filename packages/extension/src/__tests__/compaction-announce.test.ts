/**
 * Live announcement of compactions pi does not announce (design B10): the real
 * `registerEnrichedForwarders` + real `registerSessionShutdown` + real
 * `UsageDrain` / `flushCompactionsAndSend` + real `replaySessionEntries`, driven
 * with pi's event order against a recording connection. Only pi itself and the
 * bridge.ts entry point are absent; bridge.ts wiring is pinned in its text.
 *
 * test-plan #E43 #E44 #E45 #E46 #E47 #E48 #E49.
 * See change: context-manager-blackhole-fork (group 6).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialState, reduceEvent } from "../../../client/src/lib/chat/event-reducer.js";
import { AbortLatch } from "../abort-latch.js";
import { registerEnrichedForwarders } from "../bridge-handlers/forwarders.js";
import { registerSessionShutdown } from "../bridge-handlers/lifecycle.js";
import { createFollowupBuffer } from "../followup-buffer.js";
import { drainOneFollowup } from "../followup-drain.js";
import { RetryTracker } from "../retry-tracker.js";
import { replaySessionEntries } from "../session-sync.js";
import { drainUsageAndSend, flushCompactionsAndSend, UsageDrain } from "../usage-drain.js";
import { makeStubInstance, makeStubPi } from "./helpers/bridge-instance-stub.js";
import { readBridgeSource } from "./helpers/bridge-source.js";
import { makeSm, usage } from "./helpers/usage-drain-fixtures.js";

const SID = "S1";
const T = (s: string) => `2026-05-01T10:00:${s}.000Z`;

const msg = (id: string, parentId: string | null = null) => ({
  type: "message", id, parentId, timestamp: T("00"), message: { role: "user", content: "x" },
});
const compaction = (id: string, ts = "30", extra: Record<string, unknown> = {}) => ({
  type: "compaction", id, parentId: null, timestamp: T(ts), summary: "S", firstKeptEntryId: "h1", tokensBefore: 9, ...extra,
});

function makeRig(initial: any[] = [msg("h1")]) {
  const sm = makeSm(SID, initial);
  const drain = new UsageDrain();
  drain.baseline(sm);
  const sent: any[] = [];
  const connection = { send: vi.fn((m: unknown) => { sent.push(m); }), disconnect: vi.fn(), pauseAutoStart: vi.fn() };
  const pi = makeStubPi();
  const followUp = createFollowupBuffer();
  const ctx = { sessionManager: sm, isIdle: () => true, hasPendingMessages: () => false };
  const { inst } = makeStubInstance({
    connection: connection as never,
    sessionId: SID,
    sessionReady: true,
    coalescer: { flush: () => {}, messageStart: () => {}, clear: () => {} } as never,
    polling: {} as never,
    abortLatch: new AbortLatch(),
    retryTracker: new RetryTracker({ maxRetries: 3, baseDelayMs: 2000 }),
    sendSyntheticRetryEvent: vi.fn(),
    usageDrain: drain,
    // Same wiring as bridge.ts (pinned below).
    drainUsage: (c: any) => drainUsageAndSend(drain, c.sessionManager, (m) => connection.send(m)),
    noteCompactionAnnounced: (id: string) => drain.noteCompactionAnnounced(id),
    flushCompactions: (c: any, point) =>
      flushCompactionsAndSend(drain, c.sessionManager, SID, point, (m) => connection.send(m)),
    runAutoNameOnTurnEnd: vi.fn(),
    emptyActionableGuard: { observe: () => ({ action: "none" }), reset: () => {} } as never,
    bridgeFollowUp: followUp,
    emitQueueUpdate: vi.fn(),
    drainFollowupQueue: () => {
      drainOneFollowup({
        buffer: followUp,
        ctx,
        emitQueueUpdate: () => {},
        sendUserMessage: () => { sent.push({ type: "__follow_up_send" }); },
      });
    },
    mcpRegistrar: { onSessionShutdown: vi.fn() } as never,
  }, { pi });
  registerEnrichedForwarders(inst);
  registerSessionShutdown(inst);

  const fire = async (type: string, event: Record<string, unknown> = {}) => {
    for (const h of pi.handlers.get(type) ?? []) await h({ type, ...event }, ctx);
  };
  /** pi's `turn_end` boundary: the forwarded event, then the bridge's usage drain. */
  const turnEnd = async () => {
    await fire("turn_end");
    inst.drainUsage(ctx);
  };
  /** Reduced client state over every forwarded session_compact / replayed one. */
  const boundaryRows = () => {
    let state = createInitialState();
    for (const m of sent) {
      if (m.type === "event_forward" && m.event.eventType === "session_compact") state = reduceEvent(state, m.event);
    }
    return state.messages.filter((x) => x.content === "── Session compacted ──").length;
  };
  const compacts = () => sent.filter((m) => m.type === "event_forward" && m.event.eventType === "session_compact");
  const order = () => sent.map((m) => (m.type === "event_forward" ? m.event.eventType : m.type));
  return { sm, drain, sent, connection, pi, inst, ctx, followUp, fire, turnEnd, boundaryRows, compacts, order };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("#E43 boundary compaction at turn_end is announced before the next turn_start", () => {
  it("one metadata-free session_compact (entry timestamp) precedes turn_start; reducer yields 1 row", async () => {
    const r = makeRig();
    await r.fire("turn_start");
    await r.turnEnd();
    r.sm.append(compaction("c1")); // persisted after every turn_end handler ran
    await r.fire("turn_start");

    expect(r.order().filter((t) => t === "session_compact" || t === "turn_start")).toEqual(["turn_start", "session_compact", "turn_start"]);
    const [c] = r.compacts();
    expect(c.event.timestamp).toBe(new Date(T("30")).getTime());
    expect(c.event.data).toEqual({ type: "session_compact" });
    expect(r.boundaryRows()).toBe(1);
  });
});

describe("#E44 compaction at agent_before_settle precedes agent_settled and the follow-up send", () => {
  it("session_compact, then agent_settled, then the follow-up", async () => {
    const r = makeRig();
    r.followUp.push({ text: "next" });
    await r.fire("agent_end", { messages: [{ role: "assistant", stopReason: "end_turn" }] });
    r.sm.append(compaction("c1"));
    await r.fire("agent_settled");
    vi.advanceTimersByTime(0);

    const seq = r.order().filter((t) => ["session_compact", "agent_settled", "__follow_up_send"].includes(t));
    expect(seq).toEqual(["session_compact", "agent_settled", "__follow_up_send"]);
  });
});

describe("#E45 pi's own session_compact is not synthesized again", () => {
  it("no synthesized event for that id at the next turn_start and agent_settled", async () => {
    const r = makeRig();
    await r.turnEnd();
    r.sm.append(compaction("c1"));
    // pi's own compaction: persisted, then session_compact carrying the entry.
    await r.fire("session_compact", { compactionEntry: { id: "c1", systemMessage: "big" }, reason: "threshold", willRetry: false });
    expect(r.compacts()).toHaveLength(1);
    expect(r.compacts()[0].event.data).not.toHaveProperty("compactionEntry");
    await r.fire("turn_start");
    await r.fire("agent_settled");
    expect(r.compacts()).toHaveLength(1);
  });
});

describe("#E46 peek then drain announces once", () => {
  it("first seen by the turn-N turn_start peek, passed again by turn-N turn_end → one event over N, N+1", async () => {
    const r = makeRig();
    r.sm.append(compaction("c1"));
    await r.fire("turn_start"); // peek announces it (cursor unmoved)
    expect(r.drain.getCursor()?.lastEntryId).toBe("h1");
    await r.turnEnd(); // the usage drain passes c1 again
    await r.fire("turn_start"); // turn N+1
    await r.fire("agent_settled");
    expect(r.compacts()).toHaveLength(1);
  });
});

describe("#E47 compaction just before shutdown", () => {
  it("session_compact is forwarded before session_unregister", async () => {
    const r = makeRig();
    await r.turnEnd();
    r.sm.append(compaction("c1"));
    const shutdown = r.fire("session_shutdown", { reason: "quit" });
    await vi.advanceTimersByTimeAsync(200);
    await shutdown;
    const types = r.order();
    expect(types).toContain("session_compact");
    expect(types.indexOf("session_compact")).toBeLessThan(types.indexOf("session_unregister"));
    expect(r.compacts()).toHaveLength(1);
  });

  it("clearCompactions drops the announced set and the pending list (session change / shutdown)", () => {
    const sm = makeSm(SID, [msg("h1")]);
    const d = new UsageDrain();
    d.baseline(sm);
    sm.append(compaction("c1"));
    const out: unknown[] = [];
    d.peekCompactions(sm);
    d.flushCompactions(SID, (m) => out.push(m));
    d.peekCompactions(sm);
    d.flushCompactions(SID, (m) => out.push(m));
    expect(out).toHaveLength(1); // announced set suppresses the second look
    d.clearCompactions();
    d.peekCompactions(sm);
    d.flushCompactions(SID, (m) => out.push(m));
    expect(out).toHaveLength(2); // cleared set: the entry is announceable again
  });
});

describe("#E48 reconnect replays before the next turn_start", () => {
  it("the replayed compaction is recorded as announced; exactly one boundary row", async () => {
    const r = makeRig([msg("h1")]);
    r.sm.append(compaction("c1"));
    // Reconnect: the bridge replays the branch (usage cursor untouched).
    replaySessionEntries({
      sessionId: SID,
      cachedCtx: r.ctx,
      connection: r.connection,
      onEntriesReplayed: (entries: readonly unknown[]) => r.drain.noteCompactionsReplayed(entries),
    } as never);
    expect(r.compacts()).toHaveLength(1);
    expect(r.compacts()[0].replay).toBe(true);
    await r.fire("turn_start");
    await r.fire("agent_settled");
    expect(r.compacts()).toHaveLength(1);
    expect(r.boundaryRows()).toBe(1);
  });
});

describe("#E49 /tree navigation to another branch", () => {
  it("a boundary compaction appended on the new branch is announced exactly once", async () => {
    const r = makeRig([msg("h1"), msg("a1", "h1"), msg("a2", "a1")]);
    await r.turnEnd();
    await r.fire("turn_start");
    // /tree → branch from a1 (getEntries() stays the whole append log), then a compaction there.
    r.sm.append(msg("b1", "a1"));
    r.sm.append(compaction("c1", "40"));
    await r.fire("turn_start");
    await r.turnEnd();
    await r.fire("turn_start");
    await r.fire("agent_settled");
    expect(r.compacts()).toHaveLength(1);
  });
});

describe("usage drain never forwards compaction as usage without usage; compaction usage still flows once", () => {
  it("a compaction with usage announces once and records usage once", async () => {
    const r = makeRig();
    r.sm.append(compaction("c1", "30", { usage: usage({ input: 4000 }) }));
    await r.fire("turn_start");
    await r.turnEnd();
    await r.fire("agent_settled");
    expect(r.compacts()).toHaveLength(1);
    expect(r.sent.filter((m) => m.type === "usage_recorded")).toHaveLength(1);
  });
});

describe("bridge.ts wiring", () => {
  /** @structural-pin bridge.ts cannot be instantiated in a test; its B10 wiring is pinned in its text */
  it("bridge.ts builds the instance hooks over one UsageDrain and records replayed ids", () => {
    const src = readBridgeSource("bridge.ts");
    expect(src).toContain("noteCompactionAnnounced = (id) => usageDrain.noteCompactionAnnounced(id)");
    expect(src).toContain("flushCompactionsAndSend(usageDrain,");
    expect(src).toContain("onEntriesReplayed: (entries) => usageDrain.noteCompactionsReplayed(entries)");
  });

  it("forwarders flush at turn_start before the forward and at agent_settled right after the drain", () => {
    const src = readBridgeSource("bridge-handlers/forwarders.ts");
    expect(src).toContain('flushCompactions(ctx, "turn_start")');
    const drainAt = src.indexOf("drainUsage(ctx)");
    const flushAt = src.indexOf('flushCompactions(ctx, "settle")');
    expect(flushAt).toBeGreaterThan(drainAt);
    expect(flushAt).toBeLessThan(src.indexOf("retryTracker.observeAgentSettled"));
    expect(src.indexOf("noteCompactionAnnounced(")).toBeLessThan(src.indexOf("redactCompactionEntry(event as"));
  });
});
