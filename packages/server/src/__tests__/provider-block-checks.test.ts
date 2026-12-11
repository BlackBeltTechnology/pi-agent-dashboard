/**
 * Value classifier, mask / restore and pre-pi refusals (task 2.2 / 2.3), incl. the
 * `providers.` code prefix the `PATCH /api/providers/:name` block path uses.
 * See change: add-provider-advanced-settings.
 */
import { ENV_MASK_MARKER as M } from "@blackbelt-technology/pi-dashboard-shared/provider-overrides.js";
import { describe, expect, it } from "vitest";
import { checkRawBodySize, classifyValue, envNames, maskBlock, prepareBlock } from "../auth/provider-block-checks.js";

const never = () => false;
const prep = (incoming: unknown, stored?: Record<string, unknown>, prefix: "provider_overrides" | "providers" = "provider_overrides", sp = never) =>
  prepareBlock({ incoming, stored, prefix, isSelfPointing: sp });

// #E1 — variables a value references, by pi's rules (ported fixture table; pi's module is not importable).
// See change: package-provider-setup (D1).
describe("envNames (#E1)", () => {
  it.each([
    ["$A", ["A"]],
    ["${A}", ["A"]],
    ["x-$A-y", ["A"]],
    ["$A$B", ["A", "B"]],
    ["$$A", []],
    ["$!A", []],
    ["!cmd $A", []],
    ["plain", []],
    ["$", []],
    ["${}", []],
    ["$1A", []],
    ["$A-$A", ["A"]],
    // Prototype names are variables too (review: a plain-object env resolved them as set).
    ["$toString", ["toString"]],
    ["${constructor}", ["constructor"]],
  ])("#E1 envNames(%j) → %j", (value, names) => {
    expect(envNames(value)).toEqual(names);
  });
});

describe("classifyValue", () => {
  it.each([
    ["!op read x", "command"],
    ["$TEAM", "reference"],
    ["${TEAM}", "reference"],
    ["Bearer $TOKEN", "reference"],
    ["$$abc", "literal"],
    ["$!x", "literal"],
    ["abc123", "literal"],
    ["cost$", "literal"],
    ["", "literal"],
  ])("%s → %s", (v, c) => expect(classifyValue(v)).toBe(c));
});

describe("maskBlock", () => {
  it("masks literals at any depth and keeps references/commands as text", () => {
    const m = maskBlock({
      apiKey: "sk-1",
      baseUrl: "https://u:p@h/v1?key=k1&x=$X&e=",
      headers: { A: "a", B: "Bearer $T", C: "!cmd" },
      models: [{ id: "m1", headers: { H: "h" }, compat: { nested: { apiKey: "deep" } } }],
      modelOverrides: { m2: { headers: { O: "o" } } },
    });
    expect(m).toEqual({
      apiKey: M,
      baseUrl: `https://${M}@h/v1?key=${M}&x=${M}&e=`,
      headers: { A: M, B: "Bearer $T", C: "!cmd" },
      models: [{ id: "m1", headers: { H: M }, compat: { nested: { apiKey: M } } }],
      modelOverrides: { m2: { headers: { O: M } } },
    });
  });
  it("a masked block restores to the stored one", () => {
    const stored = { apiKey: "sk-1", baseUrl: "https://u:p@h/v1?key=k1", headers: { A: "a" }, models: [{ id: "m1", headers: { H: "h" } }] };
    const r = prep(maskBlock(stored), stored);
    expect(r).toEqual({ ok: true, block: stored });
  });
});

describe("prepareBlock refusals", () => {
  it("uses the caller's code prefix; RECURSIVE_PROXY is unprefixed", () => {
    for (const prefix of ["provider_overrides", "providers"] as const) {
      const r = prep({ headers: { N: M } }, {}, prefix);
      expect(r).toMatchObject({ ok: false, refusal: { status: 400, code: `${prefix}.orphan_mask` } });
    }
    const r = prep({ baseUrl: "http://self" }, {}, "providers", () => true);
    expect(r).toMatchObject({ ok: false, refusal: { status: 400, code: "RECURSIVE_PROXY" } });
    expect(checkRawBodySize(262145, "providers")).toMatchObject({ status: 413, code: "providers.too_large" });
    expect(checkRawBodySize(262144, "providers")).toBeNull();
  });
  it("prototype keys (own, any depth, in arrays) and duplicate ids at any depth", () => {
    const poisoned = JSON.parse('{"models":[{"id":"a","x":{"__proto__":{}}}]}');
    expect(prep(poisoned)).toMatchObject({ refusal: { code: "provider_overrides.prototype_key" } });
    expect(prep({ models: [{ id: "a" }, { id: "a" }] })).toMatchObject({ refusal: { code: "provider_overrides.duplicate_model_id" } });
  });
  it("commands: unchanged kept, new/changed refused (apiKey and header values)", () => {
    const stored = { apiKey: "!op read a", headers: { A: "!x" } };
    expect(prep({ apiKey: "!op read a", headers: { a: "!x" } }, stored)).toMatchObject({ ok: true });
    expect(prep({ apiKey: "!op read b" }, stored)).toMatchObject({ refusal: { code: "provider_overrides.command_refused" } });
    expect(prep({ headers: { A: "!y" } }, stored)).toMatchObject({ refusal: { code: "provider_overrides.command_refused" } });
  });
  it("nested model header marker follows (model id, name)", () => {
    const stored = { models: [{ id: "m1", headers: { K: "k1" } }, { id: "m2", headers: { K: "k2" } }] };
    const r = prep({ models: [{ id: "m2", headers: { K: M } }] }, stored);
    expect(r).toEqual({ ok: true, block: { models: [{ id: "m2", headers: { K: "k2" } }] } });
    expect(prep({ models: [{ id: "m3", headers: { K: M } }] }, stored)).toMatchObject({ refusal: { code: "provider_overrides.orphan_mask" } });
  });
  it("query value marker follows its param name", () => {
    const r = prep({ baseUrl: `https://h/v1?b=${M}&a=1` }, { baseUrl: "https://h/v1?a=0&b=bb" });
    expect(r).toEqual({ ok: true, block: { baseUrl: "https://h/v1?b=bb&a=1" } });
  });
});
