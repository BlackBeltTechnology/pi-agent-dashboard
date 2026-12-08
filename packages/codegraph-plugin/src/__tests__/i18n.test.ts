/**
 * codegraph catalog — zh-CN ⇄ hu key parity, and every key the client sources use exists in both
 * (English lives inline as the fallback). See change: add-codegraph-code-plane.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { catalog } from "../i18n.js";

const clientDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../client");

function usedKeys(): string[] {
  const keys = new Set<string>();
  for (const name of readdirSync(clientDir)) {
    if (!/\.tsx?$/.test(name)) continue;
    const text = readFileSync(path.join(clientDir, name), "utf8");
    for (const m of text.matchAll(/\bt\(\s*"([A-Za-z0-9]+)"/g)) keys.add(m[1]);
  }
  return [...keys].sort();
}

describe("codegraph catalog", () => {
  it("zh-CN and hu keep identical key sets", () => {
    expect(Object.keys(catalog.hu).sort()).toEqual(Object.keys(catalog["zh-CN"]).sort());
  });

  it("every key used by the client exists in both locales with a non-empty string", () => {
    const used = usedKeys();
    expect(used.length).toBeGreaterThan(50);
    for (const locale of ["zh-CN", "hu"] as const) {
      const strings = catalog[locale] as Record<string, string>;
      for (const key of used) expect(strings[key], `${locale}.${key}`).toBeTruthy();
    }
  });

  it("has no dead keys (every catalog key is used)", () => {
    const used = new Set(usedKeys());
    const dead = Object.keys(catalog.hu).filter((k) => !used.has(k));
    expect(dead).toEqual([]);
  });

  it("{var} placeholders match between locales", () => {
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    const zh = catalog["zh-CN"] as Record<string, string>;
    const hu = catalog.hu as Record<string, string>;
    for (const key of Object.keys(zh)) expect(vars(hu[key]), key).toEqual(vars(zh[key]));
  });
});
