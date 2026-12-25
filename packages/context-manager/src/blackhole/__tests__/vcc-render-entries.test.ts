// Forked from pi-blackhole v0.6.0 tests/vcc-render-entries.test.ts (MIT, © 2026 k0valik).
// @ts-nocheck -- ported upstream test; pi 1.8 / vitest 4 typings are stricter than upstream's pinned pi 1.6.1 (see FORK.md "Test port")
import { describe, expect, it } from "vitest";
import { renderMessage } from "../core/render-entries.js";
import { assistantText, assistantWithToolCall, toolResult, userMsg } from "./vcc-fixtures.js";

describe("renderMessage", () => {
  it("renders user message", () => {
    const r = renderMessage(userMsg("hello"), 0);
    expect(r).toEqual({ index: 0, role: "user", summary: "hello" });
  });

  it("renders assistant text", () => {
    const r = renderMessage(assistantText("done"), 1);
    expect(r.role).toBe("assistant");
    expect(r.summary).toBe("done");
  });

  it("renders tool result", () => {
    const r = renderMessage(toolResult("Read", "file contents"), 2);
    expect(r.role).toBe("tool_result");
    expect(r.summary).toContain("[Read]");
  });

  it("renders tool call arguments with values", () => {
    const r = renderMessage(assistantWithToolCall("Read", { path: "a.ts" }), 2);
    expect(r.summary).toContain("Read(path=a.ts)");
  });

  it("renders tool results without error prefix", () => {
    const r = renderMessage(toolResult("bash", "not found"), 3);
    expect(r.summary).toBe("[bash] not found");
  });

  it("truncates long user text", () => {
    const long = "x".repeat(500);
    const r = renderMessage(userMsg(long), 0);
    expect(r.summary.length).toBeLessThanOrEqual(300);
  });

  it("renders bashExecution message", () => {
    const msg = {
      role: "bashExecution",
      command: "ls -la",
      output: "total 0\n",
    } as any;
    const r = renderMessage(msg, 5);
    expect(r.role).toBe("bash");
    expect(r.summary).toContain("$ ls -la");
    expect(r.summary).toContain("total 0");
  });

  it("renders bashExecution with missing output", () => {
    const msg = { role: "bashExecution", command: "exit 1" } as any;
    const r = renderMessage(msg, 6);
    expect(r.role).toBe("bash");
    expect(r.summary).toContain("$ exit 1");
  });

  it("handles message with undefined content", () => {
    const msg = { role: "assistant", content: undefined } as any;
    const r = renderMessage(msg, 3);
    expect(r.role).toBe("assistant");
    expect(r.summary).toBe("");
  });

  it("renders non-redacted thinking in recall entry output", () => {
    const msg = {
      role: "assistant",
      content: [{ type: "thinking", thinking: "hidden reasoning needle" }],
    } as any;
    const r = renderMessage(msg, 4, "m4", true);
    expect(r.summary).toContain("hidden reasoning needle");
  });

  it("excludes redacted thinking from recall entry output", () => {
    const msg = {
      role: "assistant",
      content: [{ type: "thinking", thinking: "secret thought", redacted: true }],
    } as any;
    const r = renderMessage(msg, 5, "m5", true);
    expect(r.summary).toBe("");
  });
});
