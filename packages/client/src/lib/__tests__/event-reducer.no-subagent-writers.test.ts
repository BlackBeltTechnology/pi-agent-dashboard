/**
 * @structural-pin the plugin-core boundary: every subagent-state writer lives in the subagents plugin, so the
 * core reducer's source must hold no `subagents.set(` / `setSubagentState(` (spec `subagents-plugin-state`, E46).
 * Core copy of the guard that also sits in the plugin's moved `event-reducer.subagent-stream.test.ts`.
 * See change: externalize-flows-and-subagents (task 5.2).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("core reducer holds no subagent-state writer (E46)", () => {
  it("the core reducer source has no `subagents.set(` writer", () => {
    const src = readFileSync(path.resolve(import.meta.dirname, "../chat/event-reducer.ts"), "utf8");
    expect(src).not.toMatch(/subagents\.set\(/);
    expect(src).not.toMatch(/setSubagentState\(/);
  });
});
