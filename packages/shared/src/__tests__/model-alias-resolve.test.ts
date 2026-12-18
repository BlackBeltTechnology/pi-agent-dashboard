/**
 * `resolveAliasRef`: direct refs pass through; alias refs expand through the
 * expander with the ref level beating the literal level; unresolved text is
 * reason > error > the generic no-provider error.
 * See change: extract-roles-from-core (D2).
 */
import { describe, expect, it } from "vitest";
import { type AliasExpansion, resolveAliasRef } from "../model-alias.js";

const map = (roles: Record<string, string>) => ({
  has: (ref: string) => ref.startsWith("@"),
  expand: (ref: string): AliasExpansion =>
    roles[ref.slice(1)] ? { literal: roles[ref.slice(1)] } : { error: `E ${ref}`, reason: `R ${ref}` },
});

describe("resolveAliasRef", () => {
  it("direct refs split a canonical level only", () => {
    expect(resolveAliasRef("a/b:high", undefined)).toEqual({ kind: "direct", model: "a/b", provider: "a", id: "b", level: "high" });
    expect(resolveAliasRef("or/v:free", undefined)).toEqual({ kind: "direct", model: "or/v:free", provider: "or", id: "v:free" });
  });
  it("invalid refs carry the parse reason and never expand", () => {
    let calls = 0;
    const r = resolveAliasRef("@bad name", { expand: () => (calls++, {}) });
    expect(r).toEqual({ kind: "direct", unresolved: 'invalid role ref "@bad name"' });
    expect(calls).toBe(0);
  });
  it("offers the BARE alias; ref level beats the literal level", () => {
    const seen: string[] = [];
    const ex = { expand: (ref: string) => (seen.push(ref), { literal: " a/x:low " }) };
    expect(resolveAliasRef("@fast:high", ex)).toEqual({ kind: "alias", alias: "fast", model: "a/x", provider: "a", id: "x", level: "high" });
    expect(resolveAliasRef("@fast", ex)).toMatchObject({ level: "low" });
    expect(seen).toEqual(["@fast", "@fast"]);
  });
  it("unresolved: reason, else error, else the generic no-provider text", () => {
    expect(resolveAliasRef("@x", map({}))).toEqual({ kind: "alias", alias: "x", unresolved: "R @x" });
    expect(resolveAliasRef("@x", { expand: () => ({ error: "only error" }) }).unresolved).toBe("only error");
    expect(resolveAliasRef("@x", undefined)).toEqual({ kind: "alias", alias: "x", unresolved: 'No alias provider answered "@x".', noProvider: true });
    expect(resolveAliasRef("@x", { has: () => false, expand: () => ({ error: 'No alias provider answered "@x".' }) }).noProvider).toBe(true);
  });
});
