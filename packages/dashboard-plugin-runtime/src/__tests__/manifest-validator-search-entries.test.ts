/**
 * Manifest `searchEntries` validation: drop-don't-throw normalisation with
 * limits (<=50 entries, label 1-80, <=10 keywords of 1-40, configKey
 * `[A-Za-z0-9_.-]{1,100}`). See change: settings-hotfix (D2; test-plan #S1-#S4).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { validateManifest } from "../manifest-validator.js";

const base = { id: "subagents", displayName: "Subagents", claims: [] };
const run = (searchEntries: unknown) => validateManifest({ ...base, searchEntries }).searchEntries;

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => warn.mockRestore());

describe("manifest searchEntries — shape (S1, S2)", () => {
  it("keeps a valid entry unchanged with no warning", () => {
    const e = [{ label: "Share the parent conversation", configKey: "inheritContext", keywords: ["inherit"] }];
    expect(run(e)).toEqual(e);
    expect(warn).not.toHaveBeenCalled();
  });

  it("accepts a manifest without the field", () => {
    expect(validateManifest(base).searchEntries).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it("drops label-less entries and non-string keywords, loads the plugin", () => {
    expect(run([{ configKey: "maxChars" }, { label: "Context size limit", keywords: ["size", 3] }])).toEqual([
      { label: "Context size limit", keywords: ["size"] },
    ]);
    expect(warn.mock.calls.some((c: unknown[]) => String(c[0]).includes("subagents"))).toBe(true);
  });

  it.each([["inherit"], [{}], [null]])("ignores non-list %j with a warning naming the plugin", (v) => {
    expect(run(v)).toBeUndefined();
    expect(warn).toHaveBeenCalled();
    expect(String(warn.mock.calls[0][0])).toContain("subagents");
  });
});

describe("manifest searchEntries — limits (S3)", () => {
  it("label length 0/1/80/81/non-string", () => {
    const out = run([
      { label: "" },
      { label: "a" },
      { label: "b".repeat(80) },
      { label: "c".repeat(81) },
      { label: 42 },
    ]);
    expect(out?.map((e) => e.label)).toEqual(["a", "b".repeat(80)]);
    expect(warn).toHaveBeenCalledTimes(3);
  });

  it("caps entries at 50", () => {
    const out = run(Array.from({ length: 51 }, (_, i) => ({ label: `l${i}` })));
    expect(out).toHaveLength(50);
    expect(warn).toHaveBeenCalled();
  });

  it("caps keywords at 10 and bounds keyword length 1-40", () => {
    const kws = Array.from({ length: 11 }, (_, i) => `k${i}`);
    expect(run([{ label: "x", keywords: kws }])?.[0].keywords).toEqual(kws.slice(0, 10));
    expect(warn).toHaveBeenCalled();
    warn.mockClear();
    const out = run([{ label: "x", keywords: ["", "a", "b".repeat(40), "c".repeat(41)] }]);
    expect(out?.[0].keywords).toEqual(["a", "b".repeat(40)]);
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

describe("manifest searchEntries — configKey (S4)", () => {
  it.each(["a.b-c_9", "a".repeat(100)])("keeps %s", (k) => {
    expect(run([{ label: "x", configKey: k }])?.[0].configKey).toBe(k);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each(["a".repeat(101), "", 'a"] , *[x', 7])("removes bad key %j, keeps entry", (k) => {
    const out = run([{ label: "x", configKey: k }]);
    expect(out).toEqual([{ label: "x" }]);
    expect(warn).toHaveBeenCalled();
  });
});

// 2.14: every in-repo plugin keeps all its entries, and each entry's configKey reaches a rendered field.
describe("in-repo plugin searchEntries (2.14)", () => {
  const root = resolve(__dirname, "../../..");
  const plugins = ["subagents-plugin", "browser-plugin", "context-mode-settings-plugin", "hermes-memory-plugin", "apple-tools", "quota-plugin"];
  const sources = (dir: string): string => {
    let out = "";
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "__tests__" || e.name === "node_modules") continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) out += sources(p);
      else if (/\.(tsx?|ts)$/.test(e.name)) out += readFileSync(p, "utf8");
    }
    return out;
  };
  it.each(plugins)("%s: entries validate unchanged and each key is carried by a field", (pkg) => {
    const manifest = JSON.parse(readFileSync(join(root, pkg, "package.json"), "utf8"))["pi-dashboard-plugin"];
    expect(manifest.searchEntries.length).toBeGreaterThan(0);
    const validated = validateManifest({ ...manifest, claims: [] }).searchEntries;
    expect(validated).toEqual(manifest.searchEntries);
    expect(warn).not.toHaveBeenCalled();
    const src = sources(join(root, pkg, "src"));
    for (const e of manifest.searchEntries) {
      if (!e.configKey) continue;
      // Either a literal `configKey="k"` call site or the key's descriptor row feeding a shared `configKey: <desc>.key`.
      expect(src.includes(`configKey="${e.configKey}"`) || (src.includes(`"${e.configKey}"`) && /configKey: (d|meta)\.key/.test(src))).toBe(true);
    }
  });
});
