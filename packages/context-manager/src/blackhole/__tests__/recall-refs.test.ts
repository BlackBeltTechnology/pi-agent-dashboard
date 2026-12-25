// Forked from pi-blackhole v0.6.0 tests/recall-refs.test.ts (MIT, © 2026 k0valik).
import { describe, expect, it } from "vitest";
import { parseLeadingRefs, parseRecallModifiers, parseRefsInput } from "../core/recall-refs.js";

describe("parseLeadingRefs", () => {
  it("splits leading entry refs from the query", () => {
    expect(parseLeadingRefs("#123 foo")).toMatchObject({
      refs: [{ kind: "entry", index: 123 }],
      query: "foo",
      invalid: [],
    });
  });

  it("consumes consecutive refs separated by whitespace, commas, and semicolons", () => {
    expect(parseLeadingRefs("#123, #456; m7 test").refs.map((ref) => ref.kind)).toEqual([
      "entry",
      "entry",
      "memory-alias",
    ]);
    expect(parseLeadingRefs("#123, #456; m7 test").query).toBe("test");
  });

  it("splits no-space commas after a bare ref or range", () => {
    expect(parseLeadingRefs("#123,foo")).toMatchObject({
      refs: [{ kind: "entry", index: 123 }],
      query: "foo",
    });
    expect(parseLeadingRefs("#123-130,foo")).toMatchObject({
      refs: [{ kind: "range", start: 123, end: 130 }],
      query: "foo",
    });
  });

  it("accepts both range spellings and normalizes reversed ranges", () => {
    expect(parseLeadingRefs("#123-#147").refs[0]).toMatchObject({
      kind: "range",
      start: 123,
      end: 147,
    });
    expect(parseLeadingRefs("#147-123").refs[0]).toMatchObject({
      kind: "range",
      start: 123,
      end: 147,
    });
  });

  it("keeps ref-like text after the first query token as text", () => {
    expect(parseLeadingRefs("github issue #123 resolution")).toMatchObject({
      refs: [],
      query: "github issue #123 resolution",
    });
    expect(parseLeadingRefs("#123foo")).toMatchObject({
      refs: [],
      query: "#123foo",
    });
    expect(parseLeadingRefs("#123.")).toMatchObject({
      refs: [],
      query: "#123.",
    });
  });

  it("parses drill-downs and lets their paths consume commas", () => {
    expect(parseLeadingRefs("#123:text foo")).toMatchObject({
      refs: [{ kind: "drilldown", index: 123, pathPattern: "text" }],
      query: "foo",
    });
    expect(parseLeadingRefs("#123:src/a,b.ts foo")).toMatchObject({
      refs: [{ kind: "drilldown", index: 123, pathPattern: "src/a,b.ts" }],
      query: "foo",
    });
    expect(parseLeadingRefs("#123:src/a.ts:full").refs[0]).toMatchObject({
      kind: "drilldown",
      full: true,
    });
    expect(parseLeadingRefs("#123:src/a.ts:30:20").refs[0]).toMatchObject({
      kind: "drilldown",
      offset: 30,
      limit: 20,
    });
  });

  it("stops a drill-down path before a separator that starts another ref", () => {
    expect(parseLeadingRefs("#123:text,#456")).toMatchObject({
      refs: [
        { kind: "drilldown", index: 123, pathPattern: "text" },
        { kind: "entry", index: 456 },
      ],
      query: "",
    });
    expect(parseLeadingRefs("#123:src/a.ts;m7").refs.map((ref) => ref.kind)).toEqual([
      "drilldown",
      "memory-alias",
    ]);
    expect(parseLeadingRefs("#123:src/a,b.ts").refs).toHaveLength(1);
  });

  it("does not split before a partial ref-like path segment", () => {
    for (const path of ["src/a,m1.ts", "src/a,a1b2c3d4e5f6.ts"]) {
      const parsed = parseLeadingRefs(`#123:${path}`);
      expect(parsed.refs).toHaveLength(1);
      expect(parsed.refs[0]).toMatchObject({ kind: "drilldown", pathPattern: path });
      expect(parsed.invalid).toEqual([]);
    }
  });

  it("still splits before a complete alias after a path separator", () => {
    expect(parseLeadingRefs("#123:text,m7").refs.map((ref) => ref.kind)).toEqual([
      "drilldown",
      "memory-alias",
    ]);
  });

  it("parses aliases and 12-hex memory ids", () => {
    expect(parseLeadingRefs("m12 query").refs[0]).toMatchObject({
      kind: "memory-alias",
      alias: "m12",
      number: 12,
    });
    expect(parseLeadingRefs("a1b2c3d4e5f6 query").refs[0]).toMatchObject({
      kind: "memory-hex",
      id: "a1b2c3d4e5f6",
    });
    expect(parseLeadingRefs("A1B2C3D4E5F6").refs[0]).toMatchObject({
      kind: "memory-hex",
      id: "a1b2c3d4e5f6",
    });
  });

  it("reports malformed ref-like prefixes instead of searching them literally", () => {
    expect(parseLeadingRefs("#-1 foo").invalid).toEqual(["#-1"]);
    expect(parseLeadingRefs("#-1 foo").query).toBe("foo");
    expect(parseLeadingRefs("a1b2c3d4e5f6a foo").invalid).toEqual(["a1b2c3d4e5f6a"]);
    expect(parseLeadingRefs("m0 foo").invalid).toEqual(["m0"]);
  });

  it("returns an empty result for an empty string", () => {
    expect(parseLeadingRefs("   ")).toEqual({ refs: [], query: "", invalid: [] });
  });
});

describe("parseRefsInput", () => {
  it("accepts a comma-separated string", () => {
    expect(parseRefsInput("#30,#420-458,#531").refs.map((ref) => ref.kind)).toEqual([
      "entry",
      "range",
      "entry",
    ]);
    expect(parseRefsInput("#30,#420-458,#531").invalid).toEqual([]);
  });

  it("accepts an array of refs", () => {
    expect(parseRefsInput(["#30", "#420-458", "m13"]).refs.map((ref) => ref.kind)).toEqual([
      "entry",
      "range",
      "memory-alias",
    ]);
  });

  it("keeps commas inside drill-down path elements", () => {
    expect(parseRefsInput(["#123:src/a,b.ts"]).refs[0]).toMatchObject({
      kind: "drilldown",
      pathPattern: "src/a,b.ts",
    });
  });

  it("splits a drill-down followed by comma-separated refs", () => {
    expect(parseRefsInput("#529:text,#202,#528,#531").refs.map((ref) => ref.kind)).toEqual([
      "drilldown",
      "entry",
      "entry",
      "entry",
    ]);
  });

  it("accepts a JSON-array string as refs", () => {
    expect(parseRefsInput('["#30","#531"]').refs.map((ref) => ref.kind)).toEqual([
      "entry",
      "entry",
    ]);
    expect(parseRefsInput('["#30"]').refs).toHaveLength(1);
    expect(parseRefsInput('[ "#30", "#531" ]').invalid).toEqual([]);
  });

  it("keeps the valid drill-down and reports trailing query text in a refs element", () => {
    const result = parseRefsInput(["#123:text foo"]);
    expect(result.refs).toHaveLength(1);
    expect(result.refs[0]).toMatchObject({ kind: "drilldown", pathPattern: "text" });
    expect(result.invalid).toEqual(["foo"]);
    expect(result.invalidText).toEqual(["foo"]);
  });

  it("processes valid refs and reports invalid ones", () => {
    const result = parseRefsInput(["#30", "#-1", "a1b2c3d4e5f6a"]);
    expect(result.refs).toHaveLength(1);
    expect(result.invalid).toEqual(["#-1", "a1b2c3d4e5f6a"]);
    expect(result.invalidText).toEqual([]);
  });

  it("keeps valid refs in a string when one token is invalid", () => {
    for (const [input, bad] of [
      ["#1,bogus", "bogus"],
      ["#1;bogus", "bogus"],
      ["#1, bogus", "bogus"],
      ["#1 please", "please"],
    ] as const) {
      const result = parseRefsInput(input);
      expect(result.refs).toHaveLength(1);
      expect(result.refs[0]).toMatchObject({ kind: "entry", index: 1 });
      expect(result.invalid).toEqual([bad]);
      expect(result.invalidText).toEqual([bad]);
    }
  });

  it("continues past an invalid token to later valid refs", () => {
    const result = parseRefsInput("#1,bogus,#94");
    expect(result.refs.map((ref) => (ref.kind === "entry" ? ref.index : ref.kind))).toEqual([
      1, 94,
    ]);
    expect(result.invalid).toEqual(["bogus"]);
    expect(result.invalidText).toEqual(["bogus"]);
  });

  it("does not flag ref-shaped invalid tokens as search text", () => {
    const result = parseRefsInput("#1foo");
    expect(result.refs).toEqual([]);
    expect(result.invalid).toEqual(["#1foo"]);
    expect(result.invalidText).toEqual([]);
  });
});

describe("parseRecallModifiers", () => {
  it("extracts source and page modifiers anywhere", () => {
    expect(parseRecallModifiers("#123 draft source:file page:2")).toEqual({
      text: "#123 draft",
      source: "file",
      page: 2,
    });
  });

  it("defaults to all and page 1", () => {
    expect(parseRecallModifiers("draft")).toEqual({
      text: "draft",
      source: "all",
      page: 1,
    });
  });

  it("passes page:0 through so the service can reject it", () => {
    expect(parseRecallModifiers("draft page:0").page).toBe(0);
  });

  it("rejects an unknown source value instead of searching it literally", () => {
    expect(parseRecallModifiers("draft source:everything").error).toContain("source:");
  });

  it("rejects a source modifier with trailing suffix", () => {
    expect(parseRecallModifiers("draft source:file-extra").error).toContain("source:");
  });

  it("rejects a fractional page modifier", () => {
    expect(parseRecallModifiers("draft page:1.5").error).toContain("page:");
  });

  it("leaves removed scope and mode tokens as literal text", () => {
    expect(parseRecallModifiers("draft scope:all mode:file")).toMatchObject({
      text: "draft scope:all mode:file",
      source: "all",
    });
  });
});
