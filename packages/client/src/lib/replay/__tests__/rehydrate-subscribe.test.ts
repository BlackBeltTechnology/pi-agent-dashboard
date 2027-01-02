import { describe, expect, it } from "vitest";
import { createInitialState } from "../../chat/event-reducer.js";
import {
  isCurrentSubscription,
  isMetadataOnlySessionState,
  mergeRehydratedSessionState,
  nextSubscriptionGen,
  recordPluginSubscribe,
} from "../rehydrate-subscribe.js";

describe("rehydrate-subscribe generation guard", () => {
  it("ignores stale rehydrate resolution after rapid evict and re-select", async () => {
    const gens = new Map<string, number>();
    const subscribed = new Set<string>();

    // First select -> subscribe
    subscribed.add("s1");
    const gen1 = nextSubscriptionGen(gens, "s1");

    let resolveFirst!: (val: string) => void;
    const firstRehydrate = new Promise<string>((r) => {
      resolveFirst = r;
    });

    // Evict s1: deletes from subscribed and bumps generation
    subscribed.delete("s1");
    nextSubscriptionGen(gens, "s1");

    // Rapid re-select s1
    subscribed.add("s1");
    const gen2 = nextSubscriptionGen(gens, "s1");

    const applied: number[] = [];
    const p1 = firstRehydrate.then(() => {
      if (!isCurrentSubscription(gens, subscribed, "s1", gen1)) return;
      applied.push(gen1);
    });
    const p2 = Promise.resolve("second").then(() => {
      if (!isCurrentSubscription(gens, subscribed, "s1", gen2)) return;
      applied.push(gen2);
    });

    resolveFirst("first");
    await Promise.all([p1, p2]);

    expect(applied).toEqual([gen2]);
  });

  it("recordPluginSubscribe records only when connected", () => {
    const subscribed = new Set<string>();
    const pluginSubscribed = new Set<string>();

    recordPluginSubscribe({ type: "subscribe", sessionId: "s-off" }, "disconnected", subscribed, pluginSubscribed);
    expect(subscribed.has("s-off")).toBe(false);
    expect(pluginSubscribed.has("s-off")).toBe(false);

    recordPluginSubscribe({ type: "subscribe", sessionId: "s-on" }, "connected", subscribed, pluginSubscribed);
    expect(subscribed.has("s-on")).toBe(true);
    expect(pluginSubscribed.has("s-on")).toBe(true);
  });

  it("restores cached transcript over metadata-only state while preserving newer metadata", () => {
    const cached = {
      ...createInitialState(),
      messages: [{ id: "m1", role: "user", content: "hello", timestamp: 1 } as never],
      model: { provider: "anthropic", id: "old" } as never,
      thinkingLevel: "low",
    };
    const metaOnly = {
      ...createInitialState(),
      model: { provider: "anthropic", id: "new" } as never,
      thinkingLevel: "high",
    };
    expect(isMetadataOnlySessionState(metaOnly)).toBe(true);

    const prev = new Map([["s1", metaOnly]]);
    const next = mergeRehydratedSessionState(prev, "s1", cached);
    const merged = next.get("s1")!;
    expect(merged.messages).toHaveLength(1);
    expect(merged.model).toEqual({ provider: "anthropic", id: "new" });
    expect(merged.thinkingLevel).toBe("high");
  });

  it("does not clobber live transcript or error state during rehydration", () => {
    const cached = {
      ...createInitialState(),
      messages: [{ id: "m1", role: "user", content: "cached", timestamp: 1 } as never],
    };
    const liveWithMessage = {
      ...createInitialState(),
      messages: [{ id: "m2", role: "user", content: "live", timestamp: 2 } as never],
      model: { provider: "anthropic", id: "new" } as never,
    };
    const liveWithError = {
      ...createInitialState(),
      model: { provider: "anthropic", id: "new" } as never,
      lastError: { message: "boom", timestamp: 3 },
    };
    expect(isMetadataOnlySessionState(liveWithMessage)).toBe(false);
    expect(isMetadataOnlySessionState(liveWithError)).toBe(false);

    const prev1 = new Map([["s1", liveWithMessage]]);
    expect(mergeRehydratedSessionState(prev1, "s1", cached)).toBe(prev1);

    const prev2 = new Map([["s1", liveWithError]]);
    expect(mergeRehydratedSessionState(prev2, "s1", cached)).toBe(prev2);
  });
});
