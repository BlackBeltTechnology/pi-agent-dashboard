/**
 * `applyRolePreset` payload schema, now owned by the roles plugin handler
 * (moved from core `packages/shared/src/__tests__/home-bridge.test.ts` when P7
 * deleted core's `parseApplyRolePreset`). See change: extract-roles-from-core (7.3).
 */
import { describe, expect, it } from "vitest";
import { applyRolePresetHandler } from "../home-verb.js";

describe("applyRolePreset handler validation", () => {
  it("is first-party only", () => {
    expect(applyRolePresetHandler.tiers).toEqual(["first-party"]);
  });

  it("rejects bad payload schemas", () => {
    for (const bad of [
      undefined,
      { roles: {} },
      { roles: { "bad name": "a/b" } },
      { roles: { coding: "no-slash" } },
      { roles: { coding: "a/b c" } },
      { roles: { coding: 7 } },
    ]) {
      expect(applyRolePresetHandler.validate(bad), JSON.stringify(bad)).toEqual({ ok: false, reason: "bad-schema" });
    }
  });

  it("accepts a role preset with levels", () => {
    const roles = { coding: "anthropic/claude-sonnet-4:high", fast: "openai/gpt-5-mini" };
    expect(applyRolePresetHandler.validate({ roles })).toEqual({ ok: true, value: roles });
  });
});
