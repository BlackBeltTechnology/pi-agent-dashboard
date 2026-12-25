// Forked from pi-blackhole v0.6.0 tests/recall-rerank.test.ts (MIT, © 2026 k0valik).
import type {
  AssistantMessage,
  Message,
  TextContent,
  ThinkingContent,
  ToolCall,
  ToolResultMessage,
  UserMessage,
} from "@earendil-works/pi-ai";
import { describe, expect, it } from "vitest";

import type { RenderedEntry } from "../core/render-entries.js";
import { searchEntries, searchEntriesDetailed } from "../core/search-entries.js";

const usage: AssistantMessage["usage"] = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

const rendered = (index: number, role: string, summary: string): RenderedEntry => ({
  index,
  id: `entry-${index}`,
  role,
  summary,
});

const userMessage = (text: string): UserMessage => ({
  role: "user",
  content: text,
  timestamp: 0,
});

const assistantMessage = (
  content: Array<TextContent | ThinkingContent | ToolCall>,
): AssistantMessage => ({
  role: "assistant",
  content,
  api: "anthropic-messages",
  provider: "anthropic",
  model: "test-model",
  usage,
  stopReason: "stop",
  timestamp: 0,
});

const toolResultMessage = (text: string): ToolResultMessage => ({
  role: "toolResult",
  toolCallId: "tool-1",
  toolName: "bash",
  content: [{ type: "text", text }],
  isError: false,
  timestamp: 0,
});

describe("recall search reranking", () => {
  it("indexes assistant thinking blocks", () => {
    const entries = [rendered(0, "assistant", "visible answer")];
    const messages: Message[] = [
      assistantMessage([{ type: "thinking", thinking: "hidden reasoning needle" }]),
    ];
    const result = searchEntries(entries, messages, "needle");
    expect(result).toHaveLength(1);
    expect(result[0].snippet).toContain("needle");
  });

  it("does not search assistant thinking in file mode", () => {
    const entries = [rendered(0, "assistant", "visible answer")];
    const messages: Message[] = [
      assistantMessage([{ type: "thinking", thinking: "hidden reasoning needle" }]),
    ];
    expect(searchEntries(entries, messages, "needle", undefined, "file")).toHaveLength(0);
  });

  it("ranks user > assistant text > thinking > tool result for equal block coverage", () => {
    const entries = [
      rendered(0, "tool_result", "tool"),
      rendered(1, "assistant", "thinking"),
      rendered(2, "assistant", "answer"),
      rendered(3, "user", "request"),
    ];
    const messages: Message[] = [
      toolResultMessage("needle output"),
      assistantMessage([{ type: "thinking", thinking: "needle thoughts" }]),
      assistantMessage([{ type: "text", text: "needle answer" }]),
      userMessage("needle request"),
    ];
    expect(searchEntries(entries, messages, "needle").map((hit) => hit.index)).toEqual([
      3, 2, 1, 0,
    ]);
  });

  it("ranks higher term coverage in one block above block kind priority", () => {
    const entries = [
      rendered(0, "user", "needle only"),
      rendered(1, "tool_result", "needle haystack"),
    ];
    const messages: Message[] = [
      userMessage("needle only"),
      toolResultMessage("needle haystack output"),
    ];
    expect(
      searchEntriesDetailed(entries, messages, "needle haystack", { relativeFloor: 0 }).hits.map(
        (hit) => hit.index,
      ),
    ).toEqual([1, 0]);
  });

  it("does not combine term coverage across separate blocks in one entry", () => {
    const entries = [rendered(0, "assistant", "alpha"), rendered(1, "user", "beta")];
    const messages: Message[] = [
      assistantMessage([
        { type: "text", text: "alpha" },
        {
          type: "toolCall",
          id: "tc-1",
          name: "custom_tool",
          arguments: { query: "beta" },
        },
      ]),
      userMessage("beta"),
    ];
    const hits = searchEntriesDetailed(entries, messages, "alpha beta", {
      relativeFloor: 0,
    }).hits;
    expect(hits.map((hit) => hit.index)).toEqual([1, 0]);
    expect(hits.find((hit) => hit.index === 0)?.matchCount).toBe(1);
  });

  it("does not count cross-block document matches as block coverage", () => {
    const entries = [rendered(0, "assistant", "alpha beta gamma delta")];
    const messages: Message[] = [
      assistantMessage([
        { type: "text", text: "alpha" },
        { type: "text", text: "beta" },
        { type: "text", text: "gamma" },
        { type: "text", text: "delta" },
      ]),
    ];
    const hits = searchEntriesDetailed(entries, messages, "alpha\\s+beta gamma\\s+delta", {
      relativeFloor: 0,
    }).hits;
    expect(hits).toHaveLength(1);
    expect(hits[0]?.matchCount).toBe(0);
    expect(hits[0]?.termCount).toBe(2);
  });

  it.each(["foo\\d foo\\D", "foo\\D foo\\d"])(
    "preserves case-sensitive regex escapes during deduplication: %s",
    (query) => {
      const entries = [rendered(0, "user", "foo1")];
      const messages: Message[] = [userMessage("foo1")];
      const result = searchEntriesDetailed(entries, messages, query, { relativeFloor: 0 });
      expect(result.hits).toHaveLength(1);
      expect(result.hits[0]?.index).toBe(0);
      expect(result.hits[0]?.matchCount).toBe(1);
      expect(result.hits[0]?.termCount).toBe(2);
    },
  );

  it("builds the snippet from the best matching block", () => {
    const entries = [rendered(0, "assistant", "answer")];
    const messages: Message[] = [
      assistantMessage([
        { type: "text", text: "alpha unrelated line" },
        { type: "thinking", thinking: "beta target reasoning" },
      ]),
    ];
    const result = searchEntries(entries, messages, "beta");
    expect(result).toHaveLength(1);
    expect(result[0].snippet).toContain("beta target reasoning");
    expect(result[0].snippet).not.toContain("alpha unrelated line");
  });
});
