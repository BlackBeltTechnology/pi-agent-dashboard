/**
 * Route tiers of the KB stale resolver routes (task 2.7).
 * See change: redesign-kb-folder-page-and-stale-resolver.
 */
import { describe, expect, it } from "vitest";
import { hasRouteTier, routeTier } from "../route-tiers.js";

describe("kb stale resolver route tiers", () => {
  it("GET /api/kb/stale-summary is observe (listed, not fail-closed)", () => {
    expect(hasRouteTier("GET", "/api/kb/stale-summary")).toBe(true);
    expect(routeTier("GET", "/api/kb/stale-summary")).toBe("observe");
  });

  it("POST /api/kb/resolve-stale is operate (listed)", () => {
    expect(hasRouteTier("POST", "/api/kb/resolve-stale")).toBe(true);
    expect(routeTier("POST", "/api/kb/resolve-stale")).toBe("operate");
  });
});
