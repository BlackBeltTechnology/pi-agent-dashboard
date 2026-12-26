/**
 * Route tiers of the SIM agent routes.
 * Folded from openspec/changes/redesign-sim-page-and-agent-checks/test-plan.md: #E24.
 */
import { describe, expect, it } from "vitest";
import { hasRouteTier, routeTier } from "../route-tiers.js";

describe("E24 SIM agent route tiers", () => {
  it.each(["/api/sim/agent", "/api/sim/agent/:job/ignore"])("POST %s is operate (listed, not fail-closed)", (path) => {
    expect(hasRouteTier("POST", path)).toBe(true);
    expect(routeTier("POST", path)).toBe("operate");
  });
});
