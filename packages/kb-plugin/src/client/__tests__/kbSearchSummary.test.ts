import { describe, expect, it } from "vitest";
import { kbSearchSummary } from "../kbSearchSummary.js";

// Moved from core `toolSummaries.kb_search`. See change: decouple-kb-plugin-core-hooks.
describe("kbSearchSummary", () => {
  it("formats the collapsed row as `kb_search <query>`", () => {
    expect(kbSearchSummary({ query: "plugin boundary" })).toBe("kb_search plugin boundary");
  });
  it("trims when the query is missing or args are absent", () => {
    expect(kbSearchSummary({})).toBe("kb_search");
    expect(kbSearchSummary()).toBe("kb_search");
  });
});
