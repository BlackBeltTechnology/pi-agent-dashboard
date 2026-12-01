import { describe, expect, it } from "vitest";
import { migrateLegacyNotices } from "../pi-settings-schema.js";

/**
 * `migrateLegacyNotices` mirrors pi >=1.6.1 `migrateSettings` for
 * `showCacheMissNotices`. See change: update-pi-core-1-7-adopt-apis (test-plan #E8).
 */
const ALL = (v: unknown) => ({ cacheMisses: v, cacheWarming: v, compactionCosts: v, reasoningDrops: v });

describe("migrateLegacyNotices", () => {
  it("legacy true with no notices fills all four", () => {
    expect(migrateLegacyNotices({ showCacheMissNotices: true })).toEqual({ notices: ALL(true) });
  });

  it("legacy false with no notices fills all four false", () => {
    expect(migrateLegacyNotices({ showCacheMissNotices: false })).toEqual({ notices: ALL(false) });
  });

  it("leaves already set in notices win", () => {
    expect(migrateLegacyNotices({ showCacheMissNotices: true, notices: { cacheWarming: false } })).toEqual({
      notices: { ...ALL(true), cacheWarming: false },
    });
  });

  it("a present null counts as set", () => {
    expect(migrateLegacyNotices({ showCacheMissNotices: true, notices: { cacheMisses: null } })).toEqual({
      notices: { ...ALL(true), cacheMisses: null },
    });
  });

  it("a non-boolean legacy value contributes nothing and is dropped", () => {
    expect(migrateLegacyNotices({ showCacheMissNotices: "yes" })).toEqual({});
    expect(migrateLegacyNotices({ showCacheMissNotices: "yes", notices: { cacheMisses: true } })).toEqual({
      notices: { cacheMisses: true },
    });
  });

  it("absent legacy changes nothing and keeps siblings", () => {
    const s = { steeringMode: "all", notices: { cacheMisses: true } };
    expect(migrateLegacyNotices(s)).toEqual(s);
  });

  it("a non-object notices value is replaced by the fill (pi spreads {} for it)", () => {
    expect(migrateLegacyNotices({ showCacheMissNotices: true, notices: "x" })).toEqual({ notices: ALL(true) });
  });

  it("never returns showCacheMissNotices and never mutates the input", () => {
    for (const legacy of [true, false, "yes", undefined]) {
      const input: Record<string, unknown> = { notices: { cacheMisses: false }, other: { a: [1] } };
      if (legacy !== undefined) input.showCacheMissNotices = legacy;
      const before = structuredClone(input);
      const out = migrateLegacyNotices(input);
      expect("showCacheMissNotices" in out).toBe(false);
      expect(input).toEqual(before);
    }
  });
});
