/**
 * Drill-down adapter: session events and subagent state → `MinimalChatView` entries.
 * See change: agent-teams-docked-panel (task 7.1).
 */
import { describe, expect, it } from "vitest";
import { chatStatusOf, entriesFromEvents, historyFromSubagent } from "../member-history.js";
import { MEMBER_STATUS } from "../status-map.js";

const end = (message: unknown) => ({ eventType: "message_end", data: { message } as Record<string, unknown> });

describe("entriesFromEvents", () => {
  it("keeps the order of prompts, thinking, text and tool calls, and joins a tool's result to its call", () => {
    expect(
      entriesFromEvents([
        end({ role: "custom", customType: "agent-teams-mail", display: true, content: "do it\nnow" }),
        end({ role: "assistant", content: [{ type: "thinking", thinking: "hmm" }, { type: "text", text: "On it" }, { type: "toolCall", id: "t1", name: "read" }] }),
        { eventType: "tool_execution_start", data: { toolCallId: "t1", toolName: "read", args: { path: "a" } } },
        { eventType: "tool_execution_end", data: { toolCallId: "t1", result: { content: [{ type: "text", text: "file" }] } } },
        end({ role: "assistant", content: "Done" }),
      ]),
    ).toEqual([
      { kind: "text", text: "> do it\n> now" },
      { kind: "thinking", text: "hmm" },
      { kind: "text", text: "On it" },
      { kind: "tool", toolName: "read", input: { path: "a" }, output: "file", isError: false },
      { kind: "text", text: "Done" },
    ]);
  });

  it("shows a failed call and a provider error", () => {
    const out = entriesFromEvents([
      { eventType: "tool_execution_start", data: { toolCallId: "t", toolName: "bash" } },
      { eventType: "tool_execution_end", data: { toolCallId: "t", result: "boom", isError: true } },
      end({ role: "assistant", content: [], stopReason: "error", errorMessage: "overloaded" }),
    ]);
    expect(out).toEqual([{ kind: "tool", toolName: "bash", input: undefined, output: "boom", isError: true }, { kind: "error", text: "overloaded" }]);
  });

  it("skips context-only messages, nested calls, tool-result messages and malformed events without throwing", () => {
    expect(
      entriesFromEvents([
        end({ role: "custom", display: false, content: "hidden" }),
        end({ role: "toolResult", content: [{ type: "text", text: "dup" }] }),
        end(null),
        end({ role: "assistant", content: [null, 3, { type: "text" }] }),
        { eventType: "message_end" },
        { eventType: "tool_execution_start", data: { toolCallId: "p/1", parentToolCallId: "p", toolName: "read" } },
        { eventType: "tool_execution_end", data: { toolCallId: "never-started" } },
      ]),
    ).toEqual([]);
  });
});

describe("malformed ids and numbers", () => {
  it("a result without a call id never lands on another call", () => {
    const out = entriesFromEvents([
      { eventType: "tool_execution_start", data: { toolName: "read" } },
      { eventType: "tool_execution_end", data: { result: "stray" } },
    ]);
    expect(out).toEqual([{ kind: "tool", toolName: "read", input: undefined }]);
  });
  it("drops a non-finite duration", () => {
    expect(historyFromSubagent(new Map([["c1", { durationMs: Number.NaN }]]), "c1")?.meta).toEqual({});
  });
});

describe("historyFromSubagent", () => {
  it("maps entries, metadata and the closing summary", () => {
    const state = new Map([["c1", { entries: [{ kind: "tool", toolName: "read", input: 1, output: 2 }, { kind: "retry", text: "again" }, { kind: "weird" }, null], modelName: "m", tokens: { input: 5, output: 2, total: 7 }, durationMs: 9, result: "ok" }]]);
    expect(historyFromSubagent(state, "c1")).toEqual({
      entries: [{ kind: "tool", toolName: "read", input: 1, output: 2, isError: false }, { kind: "error", text: "again" }],
      meta: { modelName: "m", tokens: { input: 5, output: 2 }, durationMs: 9 },
      summary: "ok",
    });
  });

  it("nothing recorded, or no subagents plugin → undefined", () => {
    for (const state of [undefined, new Map(), {}, null]) expect(historyFromSubagent(state, "c1")).toBeUndefined();
  });
});

describe("chatStatusOf", () => {
  it("maps every member status, and an unknown one to pending", () => {
    for (const s of Object.keys(MEMBER_STATUS)) expect(chatStatusOf(s), s).toBeTruthy();
    expect(chatStatusOf("busy")).toBe("running");
    expect(chatStatusOf("failed")).toBe("error");
    expect(chatStatusOf("toString")).toBe("pending");
  });
});
