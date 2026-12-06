import { describe, expect, it } from "vitest";
import pkg from "../../../package.json";
import { agentControlSummary } from "../agentControlSummary.js";

// Moved from packages/client/src/lib/__tests__/tool-summary.test.ts (test-plan E5).
// See changes: add-agent-control-renderer, externalize-flows-and-subagents (D2).
describe("agentControlSummary (E5)", () => {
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
    expect(agentControlSummary(args)).toBe(expected);
  });
  it("tolerates malformed args", () => {
    expect(agentControlSummary({ action: "wait", ids: 7, until: {} })).toBe("Wait every live child · until any");
    expect(agentControlSummary({ action: "reply", replies: "x" })).toBe("Reply");
  });
  it("the manifest's AgentControl claim names the summary and the robot icon", () => {
    const claims = (pkg as { "pi-dashboard-plugin": { claims: Array<Record<string, unknown>> } })["pi-dashboard-plugin"].claims;
    const agent = claims.find((c) => c.slot === "tool-renderer" && c.toolName === "Agent");
    const control = claims.find((c) => c.slot === "tool-renderer" && c.toolName === "AgentControl");
    expect(control).toMatchObject({ summary: "agentControlSummary" });
    expect(control?.icon).toBe(agent?.icon);
  });
});
