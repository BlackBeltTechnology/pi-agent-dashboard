/**
 * Provider-override routes carry an `operate` tier and are accounted for in the MCP
 * manifest (denylisted like `/api/providers/:name`). test-plan #E30.
 * See change: add-provider-advanced-settings (task 2.25).
 */
import { hasRouteTier, routeTier } from "@blackbelt-technology/pi-dashboard-shared/route-tiers.js";
import { describe, expect, it } from "vitest";

describe("provider-override route tiers", () => {
  it("GET and PUT /api/provider-overrides/:provider are operate tier (manifest accounting: mcp-server-plugin manifest-invariants + mcp-manifest-completeness)", () => {
    for (const method of ["GET", "PUT"]) {
      expect(hasRouteTier(method, "/api/provider-overrides/:provider")).toBe(true);
      expect(routeTier(method, "/api/provider-overrides/:provider")).toBe("operate");
    }
  });
});
