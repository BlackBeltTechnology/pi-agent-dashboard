/**
 * Task 1.1 smoke: the parity corpus loads and covers every row kind the design
 * names, the divergence list holds only entries added in the task where the
 * behaviour changes (P1-P2: none; P3: divergence 3; P5: divergence 1; P6: divergences 4 and 2), and the guarded `assertGolden`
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

  it("lists exactly the divergence-3 `@x:<level>` model:resolve rows (P3), the divergence-1 #1358 row (P5), and the P6 divergence-4 / divergence-2 write rows", () => {
    const level = /\|@[^:]*:(off|minimal|low|medium|high|xhigh|max)$/;
    const expected = Object.fromEntries(
      aliasParityCases(corpus)
        .filter((c) => level.test(c.caseId))
        .map((c) => [`model-resolve/${c.caseId}`, 3]),
    );
    expect(Object.keys(expected).length).toBeGreaterThan(0);
    // Divergence 1 (#1358): the Default model row follows a same-page preset switch (task 5.3).
    expected["role-ui/default-model-page|preset-switch|@planning"] = 1;
    // Divergence 4 (P6, task 6.1 routes + 6.4 bridge store): every case that WRITES providers.json now
    // writes it 0600 (durable tmp+fsync+rename) — the REST path through the host writer, which also ends
    // the file with a newline — and a corrupt (malformed) file is refused instead of rebuilt from `{}`.
    const configs = ["standard", "fast-only", "empty-roles", "absent", "malformed"];
    const writes = (surface: string, all: string[], standardOnly: string[]) => {
      for (const c of configs) for (const w of all) expected[`${surface}/${c}|${w}`] = 4;
      for (const w of standardOnly) expected[`${surface}/standard|${w}`] = 4;
    };
    writes(
      "role-tools",
      ["create-preset", "create-preset-overwrite", "remove-builtin", "remove-custom", "remove-preset-only", "set-active", "set-implicit-add", "set-invalid-name"],
      ["delete-preset", "load-preset", "set-preset", "set-preset-add"],
    );
    writes("role-write", ["preset-save", "remove-custom", "set-active", "set-implicit-add"], ["preset-delete", "preset-load", "preset-save-from", "set-preset"]);
    // Divergence 2 (P6, task 6.3): the Roles section's writes go to the plugin REST routes, session-less.
    for (const c of configs) expected[`role-ui-roles/${c}|staged-edit`] = 2;
    for (const c of configs.filter((x) => x !== "standard")) expected[`role-ui-roles/${c}|errors`] = 2;
    expect(loadAliasParityDivergences()).toEqual(expected);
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
