import { describe, expect, it } from "vitest";
import pkg from "../../../package.json";
import { flowAgentsSummary, flowWriteSummary } from "../toolSummaries.js";

describe("flows tool summaries / claim presentation", () => {
  it("keep the bare tool name so collapsed rows are unchanged", () => {
    expect(flowWriteSummary({ name: "x" })).toBe("flow_write");
    expect(flowAgentsSummary()).toBe("flow_agents");
  });
  it("the manifest's flow_write / flow_agents claims name a summary and an icon", () => {
    const claims = (pkg as { "pi-dashboard-plugin": { claims: Array<Record<string, unknown>> } })["pi-dashboard-plugin"].claims;
    for (const [tool, fn] of [["flow_write", "flowWriteSummary"], ["flow_agents", "flowAgentsSummary"]]) {
      const c = claims.find((x) => x.slot === "tool-renderer" && x.toolName === tool);
      expect(c).toMatchObject({ summary: fn });
      expect(String(c?.icon).length).toBeGreaterThan(20);
    }
  });
});
