// Fusion, format and empty query of `context_search` (test-plan #E28, K7): docs ranks A,B and lessons ranks L1,L2
// fuse (RRF k=60, docs first on ties) to A, L1, B, L2 with scope tags; an unknown `format` renders condensed;
// an empty query returns exactly `(no query)` / `[]`, every requested scope `empty`, no provider called.
// Docs through a stub kb-extension provider, lessons through a stubbed `searchScope`.
// Exemplar: packages/kb-extension/src/__tests__/kb-search-tool.test.ts. See change: context-manager-kernel (task 9.4).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { useLessonsRig } from "./helpers/lessons-rig.js";
import { resetScopeStubs, scopeStubs } from "./helpers/scope-stubs.js";
import { bootStub, detailsOf, hit, search, textOf } from "./helpers/tool-rig.js";

vi.mock("../scopes.js", async (orig) => (await import("./helpers/scope-stubs.js")).mockScopes(await orig()));

const rig = useLessonsRig();
const docsSearch = vi.fn();
beforeEach(() => {
  resetScopeStubs();
  docsSearch.mockReset().mockResolvedValue({ outcome: "ok", hits: [hit("docs", "A.md"), hit("docs", "B.md")] });
  scopeStubs.lessons = () => ({ outcome: "ok", hits: [hit("lessons", "L1.md"), hit("lessons", "L2.md")] });
});
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

const boot = () => bootStub(rig, () => ({ docsSearch }));
/** `[scope, rank, path]` of every tagged hit line of a condensed fused result. */
const hitLines = (text: string): [string, number, string][] =>
  text
    .split("\n")
    .flatMap((l) => {
      const m = /^\[(\w+)\] (\d+)  (\S+)/.exec(l);
      return m ? [[m[1], Number(m[2]), m[3]] as [string, number, string]] : [];
    });

describe("E28: fusion, format and empty query", () => {
  it("fuses docs A,B with lessons L1,L2 to A, L1, B, L2, each tagged with its scope (docs first on ties)", async () => {
    const fake = await boot();
    const r = await search(fake, { query: "q", scope: ["docs", "lessons"] });
    expect(hitLines(textOf(r))).toEqual([
      ["docs", 1, "A.md"],
      ["lessons", 2, "L1.md"],
      ["docs", 3, "B.md"],
      ["lessons", 4, "L2.md"],
    ]);
    expect(detailsOf(r).outcomes).toEqual({ docs: "ok", lessons: "ok" });
    expect(detailsOf(r).hits).toBe(4);
  });

  it("the lessons-first request order does not change the tie rule: docs still leads", async () => {
    const fake = await boot();
    const r = await search(fake, { query: "q", scope: ["lessons", "docs"] });
    expect(hitLines(textOf(r)).map(([s]) => s)).toEqual(["docs", "lessons", "docs", "lessons"]);
  });

  it("truncates the fused list to `limit` and passes that limit to every scope (no over-fetch)", async () => {
    const fake = await boot();
    const r = await search(fake, { query: "q", scope: ["docs", "lessons"], limit: 3 });
    expect(hitLines(textOf(r)).map(([, , p]) => p)).toEqual(["A.md", "L1.md", "B.md"]);
    expect(docsSearch.mock.calls[0][0]).toMatchObject({ query: "q", limit: 3 });
    expect(scopeStubs.calls.find((c) => c.scope === "lessons")?.args).toMatchObject({ limit: 3 });
  });

  it("RRF over ranks only: uneven list lengths interleave by 1/(60 + rank)", async () => {
    docsSearch.mockResolvedValue({ outcome: "ok", hits: [hit("docs", "A.md"), hit("docs", "B.md"), hit("docs", "C.md")] });
    scopeStubs.lessons = () => ({ outcome: "ok", hits: [hit("lessons", "L1.md")] });
    const fake = await boot();
    const r = await search(fake, { query: "q", scope: ["docs", "lessons"] });
    expect(hitLines(textOf(r)).map(([, , p]) => p)).toEqual(["A.md", "L1.md", "B.md", "C.md"]);
  });

  it("an unknown format (`yaml`) renders condensed without error", async () => {
    const fake = await boot();
    const plain = await search(fake, { query: "q", scope: ["docs", "lessons"] });
    const yaml = await search(fake, { query: "q", scope: ["docs", "lessons"], format: "yaml" });
    expect(textOf(yaml)).toBe(textOf(plain));
    expect(textOf(yaml).trimStart().startsWith("[docs]")).toBe(true);
  });

  it("an empty query returns exactly `(no query)` (`[]` in json), every scope `empty`, and calls no provider", async () => {
    const fake = await boot();
    const calls = (): number => docsSearch.mock.calls.length + scopeStubs.calls.length;
    const condensed = await search(fake, { query: "", scope: ["docs", "lessons"] });
    expect(textOf(condensed)).toBe("(no query)");
    expect(detailsOf(condensed).outcomes).toEqual({ docs: "empty", lessons: "empty" });
    const json = await search(fake, { query: "", scope: ["docs", "lessons"], format: "json" });
    expect(textOf(json)).toBe("[]");
    expect(detailsOf(json).outcomes).toEqual({ docs: "empty", lessons: "empty" });
    const blank = await search(fake, { query: "   " });
    expect(textOf(blank)).toBe("(no query)");
    expect(detailsOf(blank).outcomes).toEqual({ docs: "empty" });
    expect(calls()).toBe(0);
  });
});
