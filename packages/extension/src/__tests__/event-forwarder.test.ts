import { describe, it, expect, vi } from "vitest";
import {
  mapEventToProtocol,
  redactBeforeSettleContext,
  redactCompactionEntry,
  redactSessionBeforeCompact,
  redactSessionBeforeTree,
  redactTurnEndBoundary,
} from "../event-forwarder.js";
import { registerEnrichedForwarders, registerPassThroughForwarders } from "../bridge-handlers/forwarders.js";
import { createInstance } from "../bridge-handlers/instance.js";

describe("mapEventToProtocol", () => {
  const sessionId = "test-session-1";

  it("should map a message_update event", () => {
    const piEvent = {
      type: "message_update",
      message: {
        role: "assistant",
        content: [{ type: "text", text: "Hello world" }],
      },
    };

    const result = mapEventToProtocol(sessionId, piEvent);
    expect(result.type).toBe("event_forward");
    expect(result.sessionId).toBe(sessionId);
    expect(result.event.eventType).toBe("message_update");
    expect(result.event.timestamp).toBeGreaterThan(0);
    expect(result.event.data).toEqual(piEvent);
  });

  it("should map a tool_execution_start event", () => {
    const piEvent = {
      type: "tool_execution_start",
      toolCallId: "tc1",
      toolName: "bash",
      args: { command: "ls -la" },
    };

    const result = mapEventToProtocol(sessionId, piEvent);
    expect(result.event.eventType).toBe("tool_execution_start");
    expect(result.event.data.toolName).toBe("bash");
  });

  it("should map an agent_start event", () => {
    const piEvent = { type: "agent_start" };
    const result = mapEventToProtocol(sessionId, piEvent);
    expect(result.event.eventType).toBe("agent_start");
  });

  it("should map an agent_end event", () => {
    const piEvent = { type: "agent_end", messages: [] };
    const result = mapEventToProtocol(sessionId, piEvent);
    expect(result.event.eventType).toBe("agent_end");
  });

  it("should map a turn_end event", () => {
    const piEvent = {
      type: "turn_end",
      turnIndex: 2,
      message: { role: "assistant", content: [] },
      toolResults: [],
    };
    const result = mapEventToProtocol(sessionId, piEvent);
    expect(result.event.eventType).toBe("turn_end");
  });

  it("should map a session_compact event", () => {
    const piEvent = {
      type: "session_compact",
      compactionEntry: { summary: "compacted" },
      fromExtension: false,
    };
    const result = mapEventToProtocol(sessionId, piEvent);
    expect(result.event.eventType).toBe("session_compact");
  });

  it("should handle unknown event types gracefully", () => {
    const piEvent = { type: "some_future_event", data: 123 };
    const result = mapEventToProtocol(sessionId, piEvent);
    expect(result.event.eventType).toBe("some_future_event");
    expect(result.event.data).toEqual(piEvent);
  });

  it("should map an entry_persisted event (per fix-per-message-fork)", () => {
    const piEvent = {
      type: "entry_persisted",
      entryId: "abc-123",
      nonce: "n-7",
    };
    const result = mapEventToProtocol(sessionId, piEvent);
    expect(result.type).toBe("event_forward");
    expect(result.sessionId).toBe(sessionId);
    expect(result.event.eventType).toBe("entry_persisted");
    expect(result.event.data).toMatchObject({
      type: "entry_persisted",
      entryId: "abc-123",
      nonce: "n-7",
    });
  });

  it("should map a message_end event with nonce (per fix-per-message-fork)", () => {
    const piEvent = {
      type: "message_end",
      message: { role: "assistant", content: "hi", id: "asst-9" },
      entryId: "asst-9",
      nonce: "n-7",
    };
    const result = mapEventToProtocol(sessionId, piEvent);
    expect(result.event.eventType).toBe("message_end");
    expect((result.event.data as any).nonce).toBe("n-7");
    expect((result.event.data as any).entryId).toBe("asst-9");
  });

  it("should strip non-serializable fields", () => {
    const piEvent = {
      type: "test_event",
      signal: new AbortController().signal, // not serializable
      text: "hello",
    };
    const result = mapEventToProtocol(sessionId, piEvent);
    // The signal should be stripped during serialization
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("signal");
    expect(JSON.parse(serialized).event.data.text).toBe("hello");
  });
});

/**
 * `redactCompactionEntry` — the bridge's `session_compact` forwarding policy
 * (applied at the bridge's session_compact handling site, NOT inside the
 * generic `mapEventToProtocol`; design D7).
 *
 * See change: filter-system-role-message-forwarding (D6/D7, E7–E9, X1, X3).
 */
describe("redactCompactionEntry", () => {
  const sessionId = "test-session-1";

  it("E7: strips compactionEntry and leaks neither marker", () => {
    const piEvent: Record<string, unknown> = {
      type: "session_compact",
      reason: "threshold",
      compactionEntry: {
        systemMessage: { sections: { persona: "SYSPROMPT-MARKER" } },
        summary: `${"s".repeat(64 * 1024)}SUMMARY-MARKER`,
      },
    };
    const result = mapEventToProtocol(sessionId, redactCompactionEntry(piEvent));

    expect("compactionEntry" in (result.event.data as Record<string, unknown>)).toBe(false);
    const wire = JSON.stringify(result);
    expect(wire).not.toContain("SYSPROMPT-MARKER");
    expect(wire).not.toContain("SUMMARY-MARKER");
  });

  it("E8: every consumer-visible field survives redaction", () => {
    const piEvent: Record<string, unknown> = {
      type: "session_compact",
      reason: "threshold",
      willRetry: false,
      fromExtension: false,
      compactionEntry: { summary: "gone" },
    };
    const result = mapEventToProtocol(sessionId, redactCompactionEntry(piEvent));
    const data = result.event.data as Record<string, unknown>;

    expect(result.event.eventType).toBe("session_compact");
    expect(data.reason).toBe("threshold");
    expect(data.willRetry).toBe(false);
    expect(data.fromExtension).toBe(false);
  });

  it("E9: an absent compactionEntry is not fabricated", () => {
    const piEvent: Record<string, unknown> = { type: "session_compact", reason: "manual" };
    const redacted = redactCompactionEntry(piEvent);

    expect(redacted).toEqual({ type: "session_compact", reason: "manual" });
    expect("compactionEntry" in redacted).toBe(false);
  });

  it("X1: pi's event object is untouched and the forwarded payload is a distinct object", () => {
    const original: Record<string, unknown> = {
      type: "session_compact",
      compactionEntry: { systemMessage: { sections: {} }, summary: "kept" },
    };
    const redacted = redactCompactionEntry(original);

    expect(redacted).not.toBe(original);
    expect("compactionEntry" in original).toBe(true);
    expect((original.compactionEntry as Record<string, unknown>).summary).toBe("kept");
  });

  it("X3: a malformed compactionEntry (null / string) is dropped without throwing", () => {
    for (const compactionEntry of [null, "not-an-object"]) {
      const piEvent: Record<string, unknown> = { type: "session_compact", compactionEntry };
      let redacted: Record<string, unknown> | undefined;
      expect(() => {
        redacted = redactCompactionEntry(piEvent);
      }).not.toThrow();
      expect("compactionEntry" in (redacted as Record<string, unknown>)).toBe(false);
    }
  });
});

/**
 * pi 0.87+ `agent_before_settle` carries a `context` preview with full message
 * arrays. It is forwarded (no status effect) but without that preview, and the
 * shared event object is never mutated.
 * See change: update-pi-core-1-0-adopt-apis (test-plan #E12).
 */
describe("redactBeforeSettleContext", () => {
  it("drops `context` from a copy and keeps every other field", () => {
    const event = {
      type: "agent_before_settle",
      entries: [],
      continue: false,
      outcome: "completed",
      context: { contextMessages: [{ role: "user" }], llmMessages: [] },
    };
    const forwarded = redactBeforeSettleContext(event);
    expect(forwarded).toEqual({ type: "agent_before_settle", continue: false, outcome: "completed" });
    expect(event.context).toBeDefined();
  });

  // See change: bound-bridge-event-payloads (test-plan #E5).
  it("drops `context` and `entries` drafts, keeps continue/outcome (E5)", () => {
    const event = {
      type: "agent_before_settle",
      context: { contextMessages: [{ role: "user" }] },
      entries: [1],
      continue: true,
      outcome: "completed",
    };
    const forwarded = redactBeforeSettleContext(event);
    expect(forwarded).toEqual({ type: "agent_before_settle", continue: true, outcome: "completed" });
    expect(event.entries).toEqual([1]);
  });
});

/**
 * Boundary-payload redaction for turn_end / session_before_compact /
 * session_before_tree. See change: bound-bridge-event-payloads.
 */
describe("boundary-payload redaction (bound-bridge-event-payloads)", () => {
  const turnEnd = () => ({
    type: "turn_end",
    turnIndex: 3,
    message: { role: "assistant", content: [{ type: "text", text: "hi" }] },
    messageEntryId: "m1",
    toolResultEntryIds: ["t1", "t2"],
    continue: false,
    outcome: "completed",
    context: { contextEntries: [{ id: "e" }], contextMessages: [{ role: "user" }], llmMessages: [{ role: "user" }] },
    entries: [{ type: "custom" }],
    toolResults: [{ role: "toolResult" }, { role: "toolResult" }],
  });

  it("turn_end is forwarded without its boundary payload (E1)", () => {
    const input = turnEnd();
    const out = redactTurnEndBoundary(input);
    expect(out).not.toHaveProperty("context");
    expect(out).not.toHaveProperty("entries");
    expect(out).not.toHaveProperty("toolResults");
    const { context: _c, entries: _e, toolResults: _t, ...rest } = input;
    expect(out).toEqual(rest);
  });

  it("redaction never mutates pi's event (E2)", () => {
    const input = turnEnd();
    redactTurnEndBoundary(input);
    expect(input.context).toBeDefined();
    expect(input.entries).toHaveLength(1);
    expect(input.toolResults).toHaveLength(2);
  });

  it("session_before_compact is forwarded without branch arrays (E3)", () => {
    const input = {
      type: "session_before_compact",
      branchEntries: [1, 2, 3],
      preparation: { messagesToSummarize: [1, 2], turnPrefixMessages: [1], firstKeptEntryId: "e9", tokensBefore: 1000 },
      reason: "threshold",
      willRetry: false,
      customInstructions: "x",
    };
    const out = redactSessionBeforeCompact(input) as any;
    expect(out).not.toHaveProperty("branchEntries");
    expect(out.preparation).not.toHaveProperty("messagesToSummarize");
    expect(out.preparation).not.toHaveProperty("turnPrefixMessages");
    expect(out.reason).toBe("threshold");
    expect(out.willRetry).toBe(false);
    expect(out.customInstructions).toBe("x");
    expect(out.preparation.firstKeptEntryId).toBe("e9");
    expect(out.preparation.tokensBefore).toBe(1000);
    expect(input.preparation.messagesToSummarize).toHaveLength(2);
    expect(input.preparation.turnPrefixMessages).toHaveLength(1);
    expect(input.branchEntries).toHaveLength(3);
  });

  it("session_before_tree is forwarded without entries to summarize (E4)", () => {
    const input = {
      type: "session_before_tree",
      preparation: { entriesToSummarize: [1, 2], targetId: "t", oldLeafId: "o", userWantsSummary: true },
    };
    const out = redactSessionBeforeTree(input) as any;
    expect(out.preparation).not.toHaveProperty("entriesToSummarize");
    expect(out.preparation).toEqual({ targetId: "t", oldLeafId: "o", userWantsSummary: true });
    expect(input.preparation.entriesToSummarize).toHaveLength(2);
  });
});

// See change: render-nested-tool-calls — test-plan E21.
describe("mapEventToProtocol — nested tool calls (E21)", () => {
  it("carries parentToolCallId on a nested tool_execution_start", () => {
    const result = mapEventToProtocol("s1", {
      type: "tool_execution_start",
      toolCallId: "call_1/1",
      toolName: "bash",
      args: { command: "ls" },
      parentToolCallId: "call_1",
    });
    expect(result.type).toBe("event_forward");
    expect(result.event.data.parentToolCallId).toBe("call_1");
    expect(result.event.data.toolCallId).toBe("call_1/1");
  });
});

/**
 * pi 1.1.0 adds `aborted` to `agent_settled`. The bridge forwards it unchanged;
 * the dashboard does not consume it (test-plan #E18).
 * See change: update-pi-core-1-1-adopt-apis.
 */
describe("mapEventToProtocol — agent_settled.aborted (E18)", () => {
  it("forwards aborted:true unchanged", () => {
    const out = mapEventToProtocol("s1", { type: "agent_settled", aborted: true });
    expect(out.event.eventType).toBe("agent_settled");
    expect(out.event.data).toEqual({ type: "agent_settled", aborted: true });
  });
});

/**
 * Real forwarder subscription lists + fake pi. Control events are never
 * `event_forward`ed; `model_select` keeps its thinkingLevel enrichment.
 * test-plan #E41 #E41b. See change: add-context-breakdown-view.
 */
function makeForwarderRig() {
  const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  const sent: any[] = [];
  const pi = {
    on: vi.fn((type: string, h: (event: unknown, ctx: unknown) => unknown) => { handlers.set(type, h); }),
    getThinkingLevel: () => "high",
  };
  const inst = createInstance(pi as never, 1, { generation: 1, isAgentStreaming: false } as never, {
    sessionId: "s1",
    sessionReady: true,
    safe: (fn: unknown) => fn,
    coalescer: { flush: () => {}, messageStart: () => {} },
    polling: {},
    connection: { send: (m: unknown) => sent.push(m) },
    setRegisteredTimeout: vi.fn(),
    sendModelUpdateIfChanged: vi.fn(),
  } as never);
  registerEnrichedForwarders(inst);
  registerPassThroughForwarders(inst);
  const fire = async (type: string, event: Record<string, unknown> = {}) => {
    await handlers.get(type)?.({ type, ...event }, {});
  };
  return { sent, fire, handlers };
}

describe("control events are not forwarded (#E41)", () => {
  it("context_with_system, session_start, session_shutdown, cache_warming_decision → 0 event_forward", async () => {
    const { sent, fire, handlers } = makeForwarderRig();
    const control = ["context_with_system", "session_start", "session_shutdown", "cache_warming_decision"];
    for (const t of control) await fire(t, { messages: [] });
    expect(control.some((t) => handlers.has(t))).toBe(false);
    expect(sent.filter((m) => m.type === "event_forward" && control.includes(m.event?.eventType))).toHaveLength(0);
  });
});

describe("model_select enrichment preserved (#E41b)", () => {
  it("exactly one event_forward carrying thinkingLevel", async () => {
    const { sent, fire } = makeForwarderRig();
    await fire("model_select", { model: { provider: "p", id: "m" } });
    const fwd = sent.filter((m) => m.type === "event_forward" && m.event.eventType === "model_select");
    expect(fwd).toHaveLength(1);
    expect(fwd[0].event.data.thinkingLevel).toBe("high");
  });
});
