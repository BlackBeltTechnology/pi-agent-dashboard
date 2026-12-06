/**
 * Side-thread relay: late-subscriber dedupe, bridge-lost grace, bridge
 * reconnect before the grace. Fake clock, no sockets.
 *
 * Covers test-plan #X7 (server dedupe), #X14 (bridge lost mid-answer) and
 * #X15 (bridge reconnect before the grace). Harness glue follows
 * `commit-draft-relay.test.ts` (fake timers) and
 * `pi-gateway-duplicate-register.test.ts` (close / re-register shape).
 * See change: add-btw-side-thread (tasks 4.11, 4.13, 4.14).
 */

import type { ServerToBrowserMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { type BtwStateSnapshot, emptyBtwState } from "@blackbelt-technology/pi-dashboard-shared/btw.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BTW_BRIDGE_LOST_GRACE_MS, createBtwRelay } from "../btw-relay.js";

const SID = "s1";

const thread = {
  threadId: "th1",
  turns: [{ turnId: "t0", question: "q0", answer: "a0", status: "done" as const, model: "p/m" }],
} as unknown as BtwStateSnapshot["thread"];

function stateWith(inFlight: BtwStateSnapshot["inFlight"]): BtwStateSnapshot {
  return { ...emptyBtwState(), thread, inFlight, busy: inFlight !== null };
}

function inFlight(partial: string, seq: number, turnId = "T") {
  return { turnId, kind: "turn" as const, question: "why?", partial, seq, startedAt: 1 };
}

/** Fan-out recorder: one frame list per fake browser subscribed to SID. */
function harness() {
  const browsers: ServerToBrowserMessage[][] = [];
  const relay = createBtwRelay({
    sendToSubscribers: (_sid, msg) => {
      for (const b of browsers) b.push(msg);
    },
  });
  const subscribe = (): ServerToBrowserMessage[] => {
    const frames: ServerToBrowserMessage[] = [];
    relay.replayTo(SID, (m) => frames.push(m));
    browsers.push(frames);
    return frames;
  };
  return { relay, subscribe };
}

const delta = (seq: number, text: string, turnId = "T") =>
  ({ type: "btw_delta", sessionId: SID, threadId: "th1", turnId, seq, delta: text }) as const;

const stateFrames = (frames: ServerToBrowserMessage[]) =>
  frames.filter((m): m is Extract<ServerToBrowserMessage, { type: "btw_state" }> => m.type === "btw_state");
const deltaFrames = (frames: ServerToBrowserMessage[]) =>
  frames.filter((m): m is Extract<ServerToBrowserMessage, { type: "btw_delta" }> => m.type === "btw_delta");

/** Fold frames the way the client does: replace on state, append on matching newer delta. */
function render(frames: ServerToBrowserMessage[]): string {
  let st = null as BtwStateSnapshot | null;
  for (const m of frames) {
    if (m.type === "btw_state") st = m.state;
    else if (m.type === "btw_delta" && st?.inFlight && st.inFlight.turnId === m.turnId && m.seq > st.inFlight.seq) {
      st = { ...st, inFlight: { ...st.inFlight, partial: st.inFlight.partial + m.delta, seq: m.seq } };
    }
  }
  return st?.inFlight?.partial ?? "";
}

describe("btw relay — late subscriber dedupe (X7)", () => {
  it("drops deltas at or below the snapshot seq and relays only seq 10", () => {
    const { relay, subscribe } = harness();
    relay.onState(SID, stateWith(inFlight("123456789", 9)));
    const b = subscribe(); // B subscribes after the snapshot
    // Replayed snapshot first.
    expect(stateFrames(b)).toHaveLength(1);
    expect(stateFrames(b)[0]?.state.inFlight?.seq).toBe(9);

    relay.onDelta(delta(8, "X"));
    relay.onDelta(delta(9, "X"));
    relay.onDelta(delta(10, "A"));

    expect(deltaFrames(b).map((d) => d.seq)).toEqual([10]);
    expect(render(b)).toBe("123456789A");
    // The cache folded seq 10 in: a later subscriber starts from it, no duplicate.
    const c = subscribe();
    expect(stateFrames(c)[0]?.state.inFlight).toMatchObject({ partial: "123456789A", seq: 10 });
    expect(deltaFrames(c)).toHaveLength(0);
  });

  it("drops a delta for a turn that is not in flight", () => {
    const { relay, subscribe } = harness();
    const b = subscribe();
    relay.onDelta(delta(1, "orphan")); // no cached state at all
    relay.onState(SID, stateWith(inFlight("", 0)));
    relay.onDelta(delta(1, "stale", "OTHER"));
    expect(deltaFrames(b)).toHaveLength(0);
  });
});

describe("btw relay — bridge lost / reconnect (X14, X15)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("X14: marks the in-flight turn interrupted for every subscriber after 10 s, earlier exchanges unchanged", () => {
    const { relay, subscribe } = harness();
    relay.onState(SID, stateWith(inFlight("abc", 3)));
    const b1 = subscribe();
    const b2 = subscribe();

    relay.onBridgeLost(SID);
    vi.advanceTimersByTime(BTW_BRIDGE_LOST_GRACE_MS + 1);

    for (const b of [b1, b2]) {
      const last = stateFrames(b).at(-1)?.state;
      expect(last?.interrupted).toEqual({ turnId: "T", partial: "abc" });
      expect(last?.inFlight).toBeNull();
      expect(last?.busy).toBe(false);
      expect(last?.thread).toEqual(thread);
    }
    // No further deltas for T are relayed.
    relay.onDelta(delta(4, "d"));
    expect(deltaFrames(b1)).toHaveLength(0);
    expect(deltaFrames(b2)).toHaveLength(0);
    // A browser subscribing now sees the interrupted state.
    const late = subscribe();
    expect(stateFrames(late)[0]?.state.interrupted).toEqual({ turnId: "T", partial: "abc" });
  });

  it("X14: stays quiet just before the grace", () => {
    const { relay, subscribe } = harness();
    relay.onState(SID, stateWith(inFlight("abc", 3)));
    const b = subscribe();
    relay.onBridgeLost(SID);
    vi.advanceTimersByTime(BTW_BRIDGE_LOST_GRACE_MS - 1);
    expect(stateFrames(b)).toHaveLength(1); // just the replayed snapshot
  });

  it("no timer when nothing is in flight", () => {
    const { relay, subscribe } = harness();
    relay.onState(SID, stateWith(null));
    const b = subscribe();
    relay.onBridgeLost(SID);
    vi.advanceTimersByTime(BTW_BRIDGE_LOST_GRACE_MS * 2);
    expect(stateFrames(b)).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("X15: a bridge back before the grace never interrupts; final answer has no gap or duplicate", () => {
    const { relay, subscribe } = harness();
    relay.onState(SID, stateWith(inFlight("abc", 3)));
    const b1 = subscribe();
    const b2 = subscribe();

    relay.onBridgeLost(SID);
    vi.advanceTimersByTime(9000);
    relay.onBridgeBack(SID); // register
    // Bridge resends the authoritative snapshot: partial seq 1–6.
    relay.onState(SID, stateWith(inFlight("abcdef", 6)));
    // Deltas 7–9 (a replayed 6 is deduped), then the turn completes.
    relay.onDelta(delta(6, "f"));
    relay.onDelta(delta(7, "g"));
    relay.onDelta(delta(8, "h"));
    relay.onDelta(delta(9, "i"));
    relay.onState(SID, { ...stateWith(null), thread });
    vi.advanceTimersByTime(BTW_BRIDGE_LOST_GRACE_MS * 2);

    for (const b of [b1, b2]) {
      expect(stateFrames(b).some((f) => f.state.interrupted)).toBe(false);
      // Live answer text assembled from the frames before the completion state.
      const beforeDone = b.slice(0, -1);
      expect(render(beforeDone)).toBe("abcdefghi");
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a fresh btw_state alone (no register signal) also cancels the grace", () => {
    const { relay, subscribe } = harness();
    relay.onState(SID, stateWith(inFlight("abc", 3)));
    const b = subscribe();
    relay.onBridgeLost(SID);
    vi.advanceTimersByTime(9000);
    relay.onState(SID, stateWith(inFlight("abc", 3)));
    vi.advanceTimersByTime(BTW_BRIDGE_LOST_GRACE_MS);
    expect(stateFrames(b).every((f) => !f.state.interrupted)).toBe(true);
  });

  it("forget drops the cache and the pending timer", () => {
    const { relay, subscribe } = harness();
    relay.onState(SID, stateWith(inFlight("abc", 3)));
    const b = subscribe();
    relay.onBridgeLost(SID);
    relay.forget(SID);
    vi.advanceTimersByTime(BTW_BRIDGE_LOST_GRACE_MS * 2);
    expect(stateFrames(b)).toHaveLength(1);
    expect(relay.getState(SID)).toBeUndefined();
  });
});
