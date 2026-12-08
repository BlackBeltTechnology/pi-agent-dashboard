// kb-plane emission at index time: effective-state truth table, Tier-1a, authorized lessons, OKF type, inert
// citations, traversal filters. The indexer has no model port by construction, so "model spy 0 calls" holds trivially.
// See change: add-kb-semantic-annotation-plane (test-plan E5, E6, E8, E17-E23, E28-E31, E44, E46-E48, E50-E57, E68, E69, E78, E80).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_FACET_KEYS, DEFAULT_SEARCHABLE_KEYS, parseFrontmatter } from "../frontmatter.js";
import { loadOntology } from "../ontology.js";
import { projectQueuePath } from "../ontology-store.js";
import { declRows, ent, graphOf, idx, kbDoc, kbEdges, mkTree, newStore, q, rel, type Tree } from "./helpers/kb-plane.js";

const trees: Tree[] = [];
const tree = (): Tree => {
  const t = mkTree();
  trees.push(t);
  return t;
};
afterEach(() => {
  for (const t of trees.splice(0)) t.dispose();
});
/** One source at the project root, so paths read like `docs/a.md`. */
const rootSrc = (t: Tree) => [{ root: "p", dir: t.root }];
const L = "---\ntype: kb:Lesson\n"; // lesson frontmatter opener (callers append the kb block + fence)

describe("invalid and absent blocks", () => {
  it("E5 an invalid block is ignored, the rest of the file is indexed", async () => {
    const t = tree();
    t.put("docs/x.md", "---\ntags: [transport]\ntitle: X\nkb:\n  relations:\n    - predicate: kb:ok\n    - { predicate: kb:dependsOn, object: \"[[x]]\" }\n---\n# X\n\nBody text here.\n");
    const s = newStore();
    const r = await idx(s, t);
    expect(r.diag).toContain("kb index: ignored kb: block in x.md:7: flow-collection");
    expect(kbEdges(s)).toEqual([]);
    expect(declRows(s, "kb:cites")).toEqual([]);
    expect(graphOf(s).edges).toContain("file:x.md|tag:tag:transport|has_tag");
  });

  it("R1-B10 duplicate kb: keys blank only their own spans; the frontmatter between them keeps its links", async () => {
    const t = tree();
    t.put("docs/x.md", "---\nkb:\n  relations:\n    - { predicate: kb:dependsOn, object: '[[a]]' }\nsee: '[[keep]]'\nkb:\n  relations: []\n---\n# X\n\nBody text here.\n");
    const s = newStore();
    const r = await idx(s, t);
    expect(r.diag.some((l) => l.includes("duplicate-kb-key"))).toBe(true);
    expect(graphOf(s).edges).toContain("file:x.md|file:keep.md|links_to");
    expect(graphOf(s).edges).not.toContain("file:x.md|file:a.md|links_to");
    expect(kbEdges(s)).toEqual([]);
  });

  it("R1-B10 `See change:` text inside an invalid kb: block yields no provenance edge", async () => {
    const t = tree();
    t.put("docs/x.md", "---\nkb:\n  relations:\n    - { predicate: kb:dependsOn, object: 'See change: smuggled' }\n---\n# X\n\nBody. See change: real-one\n");
    const s = newStore();
    await idx(s, t, { sources: rootSrc(t) });
    const changed = kbEdges(s).filter((e) => e.endsWith("|kb:changedBy"));
    expect(changed).toEqual(["file:docs/x.md|entity:change:real-one|kb:changedBy"]);
  });

  it("CR-T2 a column-zero comment inside the kb: subtree does not end the block (no links_to leak)", async () => {
    const t = tree();
    t.put("docs/x.md", "---\nkb:\n  relations:\n# explanation\n    - predicate: kb:dependsOn\n      object: \"[[b]]\"\n      status: approved\n      source: llm\n# trailing comment\ntitle: X\n---\n# X\n\nBody text here.\n");
    const s = newStore();
    await idx(s, t);
    expect(kbEdges(s)).toContain("file:x.md|file:b.md|kb:dependsOn");
    expect(graphOf(s).edges).not.toContain("file:x.md|file:b.md|links_to");
    expect(parseFrontmatter(readFileSync(t.abs("docs/x.md"), "utf8")).fm?.title).toBe("X");
  });

  it("E6 files without kb: keep their built-in rows exactly", async () => {
    const t = tree();
    const fixtures: Record<string, string> = {
      "a.md": "---\ntitle: A\ntags: [x, y]\nstatus: draft\n---\n# A\n\nSee [[b]] and [c](c.md).\n",
      "b.md": "# B\n\nPlain file.\n",
      "c.md": "---\nauthor: me\ncategory: ops\n---\n# C\n\n## Sub\n\ntext\n",
      "d.md": "---\ntags: [x]\n---\n# D\n",
      "e.md": "---\ntype: guide\ntitle: E\n---\n# E\n\nbody\n",
    };
    for (const [n, c] of Object.entries(fixtures)) t.put(`docs/${n}`, c);
    // parsed frontmatter: no `kb` key, no kbBlock
    for (const c of Object.values(fixtures)) {
      const p = parseFrontmatter(c);
      expect(p.fm === null || !("kb" in p.fm)).toBe(true);
      expect(p.kbBlock).toBeUndefined();
    }
    expect(parseFrontmatter(fixtures["a.md"]).fm).toEqual({ title: "A", tags: ["x", "y"], status: "draft" });
    const s = newStore();
    await idx(s, t);
    const g = graphOf(s);
    expect(g.edges).toEqual(
      expect.arrayContaining(["file:a.md|file:b.md|links_to", "file:a.md|file:c.md|references", "file:a.md|tag:tag:x|has_tag", "file:a.md|tag:tag:y|has_tag", "file:d.md|tag:tag:x|has_tag", "heading:c.md#C > Sub|file:c.md|child_of"]),
    );
    // the only new rows are the additive deterministic `kb:type` edge for e.md
    expect(kbEdges(s)).toEqual(["file:e.md|entity:okf:guide|kb:type"]);
    expect(q(s, "SELECT count(*) n FROM graph_decls WHERE path <> 'e.md'")[0].n).toBe(0);
  });
});

describe("inert citations (D2, D6)", () => {
  it("E8 kb:cites for every item of any status; typed edge only for the emitted one", async () => {
    const t = tree();
    t.put("docs/a.md", kbDoc({ relations: [rel("kb:dependsOn", "[[b]]"), rel("schema:isPartOf", "[[c]]", { status: "proposed" }), rel("kb:extends", "[[d]]", { status: "rejected" })] }));
    const s = newStore();
    await idx(s, t);
    expect(kbEdges(s).filter((e) => !e.endsWith("kb:cites"))).toEqual(["file:a.md|file:b.md|kb:dependsOn"]);
    const cites = declRows(s, "kb:cites");
    expect(cites.map((r) => r.dst_name).sort()).toEqual(["kb:dependsOn", "kb:extends", "schema:isPartOf"]);
    expect(cites.every((r) => r.root === "docs" && r.path === "a.md" && r.dst_type === "entity")).toBe(true);
    // default traversal never reaches a vocabulary node
    expect(s.neighbors("a.md", 3).some((n) => n.type === "entity")).toBe(false);
    expect(s.neighbors("a.md", 1, "kb:cites").map((n) => n.name).sort()).toEqual(["kb:dependsOn", "kb:extends", "schema:isPartOf"]);
  });

  it("E23 backlinks hide kb:cites unless asked", async () => {
    const t = tree();
    t.put("docs/a.md", kbDoc({ relations: [rel("schema:isPartOf", "[[p]]", { status: "proposed" })] }));
    const s = newStore();
    await idx(s, t);
    expect(s.backlinks("schema:isPartOf")).toEqual([]);
    expect(s.backlinks("schema:isPartOf", "kb:cites").map((n) => n.name)).toEqual(["a.md"]);
  });

  it("E68 traversal does not pass through citation rows", async () => {
    const t = tree();
    t.put("docs/a.md", kbDoc({ relations: [rel("kb:dependsOn", "[[x]]", { status: "proposed" })] }));
    t.put("docs/b.md", kbDoc({ relations: [rel("kb:dependsOn", "[[y]]", { status: "proposed" })] }));
    const s = newStore();
    await idx(s, t);
    const names = s.neighbors("a.md", 3).map((n) => n.name);
    expect(names).not.toContain("kb:dependsOn");
    expect(names).not.toContain("b.md");
  });

  it("E69 a self-edge does not return the origin", async () => {
    const t = tree();
    t.put("docs/a.md", kbDoc({ relations: [rel("skos:related", "skos:Concept/x", { subject: "skos:Concept/x" })] }));
    const s = newStore();
    await idx(s, t);
    expect(kbEdges(s)).toContain("entity:skos:Concept/x|entity:skos:Concept/x|skos:related");
    expect(s.neighbors("skos:Concept/x", 2).map((n) => n.name)).not.toContain("skos:Concept/x");
    expect(s.backlinks("skos:Concept/x", "skos:related").map((n) => n.name)).not.toContain("skos:Concept/x");
  });
});

describe("`kb:` feeds only the graph (E22)", () => {
  it("E22 no property rows or meta text come from the block", async () => {
    const t = tree();
    t.put("docs/y.md", kbDoc({ head: ["area: transport", "title: Y"], relations: [rel("kb:dependsOn", "[[z]]", { subject: "<self>" })] }));
    const s = newStore();
    await idx(s, t, { opts: { frontmatter: { searchableKeys: DEFAULT_SEARCHABLE_KEYS, facetKeys: [...DEFAULT_FACET_KEYS, { key: "area" }] } } });
    expect(kbEdges(s)).toEqual(expect.arrayContaining(["file:y.md|file:z.md|kb:dependsOn", "file:y.md|entity:kb:dependsOn|kb:cites"]));
    expect(q(s, "SELECT key, value FROM properties WHERE path='y.md' ORDER BY key").map((r) => `${r.key}=${r.value}`)).toEqual(["area=transport", "docType=doc"]);
    const meta = q(s, "SELECT body, heading FROM chunks WHERE path='y.md' AND chunk_id LIKE '%:meta'");
    expect(meta).toHaveLength(1);
    expect(`${meta[0].heading} ${meta[0].body}`).not.toMatch(/kb:dependsOn|relations/);
  });
});

describe("effective state at emission (D5)", () => {
  it("E28 range is revalidated", async () => {
    const t = tree();
    t.put("docs/a.md", kbDoc({ relations: [rel("kb:about", "kb:Component/bridge")] }));
    const s = newStore();
    const r = await idx(s, t, { sources: rootSrc(t) });
    expect(kbEdges(s).some((e) => e.endsWith("|kb:about"))).toBe(false);
    expect(r.diag.some((l) => /^kb index: rejected kb: item in docs\/a\.md:\d+: kb:about object kb:Component\/bridge is not in range skos:Concept$/.test(l))).toBe(true);
  });

  it("E29 the producer tier is revalidated", async () => {
    const t = tree();
    t.put("docs/a.md", kbDoc({ relations: [rel("kb:anchoredTo", "path:a.ts"), rel("kb:changedBy", "change:x")] }));
    const s = newStore();
    const r = await idx(s, t, { sources: rootSrc(t) });
    expect(kbEdges(s).filter((e) => /\|kb:(anchoredTo|changedBy)$/.test(e))).toEqual([]);
    expect(r.diag.join("\n")).toContain("tier llm not allowed for kb:anchoredTo");
    expect(r.diag.join("\n")).toContain("tier llm not allowed for kb:changedBy");
  });

  it("E30 reserved predicates produce no rows of any kind", async () => {
    const t = tree();
    t.put("docs/a.md", kbDoc({ relations: ["kb:cites", "kb:mentions", "kb:type", "kb:identifiedAs"].map((p) => rel(p, "[[b]]")) }));
    const s = newStore();
    const r = await idx(s, t);
    expect(declRows(s).filter((d) => d.path === "a.md")).toEqual([]);
    expect(r.diag.filter((l) => l.includes("reserved predicate"))).toHaveLength(4);
  });

  it("E31 the eight truth-table rows", async () => {
    const t = tree();
    t.put("docs/f1.md", kbDoc({ relations: [rel("kb:dependsOn", "[[x]]", { status: "rejected" })] })); // 1 rejected
    t.put("docs/f2.md", kbDoc({ relations: [rel("kb:dependsOn", "[[x]]", { status: "proposed" })] })); // 2 staged
    t.put("docs/f3.md", kbDoc({ relations: [rel("kb:about", "kb:Component/bridge")] })); // 3 invalid
    t.put("docs/f4.md", kbDoc({ relations: [rel("schema:isPartOf", "[[x]]")] })); // 4 vocabulary-blocked
    t.put("docs/f5.md", kbDoc({ relations: [rel("kb:dependsOn", "[[x]]")] })); // 5 emitted
    t.put("docs/f6.md", `${L}${kbDoc({ relations: [rel("kb:anchoredTo", "path:a.ts", { source: "deterministic" })] }).replace(/^---\n/, "")}`); // 6 invalid (not a lesson root)
    t.put(".pi/lessons/f7.md", `${L}${kbDoc({ relations: [rel("kb:anchoredTo", "path:a.ts", { source: "deterministic", status: "proposed" })] }).replace(/^---\n/, "")}`); // 7 emitted
    t.put(".pi/lessons/f8.md", `${L}${kbDoc({ relations: [rel("kb:vouchedBy", "path:a.ts", { source: "deterministic" })] }).replace(/^---\n/, "")}`); // 8 vocabulary-blocked
    const s = newStore();
    const r = await idx(s, t, { sources: rootSrc(t) });
    const typed = (f: string) => kbEdges(s).filter((e) => e.startsWith(`file:${f}|`) && !/\|kb:(cites|type)$/.test(e));
    const cites = (f: string) => declRows(s, "kb:cites").filter((d) => d.path === f).length;
    for (const f of ["docs/f1.md", "docs/f2.md", "docs/f3.md", "docs/f4.md", "docs/f6.md", ".pi/lessons/f8.md"]) {
      expect(typed(f), f).toEqual([]);
      expect(cites(f), f).toBeGreaterThan(0);
    }
    expect(typed("docs/f5.md")).toEqual(["file:docs/f5.md|file:x.md|kb:dependsOn"]);
    expect(typed(".pi/lessons/f7.md")).toEqual(["file:.pi/lessons/f7.md|entity:path:a.ts|kb:anchoredTo"]);
    expect(cites("docs/f5.md")).toBeGreaterThan(0);
    expect(cites(".pi/lessons/f7.md")).toBeGreaterThan(0);
    const rej = r.diag.filter((l) => l.startsWith("kb index: rejected kb: item in"));
    expect(rej).toHaveLength(2);
    expect(rej.some((l) => l.includes("docs/f3.md"))).toBe(true);
    expect(rej.some((l) => l.includes("docs/f6.md") && l.includes("deterministic item outside a lesson root"))).toBe(true);
  });

  it("E44 an approved standalone entity is kept by a kb:mentions edge", async () => {
    const t = tree();
    t.put("docs/a.md", kbDoc({ entities: [ent("kb:Component/bridge", "kb:Component")] }));
    const s = newStore();
    await idx(s, t);
    expect(kbEdges(s)).toContain("file:a.md|entity:kb:Component/bridge|kb:mentions");
    expect(graphOf(s).nodes).toContain("entity|kb:Component/bridge|null");
  });

  it("E80 a human item cannot use a deterministic-tier predicate", async () => {
    const t = tree();
    t.put("docs/a.md", kbDoc({ relations: [rel("kb:anchoredTo", "path:a.ts", { source: "human" })] }));
    t.put(".pi/lessons/l.md", `${L}${kbDoc({ relations: [rel("kb:anchoredTo", "path:h.ts", { source: "human" }), rel("kb:anchoredTo", "path:d.ts", { source: "deterministic" })] }).replace(/^---\n/, "")}`);
    const s = newStore();
    const r = await idx(s, t, { sources: rootSrc(t) });
    expect(r.diag.filter((l) => l.includes("tier human not allowed for kb:anchoredTo"))).toHaveLength(2);
    expect(kbEdges(s).filter((e) => e.endsWith("|kb:anchoredTo"))).toEqual(["file:.pi/lessons/l.md|entity:path:d.ts|kb:anchoredTo"]);
  });

  it("R1-B7 lesson-only predicates require the literal <self> subject, not a wikilink", async () => {
    const t = tree();
    const det = { source: "deterministic" as const, subject: "[[other]]" };
    t.put(
      ".pi/lessons/l.md",
      `${L}${kbDoc({ relations: [rel("kb:anchoredTo", "path:a.ts", det), rel("kb:supersedes", "lesson:old", det), rel("kb:decidedIn", "change:x", det), rel("kb:anchoredTo", "path:b.ts", { source: "deterministic", subject: "<self>" })] }).replace(/^---\n/, "")}`,
    );
    const s = newStore();
    const r = await idx(s, t, { sources: rootSrc(t) });
    expect(r.diag.filter((l) => l.includes("subject must be <self>"))).toHaveLength(3);
    expect(kbEdges(s).filter((e) => /\|kb:(anchoredTo|supersedes|decidedIn)$/.test(e))).toEqual(["file:.pi/lessons/l.md|entity:path:b.ts|kb:anchoredTo"]);
  });
});

describe("authorized lessons (D4)", () => {
  const lesson = (items: ReturnType<typeof rel>[], extra = "") => `${L}${extra}${kbDoc({ relations: items }).replace(/^---\n/, "")}`;

  it("E17 a lesson anchor is emitted without review; E18 symbol anchors are file-qualified", async () => {
    const t = tree();
    t.put(".pi/lessons/l1.md", lesson([rel("kb:anchoredTo", "path:packages/kb/src/indexer.ts", { source: "deterministic", status: "proposed" }), rel("kb:anchoredTo", "symbol:packages/kb/src/frontmatter.ts#parseFrontmatter", { source: "deterministic" })]));
    const s = newStore();
    await idx(s, t, { sources: [{ root: "lessons", dir: t.abs(".pi/lessons") }] });
    expect(kbEdges(s)).toEqual(
      expect.arrayContaining(["file:l1.md|entity:path:packages/kb/src/indexer.ts|kb:anchoredTo", "file:l1.md|entity:symbol:packages/kb/src/frontmatter.ts#parseFrontmatter|kb:anchoredTo"]),
    );
    expect(graphOf(s).nodes).toContain("entity|path:packages/kb/src/indexer.ts|null");
    // no review queue is ever written by indexing
    expect(existsSync(projectQueuePath(t.root))).toBe(false);
  });

  it("E19 kb:about is not deterministic; E20 a rejected deterministic item is inert", async () => {
    const t = tree();
    t.put(".pi/lessons/l.md", lesson([rel("kb:about", "skos:Concept/transport", { source: "deterministic" }), rel("kb:anchoredTo", "path:a.ts", { source: "deterministic", status: "rejected" })]));
    const s = newStore();
    const r = await idx(s, t, { sources: [{ root: "lessons", dir: t.abs(".pi/lessons") }] });
    expect(kbEdges(s).filter((e) => /\|kb:(about|anchoredTo)$/.test(e))).toEqual([]);
    expect(r.diag.some((l) => /^kb index: rejected kb: item in l\.md:\d+: tier deterministic not allowed for kb:about$/.test(l))).toBe(true);
    expect(declRows(s, "kb:cites").map((d) => d.dst_name)).toContain("kb:anchoredTo");
  });

  it("E51 nested source layouts agree on the anchor edge", async () => {
    const t = tree();
    t.put(".pi/lessons/l1.md", lesson([rel("kb:anchoredTo", "path:packages/kb/src/indexer.ts", { source: "deterministic" })]));
    const a = newStore();
    await idx(a, t, { sources: rootSrc(t) });
    const b = newStore();
    await idx(b, t, { sources: [{ root: "lessons", dir: t.abs(".pi/lessons") }] });
    const tail = (st: typeof a) => kbEdges(st).filter((e) => e.endsWith("|kb:anchoredTo")).map((e) => e.split("|").slice(1).join("|"));
    expect(tail(a)).toEqual(["entity:path:packages/kb/src/indexer.ts|kb:anchoredTo"]);
    expect(tail(b)).toEqual(tail(a));
  });

  it("E52 an ordinary doc claiming to be a lesson is refused", async () => {
    const t = tree();
    t.put("docs/guide.md", lesson([rel("kb:anchoredTo", "path:a.ts", { source: "deterministic" })]));
    const s = newStore();
    const r = await idx(s, t, { sources: rootSrc(t) });
    expect(kbEdges(s).some((e) => e.endsWith("|kb:anchoredTo"))).toBe(false);
    expect(r.diag.some((l) => /^kb index: rejected kb: item in docs\/guide\.md:\d+: deterministic item outside a lesson root$/.test(l))).toBe(true);
  });

  it("E53 a remote source cannot carry lessons", async () => {
    const t = tree();
    t.put(".pi/lessons/l9.md", lesson([rel("kb:anchoredTo", "path:a.ts", { source: "deterministic" })]));
    const s = newStore();
    const r = await idx(s, t, { sources: [{ root: "remote", dir: t.abs(".pi/lessons"), kind: "git" }] });
    expect(kbEdges(s).some((e) => e.endsWith("|kb:anchoredTo"))).toBe(false);
    expect(r.diag.join("\n")).toContain("deterministic item outside a lesson root");
  });

  it("E54 a global lesson cannot anchor to a project path", async () => {
    const t = tree();
    const home = mkTree("kb-home-");
    trees.push(home);
    home.put(".pi/agent/lessons/g1.md", lesson([rel("kb:anchoredTo", "path:src/a.ts", { source: "deterministic" })]));
    const prev = process.env.HOME;
    process.env.HOME = home.root;
    try {
      const s = newStore();
      const r = await idx(s, t, { sources: [{ root: "g", dir: home.abs(".pi/agent/lessons") }] });
      expect(kbEdges(s).some((e) => e.endsWith("|kb:anchoredTo"))).toBe(false);
      expect(r.diag.join("\n")).toContain("path: object in a global lesson");
    } finally {
      if (prev === undefined) delete process.env.HOME;
      else process.env.HOME = prev;
    }
  });

  it("E55 non-lesson subjects follow the closed rules", async () => {
    const t = tree();
    t.put(".pi/lessons/l.md", lesson([rel("kb:fixes", "cmd:pnpm install", { subject: "err:ENOENT open", source: "deterministic" }), rel("kb:anchoredTo", "path:a.ts", { subject: "err:ENOENT open", source: "deterministic" })]));
    const s = newStore();
    const r = await idx(s, t, { sources: rootSrc(t) });
    expect(kbEdges(s)).toContain("entity:err:ENOENT open|entity:cmd:pnpm install|kb:fixes");
    expect(kbEdges(s).some((e) => e.endsWith("|kb:anchoredTo"))).toBe(false);
    expect(r.diag.join("\n")).toContain("subject must be <self>");
  });

  it("E56 change ids join Tier-1a and lessons into one node", async () => {
    const t = tree();
    t.put(".pi/lessons/l.md", lesson([rel("kb:decidedIn", "change:add-x", { source: "deterministic" })]));
    t.put("docs/a.md", "# A\n\nSee change: add-x.\n");
    const s = newStore();
    await idx(s, t, { sources: rootSrc(t) });
    expect(graphOf(s).nodes.filter((n) => n.startsWith("entity|change:add-x|"))).toEqual(["entity|change:add-x|null"]);
    const inbound = kbEdges(s).filter((e) => e.includes("|entity:change:add-x|"));
    expect(inbound.sort()).toEqual(["file:.pi/lessons/l.md|entity:change:add-x|kb:decidedIn", "file:docs/a.md|entity:change:add-x|kb:changedBy"]);
  });

  it("E57 supersession joins lesson files", async () => {
    const t = tree();
    t.put(".pi/lessons/l1.md", lesson([rel("kb:anchoredTo", "path:a.ts", { source: "deterministic" })], "id: l1\n"));
    t.put(".pi/lessons/l2.md", lesson([rel("kb:supersedes", "lesson:l1", { source: "deterministic" })], "id: l2\n"));
    const s = newStore();
    await idx(s, t, { sources: [{ root: "lessons", dir: t.abs(".pi/lessons") }] });
    expect(kbEdges(s)).toEqual(expect.arrayContaining(["file:l1.md|entity:lesson:l1|kb:identifiedAs", "file:l2.md|entity:lesson:l1|kb:supersedes", "file:l2.md|entity:lesson:l2|kb:identifiedAs"]));
  });
});

describe("Tier-1a (D4)", () => {
  it("E46 spec-only addition and deletion equal a fresh index", async () => {
    const t = tree();
    t.put("openspec/changes/add-x/proposal.md", "# P\n\n### New Capabilities\n- `foo` — the foo thing\n");
    const s = newStore();
    const src = [{ root: "p", dir: t.root }];
    await idx(s, t, { sources: src });
    expect(kbEdges(s)).toEqual(["entity:change:add-x|entity:kb:Capability/foo|kb:realizes"]);
    t.put("openspec/changes/add-x/specs/bar/spec.md", "# bar spec\n\nText.\n");
    await idx(s, t, { sources: src });
    const fresh1 = newStore();
    await idx(fresh1, t, { sources: src });
    expect(kbEdges(s)).toEqual(["entity:change:add-x|entity:kb:Capability/bar|kb:realizes", "entity:change:add-x|entity:kb:Capability/foo|kb:realizes"]);
    expect(graphOf(s)).toEqual(graphOf(fresh1));
    t.rm("openspec/changes/add-x/specs/bar/spec.md");
    await idx(s, t, { sources: src });
    const fresh2 = newStore();
    await idx(fresh2, t, { sources: src });
    expect(kbEdges(s)).toEqual(["entity:change:add-x|entity:kb:Capability/foo|kb:realizes"]);
    expect(graphOf(s)).toEqual(graphOf(fresh2));
  });

  it("E47 partOf comes from the repo-relative path even for a nested source", async () => {
    const t = tree();
    t.put("packages/kb/src/AGENTS.md", "# kb src\n\nRows.\n");
    const s = newStore();
    await idx(s, t, { sources: [{ root: "kbpkg", dir: t.abs("packages/kb") }] });
    expect(kbEdges(s)).toContain("file:src/AGENTS.md|entity:kb:Package/kb|kb:partOf");
  });

  it("E48 an archived change id is canonical (date prefix stripped)", async () => {
    const t = tree();
    t.put("openspec/changes/archive/2026-10-11-add-x/specs/foo/spec.md", "# foo\n\nText.\n");
    const s = newStore();
    await idx(s, t, { sources: rootSrc(t) });
    expect(kbEdges(s)).toEqual(["entity:change:add-x|entity:kb:Capability/foo|kb:realizes"]);
    expect(graphOf(s).nodes.some((n) => n.includes("2026-10-11-add-x|null"))).toBe(false);
  });

  it("E78 a remote source mints no Tier-1a edge", async () => {
    const t = tree();
    t.put("remote/packages/kb/x.md", "# X\n\nSee change: add-x.\n");
    t.put("remote/openspec/changes/add-x/proposal.md", "# P\n\n### New Capabilities\n- `foo` — text\n");
    const s = newStore();
    await idx(s, t, { sources: [{ root: "remote", dir: t.abs("remote"), kind: "git" }] });
    expect(kbEdges(s)).toEqual([]);
    expect(graphOf(s).nodes.some((n) => n.startsWith("entity|"))).toBe(false);
    expect(q(s, "SELECT count(DISTINCT path) n FROM chunks WHERE root='remote'")[0].n).toBe(2);
  });
});

describe("OKF top-level type (§9.4, D3)", () => {
  it("E50 type values map to entity nodes and never collide with a same-named file node", async () => {
    const mk = async (order: "file-first" | "docs-first") => {
      const t = tree();
      t.put("docs/a.md", "---\ntype: kb:Component\n---\n# A\n");
      t.put("docs/b.md", "---\ntype: How To\n---\n# B\n");
      t.put("docs/c.md", "---\ntype: guide\n---\n# C\n");
      const s = newStore();
      if (order === "file-first") s.addNode({ type: "file", name: "okf:guide", path: "okf:guide" });
      await idx(s, t);
      if (order === "docs-first") s.addNode({ type: "file", name: "okf:guide", path: "okf:guide" });
      return s;
    };
    const one = await mk("file-first");
    const two = await mk("docs-first");
    for (const s of [one, two]) {
      expect(kbEdges(s)).toEqual(["file:a.md|entity:kb:Component|kb:type", "file:b.md|entity:okf:How%20To|kb:type", "file:c.md|entity:okf:guide|kb:type"]);
      expect(graphOf(s).edges.some((e) => e.includes("|file:okf:guide|"))).toBe(false);
    }
  });
});

describe("seeded ontology (E21)", () => {
  it("E21 tiers, lesson type and event types", () => {
    const { terms } = loadOntology();
    const tier = (p: string) => terms.predicates[p].source;
    for (const p of ["kb:anchoredTo", "kb:fixes", "kb:decidedIn", "kb:replacedBy"]) expect(tier(p)).toEqual(["deterministic:lesson"]);
    expect(tier("kb:supersedes")).toEqual(["deterministic:lesson", "llm"]);
    expect(tier("kb:about")).toEqual(["llm"]);
    expect(terms.types).toEqual(expect.arrayContaining(["kb:Lesson", "kb:Path", "kb:Symbol", "kb:Command", "kb:Error", "kb:NpmPackage", "kb:EnvVar", "kb:Session", "skos:Concept", "schema:Person", "schema:SoftwareSourceCode"]));
    expect(terms.aliases["part of"]).toBeUndefined();
    // a vendored-term change changes the hash (merge is the single source of the snapshot)
    const a = loadOntology().hash;
    const b = loadOntology({ path: join(mkdirOnce(), "o.json") }).hash;
    expect(a).toBe(b); // absent project file → the shipped default
  });
});

function mkdirOnce(): string {
  const t = mkTree("kb-onto-");
  trees.push(t);
  mkdirSync(t.root, { recursive: true });
  writeFileSync(join(t.root, "unused"), "");
  return t.root;
}
