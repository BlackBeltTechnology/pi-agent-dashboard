/**
 * Task 1.1 smoke: the parity corpus loads and covers every row kind the design
 * names, the divergence list starts empty, and the guarded `assertGolden`
 * helper fails on ANY field difference. See change: extract-roles-from-core.
 */
import { describe, expect, it } from "vitest";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { aliasParityCases, loadAliasParityCorpus, loadAliasParityDivergences } from "./fixtures/alias-parity.js";

const RECORDING = process.env.UPDATE_GOLDENS === "1";
const SMOKE = { model: "anthropic/claude-haiku-4-5", level: "low", nested: { list: [1, 2], flag: true } };

describe("alias parity corpus", () => {
  const corpus = loadAliasParityCorpus();

  it("covers every design row kind", () => {
    const { configs, refs } = corpus;
    expect(configs.absent.providersJson).toBeNull();
    expect(() => JSON.parse(configs.malformed.providersJson ?? "")).toThrow();
    const roles = JSON.parse(configs.standard.providersJson ?? "{}").roles as Record<string, string>;
    expect(roles.fast).toMatch(/:low$/); // :level on the literal
    expect(refs).toEqual(expect.arrayContaining([
      "@fast", // assigned
      "@vision", // unassigned default
      "@unknownrole", // unknown
      "@reviewer", "@scribe", // custom assigned / unassigned
      "@presetonly", // preset-only
      "@fast:high", "@coding:low", // :level on ref, on both
      "@fast:HIGH", "@upper", "openrouter/vendor:free", // non-canonical suffixes
      "claude-haiku-4-5", "@bare", // bare ids
      "nope/missing-model", "@ghost", // provider/id with no registry entry
      "@", // @ alone
    ]));
    expect(aliasParityCases(corpus)).toHaveLength(Object.keys(configs).length * refs.length);
  });

  it("starts with an empty divergence list", () => {
    expect(loadAliasParityDivergences()).toEqual({});
  });

  it("assertGolden passes on an identical value", () => {
    assertGolden("smoke/fixed", SMOKE);
  });

  it.skipIf(RECORDING)("assertGolden fails on any field difference", () => {
    expect(() => assertGolden("smoke/fixed", { ...SMOKE, level: "high" })).toThrow(/golden mismatch/);
    expect(() => assertGolden("smoke/fixed", { ...SMOKE, extra: 1 })).toThrow(/golden mismatch/);
    const { level: _level, ...missing } = SMOKE;
    expect(() => assertGolden("smoke/fixed", missing)).toThrow(/golden mismatch/);
    expect(() => assertGolden("smoke/fixed", { ...SMOKE, nested: { list: [1, 2, 3], flag: true } })).toThrow(/golden mismatch/);
    expect(() => assertGolden("smoke/fixed", { ...SMOKE, nested: { list: [1, 2], flag: "true" } })).toThrow(/golden mismatch/);
    expect(() => assertGolden("smoke/never-recorded", SMOKE)).toThrow(/no golden recorded/);
    expect(() => assertGolden("no-surface", SMOKE)).toThrow(/no "<surface>\/" prefix/);
  });
});
