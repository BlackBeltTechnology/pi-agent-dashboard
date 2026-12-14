import { describe, it, expect } from "vitest";
import { buildContextUsageMap } from "../context-usage.js";
import type { ContextUsageInfo } from "../../components/session/SessionList.js";

describe("buildContextUsageMap", () => {
  it("uses the live event-reducer tokens, and the session's resolved window as the denominator", () => {
    // Tokens still prefer the reducer; the window is the server-resolved session value (D7).
    const states = new Map([["s1", { contextUsage: { tokens: 5000, contextWindow: 200000 } }]]);
    const sessions = new Map([["s1", { contextTokens: 999, contextWindow: 999 }]]);
    const map = buildContextUsageMap(states, sessions);
    expect(map.get("s1")).toEqual({ tokens: 5000, contextWindow: 999 });
  });

  it("uses the reducer value alone when the session has no window", () => {
    const states = new Map([["s1", { contextUsage: { tokens: 5000, contextWindow: 200000 } }]]);
    const sessions = new Map([["s1", { contextTokens: 999 }]]);
    expect(buildContextUsageMap(states, sessions).get("s1")).toEqual({ tokens: 5000, contextWindow: 200000 });
  });

  it("falls back to persisted contextTokens + contextWindow when no live value", () => {
    // Header must show the same filled bar as the card before any live turn.
    const states = new Map<string, { contextUsage?: ContextUsageInfo }>([["s1", {}]]);
    const sessions = new Map([["s1", { contextTokens: 42000, contextWindow: 256000 }]]);
    const map = buildContextUsageMap(states, sessions);
    expect(map.get("s1")).toEqual({ tokens: 42000, contextWindow: 256000 });
  });

  it("omits sessions with neither live nor persisted usage", () => {
    const states = new Map<string, { contextUsage?: ContextUsageInfo }>([["s1", {}]]);
    const sessions = new Map([["s1", {}]]);
    const map = buildContextUsageMap(states, sessions);
    expect(map.has("s1")).toBe(false);
  });

  it("treats persisted contextTokens of 0 as valid (tokens=0, not omitted)", () => {
    const states = new Map<string, { contextUsage?: ContextUsageInfo }>();
    const sessions = new Map([["s1", { contextTokens: 0, contextWindow: 256000 }]]);
    const map = buildContextUsageMap(states, sessions);
    expect(map.get("s1")).toEqual({ tokens: 0, contextWindow: 256000 });
  });
});

describe("buildContextUsageMap — authoritative window (D7)", () => {
  it("E25: the session window replaces a stale reducer window; tokens stay the reducer's", () => {
    const states = new Map([["s1", { contextUsage: { tokens: 50000, contextWindow: 200000 } }]]);
    const sessions = new Map([["s1", { contextWindow: 1_000_000 }]]);
    expect(buildContextUsageMap(states, sessions).get("s1")).toEqual({ tokens: 50000, contextWindow: 1_000_000 });
  });

  it("E25: an absent or zero session window falls back to the reducer's 200k", () => {
    const states = new Map([["s1", { contextUsage: { tokens: 50000, contextWindow: 200000 } }]]);
    expect(buildContextUsageMap(states, new Map([["s1", {}]])).get("s1")).toEqual({ tokens: 50000, contextWindow: 200000 });
    expect(buildContextUsageMap(states, new Map([["s1", { contextWindow: 0 }]])).get("s1")).toEqual({ tokens: 50000, contextWindow: 200000 });
  });

  it("keeps the compaction badge when the window is overridden", () => {
    const compaction = { isCompacting: false } as any;
    const states = new Map([["s1", { contextUsage: { tokens: 1, contextWindow: 200000 }, compaction }]]);
    const sessions = new Map([["s1", { contextWindow: 1_000_000 }]]);
    expect(buildContextUsageMap(states, sessions).get("s1")).toMatchObject({ contextWindow: 1_000_000, compaction });
  });

  it("E14: an idle session with only persisted usage shows the true window", () => {
    const sessions = new Map([["s1", { contextTokens: 50000, contextWindow: 1_000_000 }]]);
    expect(buildContextUsageMap(new Map(), sessions).get("s1")).toEqual({ tokens: 50000, contextWindow: 1_000_000 });
  });

  it("F1: a session_updated model switch converges the map to the new window without a turn_end", () => {
    const states = new Map([["s1", { contextUsage: { tokens: 50000, contextWindow: 1_000_000 } }]]);
    let sessions = new Map([["s1", { model: "m1", contextTokens: 50000, contextWindow: 1_000_000 }]]);
    expect(buildContextUsageMap(states, sessions).get("s1")?.contextWindow).toBe(1_000_000);
    // useMessageHandler's `session_updated` branch: `{ ...existing, ...msg.updates }`.
    const updates = { model: "m2", contextWindow: 200_000 };
    sessions = new Map([["s1", { ...sessions.get("s1")!, ...updates }]]);
    expect(buildContextUsageMap(states, sessions).get("s1")?.contextWindow).toBe(200_000);
  });
});
