/**
 * @structural-pin tool-summary.ts must import no plugin or plugin runtime so the collapsed Agent summaries work with the plugin absent; import specifiers are only observable in the source text
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { mdiFileDocumentOutline, mdiMagnify, mdiRobotOutline, mdiWrenchOutline } from "@mdi/js";
import { describe, expect, it } from "vitest";
import { getSummary, getToolIcon } from "../chat/tool-summary.js";

describe("getSummary", () => {
  it("renders a known tool summary", () => {
    expect(getSummary("read", { path: "/a" })).toBe("Read /a");
    expect(getSummary("grep", { pattern: "foo" })).toBe("Grep foo");
  });
  it("falls back to the tool name for an unknown kind", () => {
    expect(getSummary("mystery_tool")).toBe("mystery_tool");
  });
});

describe("getToolIcon", () => {
  it("maps known kinds to their mdi path", () => {
    expect(getToolIcon("grep")).toBe(mdiMagnify);
    expect(getToolIcon("read")).toBe(mdiFileDocumentOutline);
  });
  it("falls back to a generic wrench for unknown kinds", () => {
    expect(getToolIcon("mystery_tool")).toBe(mdiWrenchOutline);
    expect(getToolIcon("")).toBe(mdiWrenchOutline);
  });
});

// Agent-related tools keep their collapsed summary + icon in core, as tool-name
// data that needs no plugin (test-plan #E37; spec agent-tool-rendering).
describe("Agent tool summary stays in core (E37)", () => {
  it("Agent has a descriptive summary", () => {
    expect(getSummary("Agent", { subagent_type: "Explore", description: "Fix auth bug" })).toBe("Explore: Fix auth bug");
  });

  it("Agent has the robot icon", () => {
    expect(getToolIcon("Agent")).toBe(mdiRobotOutline);
  });

  it("tool-summary.ts imports no plugin and no plugin runtime (works with the plugin absent)", () => {
    const src = readFileSync(resolve(__dirname, "../chat/tool-summary.ts"), "utf8");
    const specifiers = [...src.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]);
    expect(specifiers.filter((spec) => /plugin/i.test(spec))).toEqual([]);
  });
});

// See change: add-agent-control-renderer (test-plan E5).
describe("AgentControl summary and icon (E5)", () => {
  const rows: Array<[Record<string, unknown>, string]> = [
    [{ action: "wait", ids: ["bg-12f7db"], until: "all" }, "Wait bg-12f7db · until all"],
    [{ action: "wait" }, "Wait every live child · until any"],
    [{ action: "cancel", ids: "all" }, "Cancel all"],
    [{ action: "reply", replies: [{}, {}] }, "Reply 2 replies"],
    [{ action: "list" }, "List"],
    [{ action: "steer", id: "bg-1", mode: "followUp" }, "Steer bg-1 · follow-up"],
    [{ action: "steer", id: "bg-1", mode: "steer" }, "Steer bg-1 · steer now"],
    [{ action: "messages", id: "bg-1" }, "Messages bg-1"],
    [{ action: "frobnicate" }, "frobnicate"],
    [{}, "AgentControl"],
  ];
  it.each(rows)("%j → %s", (args, expected) => {
    expect(getSummary("AgentControl", args)).toBe(expected);
  });
  it("tolerates malformed args", () => {
    expect(getSummary("AgentControl", { action: "wait", ids: 7, until: {} })).toBe("Wait every live child · until any");
    expect(getSummary("AgentControl", { action: "reply", replies: "x" })).toBe("Reply");
  });
  it("uses the robot icon", () => {
    expect(getToolIcon("AgentControl")).toBe(mdiRobotOutline);
  });
});
