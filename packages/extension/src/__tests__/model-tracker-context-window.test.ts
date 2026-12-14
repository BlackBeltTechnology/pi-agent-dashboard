/**
 * model_update carries the model's window and dedups on it.
 * See change: authoritative-context-window (test-plan #E3).
 */
import { describe, expect, it } from "vitest";
import type { BridgeContext } from "../bridge-context.js";
import { sendModelUpdateIfChanged } from "../model-tracker.js";

const ctxFor = (id: string, contextWindow: number | undefined) => ({
  model: { provider: "anthropic", id },
  getContextUsage: () => (contextWindow === undefined ? undefined : { contextWindow }),
});

function makeBc(over: Partial<BridgeContext> = {}) {
  const sent: any[] = [];
  const bc = {
    pi: { getThinkingLevel: () => "medium" },
    connection: { send: (m: any) => sent.push(m) },
    sessionId: "s1",
    lastModel: "anthropic/m1",
    lastContextWindow: 1_000_000,
    lastThinkingLevel: "medium",
    cachedCtx: ctxFor("m1", 1_000_000),
    ...over,
  } as any as BridgeContext;
  return { bc, sent };
}

describe("sendModelUpdateIfChanged context window", () => {
  it("E3a: a model switch sends the new window", () => {
    const { bc, sent } = makeBc({ cachedCtx: ctxFor("m2", 200_000) as any });
    sendModelUpdateIfChanged(bc);
    expect(sent).toEqual([
      { type: "model_update", sessionId: "s1", model: "anthropic/m2", contextWindow: 200_000, thinkingLevel: "medium" },
    ]);
    expect(bc.lastContextWindow).toBe(200_000);
  });

  it("E3b: same model and same window → no send", () => {
    const { bc, sent } = makeBc();
    sendModelUpdateIfChanged(bc);
    expect(sent).toEqual([]);
  });

  it("E3c: same model, window-only change → one send with the new window", () => {
    const { bc, sent } = makeBc({ cachedCtx: ctxFor("m1", 400_000) as any });
    sendModelUpdateIfChanged(bc);
    expect(sent).toHaveLength(1);
    expect(sent[0].contextWindow).toBe(400_000);
    expect(bc.lastContextWindow).toBe(400_000);
  });

  it("omits the key when pi has no valid window", () => {
    const { bc, sent } = makeBc({ cachedCtx: ctxFor("m2", undefined) as any });
    sendModelUpdateIfChanged(bc);
    expect(sent).toHaveLength(1);
    expect("contextWindow" in sent[0]).toBe(false);
  });
});
