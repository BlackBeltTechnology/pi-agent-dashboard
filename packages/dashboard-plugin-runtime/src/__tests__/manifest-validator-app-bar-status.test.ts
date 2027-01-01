/**
 * Manifest validation of `app-bar-status` claims (test-plan #E2).
 * See change: add-app-bar-status-slot.
 */
import { describe, expect, it } from "vitest";
import { ManifestValidationError, validateManifest } from "../manifest-validator.js";

const manifest = (claim: Record<string, unknown>) => ({
  id: "obs-studio",
  displayName: "OBS",
  priority: 100,
  claims: [{ slot: "app-bar-status", component: "ObsAppBarChip", ...claim }],
});

describe("app-bar-status claims", () => {
  it("accepts a claim with neither predicate nor shouldRender", () => {
    expect(validateManifest(manifest({})).claims[0].slot).toBe("app-bar-status");
  });

  it.each([["shouldRender"], ["predicate"]])("rejects a claim declaring %s, naming index, slot and field", (field) => {
    let err: unknown;
    try {
      validateManifest(manifest({ [field]: "isActive" }));
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ManifestValidationError);
    expect((err as Error).message).toContain("claims[0]");
    expect((err as Error).message).toContain("app-bar-status");
    expect((err as Error).message).toContain(field);
  });
});
