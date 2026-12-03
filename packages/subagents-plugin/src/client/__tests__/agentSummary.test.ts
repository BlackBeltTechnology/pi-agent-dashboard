import { describe, expect, it } from "vitest";
import pkg from "../../../package.json";
import { agentSummary } from "../agentSummary.js";

describe("agentSummary / Agent claim presentation", () => {
  it("renders `<type>: <description>`", () => {
    expect(agentSummary({ subagent_type: "Explore", description: "Fix auth bug" })).toBe("Explore: Fix auth bug");
  });
  it("tolerates partial args", () => {
    expect(agentSummary(undefined)).toBe("Agent: ");
  });
  it("the manifest's Agent claim names the summary, a robot icon and the agent category", () => {
    const claim = (pkg as { "pi-dashboard-plugin": { claims: Array<Record<string, unknown>> } })["pi-dashboard-plugin"].claims.find(
      (c) => c.slot === "tool-renderer" && c.toolName === "Agent",
    );
    expect(claim).toMatchObject({ summary: "agentSummary", displayCategory: "agent" });
    expect(String(claim?.icon).length).toBeGreaterThan(20);
  });
});
