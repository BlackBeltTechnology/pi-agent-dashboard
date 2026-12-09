/**
 * Boundary-payload redaction at the bridge's forwarding sites: the real
 * `registerEnrichedForwarders` / `registerPassThroughForwarders` with a fake pi
 * and connection. Covers test-plan rows E6, E7, E9.
 *
 * See change: bound-bridge-event-payloads (design D1).
 */
import { describe, expect, it, vi } from "vitest";
import { AbortLatch } from "../abort-latch.js";
import { registerEnrichedForwarders, registerPassThroughForwarders } from "../bridge-handlers/forwarders.js";
import { createInstance } from "../bridge-handlers/instance.js";
import { createFollowupBuffer } from "../followup-buffer.js";
import { RetryTracker } from "../retry-tracker.js";
import { createSteerBuffer } from "../steer-buffer.js";

const SID = "s1";

function makeRig(contextUsage: unknown) {
  const handlers = new Map<string, (event: unknown, ctx: unknown) => Promise<void> | void>();
  const pi = {
    on: vi.fn((type: string, handler: (event: unknown, ctx: unknown) => Promise<void> | void) => {
      handlers.set(type, handler);
    }),
    sendUserMessage: vi.fn(),
  };
  const ctx = { isIdle: () => true, hasPendingMessages: () => false, getContextUsage: () => contextUsage };
  const send = vi.fn();
  const inst = createInstance(pi as never, 1, { generation: 1, isAgentStreaming: false } as never, {
    sessionId: SID,
    sessionReady: true,
    safe: (fn: unknown) => fn,
    coalescer: { flush: () => {}, messageStart: () => {} },
    messageKeyOf: () => "k",
    wrapAppendMessageForCtx: () => {},
    wrapCustomPersistenceForCtx: () => {},
    nextNonce: () => "nonce",
    pendingNonces: new WeakMap(),
    assistantMessageGen: 0,
    extractUserMessageText: () => "",
    polling: {},
    abortLatch: new AbortLatch(),
    retryTracker: new RetryTracker({ maxRetries: 3, baseDelayMs: 2000 }),
    sendSyntheticRetryEvent: vi.fn(),
    drainUsage: vi.fn(),
    noteCompactionAnnounced: vi.fn(),
    flushCompactions: vi.fn(),
    runAutoNameOnTurnEnd: vi.fn(),
    emptyActionableGuard: { observe: () => ({ action: "none" }), reset: () => {} },
    connection: { send },
    bridgeFollowUp: createFollowupBuffer(),
    bridgeSteer: createSteerBuffer("n"),
    emitQueueUpdate: vi.fn(),
    enqueueSystemFollowup: vi.fn(),
    drainFollowupQueue: vi.fn(),
  } as never);
  registerEnrichedForwarders(inst);
  registerPassThroughForwarders(inst);
  const fire = async (type: string, event: Record<string, unknown>) => {
    await handlers.get(type)!({ type, ...event }, ctx);
  };
  const forwarded = () =>
    send.mock.calls.map((c) => c[0]).filter((m: { type: string }) => m.type === "event_forward");
  return { fire, forwarded };
}

const turnEnd = () => ({
  turnIndex: 4,
  message: { role: "assistant", content: [{ type: "text", text: "done" }] },
  context: { contextEntries: [{}], contextMessages: [{}], llmMessages: [{}] },
  entries: [{ type: "custom" }],
  toolResults: [{ role: "toolResult" }],
});

describe("turn_end forwarding (bridge-extension)", () => {
  it("E6: turn_end without contextUsage is still redacted", async () => {
    const r = makeRig(undefined);
    await r.fire("turn_end", turnEnd());
    const msgs = r.forwarded();
    expect(msgs).toHaveLength(1);
    const data = msgs[0].event.data;
    expect(data).not.toHaveProperty("contextUsage");
    expect(data).not.toHaveProperty("context");
    expect(data).not.toHaveProperty("entries");
    expect(data).not.toHaveProperty("toolResults");
    expect(data.turnIndex).toBe(4);
    expect(data.message).toEqual({ role: "assistant", content: [{ type: "text", text: "done" }] });
  });

  it("E7: turn_end forwarded with contextUsage enrichment", async () => {
    const usage = { tokens: 46056, contextWindow: 1000000 };
    const r = makeRig(usage);
    await r.fire("turn_end", turnEnd());
    const msgs = r.forwarded();
    expect(msgs).toHaveLength(1);
    const data = msgs[0].event.data;
    expect(data.contextUsage).toEqual(usage);
    expect(data).not.toHaveProperty("context");
    expect(data).not.toHaveProperty("entries");
    expect(data).not.toHaveProperty("toolResults");
  });
});

describe("pass-through forwarding (catch-all-event-forwarding)", () => {
  it("E9: session_before_compact and session_before_tree are forwarded without their arrays", async () => {
    const r = makeRig(undefined);
    await r.fire("session_before_compact", {
      branchEntries: [1, 2],
      preparation: { messagesToSummarize: [1], turnPrefixMessages: [1], firstKeptEntryId: "e9" },
      reason: "threshold",
    });
    await r.fire("session_before_tree", {
      preparation: { entriesToSummarize: [1], targetId: "t" },
    });
    const msgs = r.forwarded();
    expect(msgs).toHaveLength(2);
    const compact = msgs[0].event.data;
    expect(compact).not.toHaveProperty("branchEntries");
    expect(compact.preparation).toEqual({ firstKeptEntryId: "e9" });
    expect(compact.reason).toBe("threshold");
    const tree = msgs[1].event.data;
    expect(tree.preparation).toEqual({ targetId: "t" });
  });
});
