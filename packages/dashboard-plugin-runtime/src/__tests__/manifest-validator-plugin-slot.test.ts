/**
 * Manifest claims on plugin-scoped slots (`plugin:<owner>:<slot>`) validate;
 * the removed host-owned `automation-action-editor` id and malformed scoped ids do not.
 * See change: decouple-automation-plugin-core-hooks.
 */
import { describe, expect, it } from "vitest";
import { ManifestValidationError, validateManifest } from "../manifest-validator.js";

const claim = (slot: string) => ({ id: "flows", displayName: "F", claims: [{ slot, component: "C", config: { actionId: "flows.run" } }] });

describe("manifest validator — plugin-scoped slot claims", () => {
  it("accepts a claim on plugin:<owner>:<slot> and keeps config", () => {
    const m = validateManifest(claim("plugin:automation:action-editor"));
    expect(m.claims[0]).toMatchObject({ slot: "plugin:automation:action-editor", component: "C", config: { actionId: "flows.run" } });
  });

  it.each(["automation-action-editor", "plugin:automation", "plugin:Automation:x", "plugin:a:b:c"])("rejects slot %s", (slot) => {
    expect(() => validateManifest(claim(slot))).toThrow(ManifestValidationError);
  });
});
