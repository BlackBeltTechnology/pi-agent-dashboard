import { describe, expect, it } from "vitest";
import { isCurrentSubscription, nextSubscriptionGen, recordPluginSubscribe } from "../rehydrate-subscribe.js";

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
});
