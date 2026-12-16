/**
 * Manifest `consumesServicePrefix` validation: a dotted service namespace ending
 * in "." whose providers widen the declaring plugin's emit allowlist.
 * See change: decouple-automation-plugin-core-hooks.
 */
import { describe, expect, it } from "vitest";
import { ManifestValidationError, validateManifest } from "../manifest-validator.js";

const base = { id: "x", displayName: "X", claims: [] };

describe("manifest validator — consumesServicePrefix", () => {
  it("is absent by default", () => {
    expect(validateManifest(base).consumesServicePrefix).toBeUndefined();
  });

  it.each(["automation.action.", "a.", "my-plugin.svc_x.provider."])("accepts %s verbatim", (p) => {
    expect(validateManifest({ ...base, consumesServicePrefix: p }).consumesServicePrefix).toBe(p);
  });

  it.each([
    ["no trailing dot", "automation.action"],
    ["empty", ""],
    ["bare dot", "."],
    ["double dot", "a..b."],
    ["whitespace", "a b."],
    ["number", 1],
    ["null", null],
    ["too long", `${"a".repeat(130)}.`],
  ])("rejects %s", (_n, v) => {
    expect(() => validateManifest({ ...base, consumesServicePrefix: v })).toThrow(ManifestValidationError);
  });
});
