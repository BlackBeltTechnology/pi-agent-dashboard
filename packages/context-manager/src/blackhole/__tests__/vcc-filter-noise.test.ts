// Forked from pi-blackhole v0.5.20 tests/vcc-filter-noise.test.ts (MIT, © 2026 k0valik).
// @ts-nocheck -- ported upstream test; pi 1.8 / vitest 4 typings are stricter than upstream's pinned pi 1.6.1 (see FORK.md "Test port")
import { describe, expect, it } from "vitest";
import { filterNoise } from "../core/filter-noise.js";
import type { NormalizedBlock } from "../types.js";

describe("filterNoise", () => {
  it("removes noise tool calls and results", () => {
    const blocks: NormalizedBlock[] = [
      { kind: "tool_call", name: "TodoWrite", args: {} },
      { kind: "tool_result", name: "TodoWrite", text: "ok" },
      { kind: "tool_call", name: "Read", args: { path: "x.ts" } },
    ];
    const result = filterNoise(blocks);
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      kind: "tool_call",
      name: "Read",
      args: { path: "x.ts" },
    });
  });

  it("removes user blocks that are pure XML wrappers", () => {
    const blocks: NormalizedBlock[] = [
      { kind: "user", text: "<system-reminder>some noise</system-reminder>" },
      { kind: "user", text: "Fix the bug" },
    ];
    const result = filterNoise(blocks);
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({ kind: "user", text: "Fix the bug" });
  });

  it("cleans XML wrappers from user text but keeps real content", () => {
    const blocks: NormalizedBlock[] = [
      {
        kind: "user",
        text: "<system-reminder>noise</system-reminder>\nFix the login",
      },
    ];
    const result = filterNoise(blocks);
    expect(result).toHaveLength(1);
    expect((result[0] as any).text).toBe("Fix the login");
  });

  it("removes known noise strings", () => {
    const blocks: NormalizedBlock[] = [
      { kind: "user", text: "Continue from where you left off." },
      { kind: "user", text: "real task" },
    ];
    const result = filterNoise(blocks);
    expect(result).toHaveLength(1);
    expect((result[0] as any).text).toBe("real task");
  });

  it("preserves non-noise tool calls", () => {
    const blocks: NormalizedBlock[] = [
      { kind: "tool_call", name: "Edit", args: { path: "a.ts" } },
      { kind: "tool_result", name: "Edit", text: "ok" },
    ];
    expect(filterNoise(blocks)).toHaveLength(2);
  });
});
