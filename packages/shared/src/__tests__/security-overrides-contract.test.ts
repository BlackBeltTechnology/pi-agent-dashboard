/**
 * Contracts for the `overrides` of pnpm-workspace.yaml.
 *
 * #E1 a security override (its comment names a GHSA id) rewrites versions of
 *     ONE major only, so it can never pin a future major.
 * #E2 `playwright` / `playwright-core` follow the root `@playwright/test` pin,
 *     so no lockfile refresh can hoist a second browser revision.
 *
 * See change: bump-runtime-security-advisories (test-plan #E1, #E2; design D2, D8).
 */
import fs from "node:fs";
import path from "node:path";
import url from "node:url";
import { describe, expect, it } from "vitest";
import { isMap, isScalar, parse, parseDocument } from "yaml";

const REPO_ROOT = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const read = (p: string) => fs.readFileSync(path.join(REPO_ROOT, p), "utf8");
const workspaceYaml = read("pnpm-workspace.yaml");

/** Keys of `overrides` whose own comment (the lines right above) names a GHSA id. */
function securityOverrideKeys(yamlText: string): string[] {
  const overrides = parseDocument(yamlText).get("overrides");
  if (!isMap(overrides)) return [];
  return overrides.items.flatMap(({ key }, index) => {
    if (!isScalar(key)) return [];
    // yaml attaches the comment above the FIRST key of a map to the map itself.
    const comment = key.commentBefore ?? (index === 0 ? overrides.commentBefore : undefined);
    return /GHSA-/.test(comment ?? "") ? [String(key.value)] : [];
  });
}

/** `name@>=N[.x.y] <N.x.y`, or `<N+1` as the upper bound: both ends inside one major. */
function boundedInsideOneMajor(key: string): boolean {
  const m = /^(?:@[^/@]+\/)?[^@]+@>=(\d+)(?:\.\d+){0,2} <(\d+)((?:\.\d+){0,2})$/.exec(key);
  if (!m) return false;
  const [lower, upper] = [Number(m[1]), Number(m[2])];
  return lower === upper || (upper === lower + 1 && /^(?:\.0)*$/.test(m[3]));
}

/** Playwright overrides that are missing or differ from the root pin. */
function playwrightDrift(rootPin: string, overrides: Record<string, string>): string[] {
  return ["playwright", "playwright-core"]
    .filter((name) => overrides[name] !== rootPin)
    .map((name) => `${name} override ${overrides[name] ?? "missing"} != @playwright/test ${rootPin}`);
}

describe("#E1 security overrides are bounded inside one major", () => {
  it("the repo has security overrides and every one is bounded", () => {
    const keys = securityOverrideKeys(workspaceYaml);
    expect(keys).toContain("@modelcontextprotocol/sdk@>=1 <1.32.0");
    expect(keys.filter((key) => !boundedInsideOneMajor(key))).toEqual([]);
  });

  it("skips overrides without a GHSA id and finds the offending fixture key", () => {
    const keys = securityOverrideKeys(
      ["overrides:", "  # GHSA-jqcg-44mw-7w3h", '  "proxy-addr@<2.0.8": 2.0.8', "  # one copy", "  which: 2.0.2", ""].join("\n"),
    );
    expect(keys).toEqual(["proxy-addr@<2.0.8"]);
    expect(boundedInsideOneMajor(keys[0])).toBe(false);
  });

  it.each(["proxy-addr", "proxy-addr@>=2", "proxy-addr@>=1 <2.0.8", "@scope/pkg@>=1 <3"])("rejects %s", (key) => {
    expect(boundedInsideOneMajor(key)).toBe(false);
  });

  it.each(["proxy-addr@>=2 <2.0.8", "@scope/pkg@>=1.2.0 <1.4.1", "pkg@>=1 <2"])("accepts %s", (key) => {
    expect(boundedInsideOneMajor(key)).toBe(true);
  });
});

describe("#E2 Playwright resolution follows the root pin", () => {
  it("the repo overrides equal the exact root pin", () => {
    const rootPin: string = JSON.parse(read("package.json")).devDependencies["@playwright/test"];
    expect(rootPin).toMatch(/^\d+\.\d+\.\d+$/);
    expect(playwrightDrift(rootPin, parse(workspaceYaml).overrides)).toEqual([]);
  });

  it("passes on equal versions", () => {
    expect(playwrightDrift("1.66.1", { playwright: "1.66.1", "playwright-core": "1.66.1" })).toEqual([]);
  });

  it("names both versions on a mismatch", () => {
    const drift = playwrightDrift("1.66.1", { playwright: "1.62.1", "playwright-core": "1.66.1" });
    expect(drift).toEqual(["playwright override 1.62.1 != @playwright/test 1.66.1"]);
  });

  it("fails on a missing override", () => {
    expect(playwrightDrift("1.66.1", { playwright: "1.66.1" })).toEqual([
      "playwright-core override missing != @playwright/test 1.66.1",
    ]);
  });
});
