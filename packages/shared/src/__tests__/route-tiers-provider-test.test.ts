/**
 * The completion-test routes are listed in the route-tier table as `operate`
 * (they spend provider quota with the server's credentials; test-plan #E25).
 * Harness glue follows `route-tiers-plugin.test.ts`.
 *
 * See change: add-provider-completion-test (D9).
 */
import { describe, expect, it } from "vitest";
import { hasRouteTier, ROUTE_TIERS, routeTier } from "../route-tiers.js";

describe("provider completion-test routes", () => {
  it("E25: POST /api/provider-auth/test and GET /api/provider-auth/test-models are listed as operate", () => {
    for (const [method, path] of [
      ["POST", "/api/provider-auth/test"],
      ["GET", "/api/provider-auth/test-models"],
    ] as const) {
      expect(ROUTE_TIERS.filter((r) => r.method === method && r.path === path)).toEqual([{ method, path, tier: "operate" }]);
      expect(hasRouteTier(method, path)).toBe(true);
      expect(routeTier(method, path)).toBe("operate");
    }
  });
});
