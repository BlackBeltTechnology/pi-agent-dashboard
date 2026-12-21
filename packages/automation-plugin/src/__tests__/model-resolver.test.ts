/**
 * Model resolution tests. See change: add-automation-plugin.
 */
import { describe, expect, it } from "vitest";
import { createMapServerAliasProvider } from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { resolveModel } from "../server/model-resolver.js";

/** `@` provider double over a fixed alias map (since P4 `@` refs expand through `model.aliases`). */
const mapAliases = (r: Record<string, string>) => createMapServerAliasProvider(() => r);
const roles = mapAliases({ fast: "anthropic/claude-haiku-4-5", deep: "openai/gpt-5" });

describe("resolveModel", () => {
  it("passes a bare provider/model id through unchanged", () => {
    const r = resolveModel("anthropic/claude-sonnet-4-5", { aliases: roles });
    expect(r).toEqual({ model: "anthropic/claude-sonnet-4-5" });
  });

  // A thinking suffix rides the ref; the resolver must not inspect or strip it
  // (no server-side change for add-default-thinking-level, design D8).
  it("passes a thinking-suffixed ref through unchanged", () => {
    const r = resolveModel("anthropic/claude-sonnet-4-5:high", { aliases: roles });
    expect(r).toEqual({ model: "anthropic/claude-sonnet-4-5:high" });
  });

  it("returns a role's suffixed ref verbatim", () => {
    const r = resolveModel("@fast", { aliases: mapAliases({ fast: "anthropic/claude-haiku-4-5:low" }) });
    expect(r.model).toBe("anthropic/claude-haiku-4-5:low");
    expect(r.error).toBeUndefined();
  });

  it("resolves an @role to its concrete model", () => {
    const r = resolveModel("@fast", { aliases: roles });
    expect(r.model).toBe("anthropic/claude-haiku-4-5");
    expect(r.error).toBeUndefined();
  });

  it("falls back to the default model + error when role is unresolved", () => {
    const r = resolveModel("@gone", { aliases: roles, defaultModel: "anthropic/claude-sonnet-4-5" });
    expect(r.model).toBe("anthropic/claude-sonnet-4-5");
    expect(r.error).toContain("@gone");
  });

  it("surfaces an error with empty model when no default configured", () => {
    const r = resolveModel("@gone", { aliases: roles });
    expect(r.model).toBe("");
    expect(r.error).toContain("no default model");
  });

  it("E23: role level suffix preserved", () => {
    const r = resolveModel("@fast", { aliases: mapAliases({ fast: "anthropic/claude-haiku-4-5:low" }) });
    expect(r.model).toBe("anthropic/claude-haiku-4-5:low");
  });

  it("ref level overrides the role's level (@fast:medium)", () => {
    const r = resolveModel("@fast:medium", { aliases: mapAliases({ fast: "anthropic/claude-haiku-4-5:low" }) });
    expect(r.model).toBe("anthropic/claude-haiku-4-5:medium");
  });

  it("E24: unresolved role → default model + error naming the role", () => {
    const r = resolveModel("@gone", { aliases: roles, defaultModel: "D/m" });
    expect(r).toMatchObject({ model: "D/m" });
    expect(r.error).toContain("@gone");
  });
});

// See change: extract-roles-from-core (test-plan #B9 automation half, task 4.12;
// grammar half: grammar-plugin `grammar-alias-seam.test.ts`).
describe("resolveModel without an alias provider (B9)", () => {
  it("falls back to the default model; the run error names the generic no-provider text", () => {
    const empty = { has: () => false, expand: (ref: string) => ({ error: `No alias provider answered "${ref}".` }) };
    for (const aliases of [undefined, empty]) {
      const r = resolveModel("@fast", { aliases, defaultModel: "a/d" });
      expect(r.model).toBe("a/d");
      expect(r.error).toContain('No alias provider answered "@fast".');
    }
  });
});
