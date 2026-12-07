/**
 * The replayed `btw_state` event reduces into `SessionState.btw` (thread + staleness only) and never
 * renders a chat row. See change: add-btw-side-thread (D3, D8; test-plan: "Unknown payload version").
 */
import type { BtwStateSnapshot } from "@blackbelt-technology/pi-dashboard-shared/btw.js";
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { describe, expect, it } from "vitest";
import { applyBtwReplay } from "../btw-state.js";
import { createInitialState, reduceEvent } from "../event-reducer.js";

const snap = (over: Partial<BtwStateSnapshot> = {}): BtwStateSnapshot => ({
  thread: null, inFlight: null, draft: null, busy: false, staleness: null, ...over,
});
const event = (state: unknown): DashboardEvent =>
  ({ eventType: "btw_state", timestamp: 1, data: { type: "btw_state", state } }) as DashboardEvent;
const thread = { threadId: "th", seed: { copiedAtEntryId: null, copiedUserTurns: 0, mainTurnInProgress: false, truncated: false, at: "x" }, turns: [], handoffs: [] };

describe("replayed btw_state event", () => {
  it("folds into state.btw and adds no chat row", () => {
    const next = reduceEvent(createInitialState(), event(snap({ thread, staleness: { turnsSince: 2 } })));
    expect(next.btw?.thread?.threadId).toBe("th");
    expect(next.btw?.staleness).toEqual({ turnsSince: 2 });
    expect(next.messages).toEqual([]);
  });

  it("a malformed payload is ignored (no slice, no row)", () => {
    const next = reduceEvent(createInitialState(), event(undefined));
    expect(next.btw).toBeUndefined();
    expect(next.messages).toEqual([]);
  });

  it("replaces thread and staleness but keeps the live-only fields", () => {
    const live = { ...createInitialState(), btw: snap({ inFlight: { turnId: "t", kind: "turn", question: "q", partial: "p", seq: 1, startedAt: 0 }, busy: true }) };
    const next = applyBtwReplay(live, snap({ thread, staleness: { otherBranch: true } }));
    expect(next.btw?.thread?.threadId).toBe("th");
    expect(next.btw?.staleness).toEqual({ otherBranch: true });
    expect(next.btw?.inFlight?.partial).toBe("p");
    expect(next.btw?.busy).toBe(true);
  });

  it("a cleared thread replays as no thread", () => {
    const live = { ...createInitialState(), btw: snap({ thread }) };
    expect(applyBtwReplay(live, snap()).btw?.thread).toBeNull();
  });
});
