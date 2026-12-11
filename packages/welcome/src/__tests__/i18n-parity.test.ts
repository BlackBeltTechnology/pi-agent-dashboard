import { describe, expect, it } from "vitest";
import { CHAPTER_IDS } from "../chapters/registry";
import { interpolate, normalizeLang, registerCatalog, resetCatalogs, translate } from "../i18n";
import { en } from "../i18n/en";
import { hu } from "../i18n/hu";
import { zhCN } from "../i18n/zh-CN";

const catalogs = { en, hu, "zh-CN": zhCN } as const;
const placeholders = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1] as string).sort();

describe("i18n catalogs", () => {
  const enKeys = Object.keys(en).sort();

  for (const [lang, catalog] of Object.entries(catalogs)) {
    it(`${lang}: same key set as en`, () => {
      expect(Object.keys(catalog).sort()).toEqual(enKeys);
    });

    it(`${lang}: no empty values`, () => {
      for (const [key, value] of Object.entries(catalog)) {
        expect(typeof value, `${lang}.${key}`).toBe("string");
        expect(value.trim().length, `${lang}.${key}`).toBeGreaterThan(0);
      }
    });

    it(`${lang}: same {placeholders} as en`, () => {
      for (const key of enKeys) {
        expect(placeholders((catalog as Record<string, string>)[key] as string), `${lang}.${key}`).toEqual(
          placeholders((en as Record<string, string>)[key] as string),
        );
      }
    });
  }

  it("has a title key for every chapter", () => {
    for (const id of CHAPTER_IDS) expect(enKeys).toContain(`chapter.${id}.title`);
  });
});

describe("i18n runtime", () => {
  it("interpolates {name} and keeps unknown placeholders", () => {
    expect(interpolate("a {x} b {y}", { x: 1 })).toBe("a 1 b {y}");
    expect(interpolate("plain")).toBe("plain");
  });

  it("normalizes language tags", () => {
    expect(normalizeLang("hu")).toBe("hu");
    expect(normalizeLang("hu-HU")).toBe("hu");
    expect(normalizeLang("zh")).toBe("zh-CN");
    expect(normalizeLang("zh-cn")).toBe("zh-CN");
    expect(normalizeLang("fr")).toBe("en");
    expect(normalizeLang(undefined)).toBe("en");
  });

  it("falls back to en when a catalog is not registered, uses it once registered", () => {
    resetCatalogs();
    expect(translate("hu", "nav.skipToContent")).toBe(en["nav.skipToContent"]);
    registerCatalog("hu", hu);
    expect(translate("hu", "nav.skipToContent")).toBe(hu["nav.skipToContent"]);
    resetCatalogs();
  });
});
