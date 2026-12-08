// `kb:` block sub-parser + frontmatter collector.
// See change: add-kb-semantic-annotation-plane (test-plan E1-E4, E58-E60, X1; design §10 D1).
import { describe, expect, it } from "vitest";
import { parseFrontmatter } from "../frontmatter.js";
import { KB_BLOCK_MAX_BYTES, parseKbBlock } from "../kb-block.js";

const inp = (lines: string[], over: Partial<Parameters<typeof parseKbBlock>[0]> = {}) => ({ rhs: "", lines, firstLine: 4, oversize: false, ...over });

describe("parseKbBlock", () => {
  it("E1 valid nested block parses with fields as written", () => {
    const r = parseKbBlock(
      inp([
        "  annotator:",
        '    model: "@fast"',
        '    ontologyVersion: "2025.1"',
        '    contentHash: "sha256:abc"',
        "  relations:",
        "    - subject: <self>",
        "      predicate: kb:dependsOn",
        '      object: "[[heartbeat]]"',
        "      status: approved",
        "      source: llm",
        "    - predicate: skos:broader",
        "      object: skos:Concept/transport",
        "      status: proposed",
        "      confidence: 0.62",
        "      source: llm",
      ]),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.block.annotator?.model).toBe("@fast");
    expect(r.block.annotator?.contentHash).toBe("sha256:abc");
    expect(r.block.relations).toHaveLength(2);
    expect(r.block.relations[0]).toMatchObject({ subject: "<self>", predicate: "kb:dependsOn", object: "[[heartbeat]]", status: "approved", source: "llm" });
    expect(r.block.relations[1]).toMatchObject({ predicate: "skos:broader", object: "skos:Concept/transport", confidence: 0.62 });
    expect(r.block.relations[0].line).toBe(10); // file line of the first item line (firstLine 4 + 1 + offset 5)
  });

  it("E2 depth bound: 4 levels parse, 5 levels fail with depth", () => {
    const four = ["  annotator:", "    a:", "      b:", "        c: x"]; // root(1) annotator(2) a(3) b(4)
    const five = ["  annotator:", "    a:", "      b:", "        c:", "          d: x"];
    expect(parseKbBlock(inp(four)).ok).toBe(true);
    const r = parseKbBlock(inp(five));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("depth");
  });

  it("E3 list and byte bounds", () => {
    const rel = (n: number) => ["  relations:", ...Array.from({ length: n }, (_, i) => `    - predicate: kb:p${i}\n      object: x${i}`).flatMap((s) => s.split("\n"))];
    expect(parseKbBlock(inp(rel(500))).ok).toBe(true);
    const over = parseKbBlock(inp(rel(501)));
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.code).toBe("list-size");
    // exactly 65,536 bytes (joined with \n) parses; the collector's oversize flag → byte-size
    const filler = (n: number) => ["  annotator:", `    model: "${"a".repeat(n)}"`];
    const lines = filler(10);
    const base = lines.join("\n").length;
    const exact = filler(10 + (KB_BLOCK_MAX_BYTES - base));
    expect(exact.join("\n").length).toBe(KB_BLOCK_MAX_BYTES);
    expect(parseKbBlock(inp(exact)).ok).toBe(true);
    const big = parseKbBlock(inp(exact, { oversize: true }));
    expect(big.ok).toBe(false);
    if (!big.ok) expect(big.code).toBe("byte-size");
    const tooBig = parseKbBlock(inp(filler(10 + (KB_BLOCK_MAX_BYTES - base) + 1)));
    expect(tooBig.ok === false && tooBig.code).toBe("byte-size");
  });

  it("E4 flow collections and tabs are rejected with file lines", () => {
    const flowMap = parseKbBlock(inp(["  relations:", "    - predicate: kb:x", "    - { predicate: kb:dependsOn, object: \"[[x]]\" }"]));
    expect(flowMap).toMatchObject({ ok: false, code: "flow-collection", line: 4 + 3 });
    const flowList = parseKbBlock(inp(["  annotator:", "    labels: [a, b]"]));
    expect(flowList).toMatchObject({ ok: false, code: "flow-collection", line: 4 + 2 });
    const tab = parseKbBlock(inp(["  annotator:", "\tmodel: x"]));
    expect(tab).toMatchObject({ ok: false, code: "tab-indentation", line: 4 + 2 });
  });

  it("E58 inline value and duplicate kb keys", () => {
    const inline = parseFrontmatter("---\ntitle: T\nkb: {relations: []}\n---\nbody");
    expect(inline.kbBlock).toMatchObject({ ok: false, code: "inline-value", line: 3 });
    expect("kb" in (inline.fm ?? {})).toBe(false);
    const dup = parseFrontmatter("---\nkb:\n  relations:\n    - predicate: kb:a\n      object: b\nkb:\n  relations:\n    - predicate: kb:c\n      object: d\n---\n");
    expect(dup.kbBlock).toMatchObject({ ok: false, code: "duplicate-kb-key" });
  });

  it("E59 duplicate keys and schema errors carry file lines", () => {
    const dupKey = parseKbBlock(inp(["  relations:", "    - predicate: kb:a", "      predicate: kb:b", "      object: x"]));
    expect(dupKey).toMatchObject({ ok: false, code: "duplicate-key", line: 4 + 3 });
    const badStatus = parseKbBlock(inp(["  relations:", "    - predicate: kb:a", "      object: x", "      status: maybe"]));
    expect(badStatus).toMatchObject({ ok: false, code: "schema", line: 4 + 4 });
    const noObject = parseKbBlock(inp(["  relations:", "    - predicate: kb:a"]));
    expect(noObject).toMatchObject({ ok: false, code: "schema", line: 4 + 2 });
  });

  it("E60 the byte bound counts UTF-8 bytes (collector + parser)", () => {
    const head = "---\nkb:\n  annotator:\n    model: ";
    const pad = (n: number) => "a".repeat(n);
    // subtree = "  annotator:\n    model: <v>" ; fixed part is 11 + 1 + 11 = 23 bytes → value budget = 65,536 - 23
    const fixed = "  annotator:".length + 1 + "    model: ".length;
    const room = KB_BLOCK_MAX_BYTES - fixed;
    const over = parseFrontmatter(`${head}${pad(room - 1)}é\n---\n`); // room-1 ASCII + 2 bytes → 65,537
    expect(over.kbBlock).toMatchObject({ ok: false, code: "byte-size" });
    const exact = parseFrontmatter(`${head}${pad(room - 2)}é\n---\n`); // room-2 ASCII + 2 bytes → 65,536 exactly
    expect(exact.kbBlock?.ok).toBe(true);
  });

  it("X1 is total: seeded fuzz never throws; an oversize 1 MiB line is byte-size", () => {
    let seed = 0x9e3779b9;
    const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0), seed / 2 ** 32);
    const alphabet = ['"', "'", "-", ":", " ", "\t", "\n", "[", "]", "{", "}", "#", "a", "b", "kb:x", "\u0000", "\u00ff", "é", "- ", "  ", ": ", "true", "0.5"];
    for (let i = 0; i < 10_000; i++) {
      const len = Math.floor(rnd() * 40);
      let s = "";
      for (let k = 0; k < len; k++) s += alphabet[Math.floor(rnd() * alphabet.length)];
      const rhs = rnd() < 0.2 ? s.slice(0, 5) : "";
      const r = parseKbBlock({ rhs, lines: s.split("\n"), firstLine: 1 + Math.floor(rnd() * 9), oversize: rnd() < 0.05 });
      expect(typeof r.ok).toBe("boolean");
    }
    const huge = parseKbBlock({ rhs: "", lines: ["  annotator:", `    model: ${"x".repeat(1 << 20)}`], firstLine: 2, oversize: true });
    expect(huge).toMatchObject({ ok: false, code: "byte-size" });
  });

  it("an empty kb: key parses to an empty block; quotes and comments are handled", () => {
    expect(parseKbBlock(inp([]))).toEqual({ ok: true, block: { entities: [], relations: [] } });
    const r = parseKbBlock(inp(["  relations:", "    - predicate: 'kb:it''s'  # note", '      object: "a \\"q\\" b"']));
    expect(r.ok && r.block.relations[0]).toMatchObject({ predicate: "kb:it's", object: 'a "q" b' });
  });
});

describe("parseFrontmatter integration", () => {
  it("keeps `kb` out of fm and exposes the parsed block", () => {
    const r = parseFrontmatter("---\ntags: [x]\nkb:\n  relations:\n    - predicate: kb:a\n      object: '[[b]]'\n---\nbody");
    expect("kb" in (r.fm ?? {})).toBe(false);
    expect(r.fm?.tags).toEqual(["x"]);
    expect(r.kbBlock?.ok).toBe(true);
    expect(r.kbSpans).toEqual([{ first: 3, last: 6 }]);
  });
});
