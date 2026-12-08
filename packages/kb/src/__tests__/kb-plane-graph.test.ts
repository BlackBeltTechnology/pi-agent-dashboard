// Typed endpoints, path-less entities and per-file declaration ownership; schema upgrade (v4 → v5).
// See change: add-kb-semantic-annotation-plane (test-plan E12-E16, E40-E43, E45, E79, X5; design §10 D3, D7).
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runIndexAtomic } from "../index-run.js";
import { KbIndexAborted } from "../indexer.js";
import { ontologyOf as _o, declRows, ent, graphOf, idx, kbDoc, kbEdges, mkTree, newStore, q, rel, type Tree } from "./helpers/kb-plane.js";

void _o;
const trees: Tree[] = [];
const tree = (): Tree => {
  const t = mkTree();
  trees.push(t);
  return t;
};
afterEach(() => {
  for (const t of trees.splice(0)) t.dispose();
});
const about = (concept: string) => kbDoc({ relations: [rel("kb:about", concept)] });
const broader = () => kbDoc({ relations: [rel("skos:broader", "skos:Concept/transport", { subject: "skos:Concept/reconnection" })] });

describe("entity lifetime (D3)", () => {
  it("E12 the entity survives deletion of its first citer (path NULL) and equals a first index", async () => {
    const t = tree();
    t.put("docs/a.md", about("skos:Concept/reconnection"));
    t.put("docs/b.md", about("skos:Concept/reconnection"));
    const s = newStore();
    await idx(s, t);
    t.rm("docs/a.md");
    await idx(s, t);
    expect(graphOf(s).nodes).toContain("entity|skos:Concept/reconnection|null");
    expect(kbEdges(s)).toContain("file:b.md|entity:skos:Concept/reconnection|kb:cites".replace("kb:cites", "kb:about"));
    const fresh = newStore();
    await idx(fresh, t);
    expect(graphOf(s)).toEqual(graphOf(fresh));
  });

  it("E13 the last citer's deletion collects the entity", async () => {
    const t = tree();
    t.put("docs/b.md", about("skos:Concept/reconnection"));
    const s = newStore();
    await idx(s, t);
    expect(graphOf(s).nodes.some((n) => n.includes("skos:Concept/reconnection"))).toBe(true);
    t.rm("docs/b.md");
    await idx(s, t);
    expect(graphOf(s).nodes.some((n) => n.includes("skos:Concept/reconnection"))).toBe(false);
  });

  it("E14 a shared entity→entity edge is owned by every declarer", async () => {
    const t = tree();
    t.put("docs/a.md", broader());
    t.put("docs/b.md", broader());
    const s = newStore();
    await idx(s, t);
    const edge = "entity:skos:Concept/reconnection|entity:skos:Concept/transport|skos:broader";
    expect(kbEdges(s)).toContain(edge);
    t.rm("docs/a.md");
    await idx(s, t);
    expect(kbEdges(s)).toContain(edge);
    expect(declRows(s, "skos:broader")).toHaveLength(1);
    t.rm("docs/b.md");
    await idx(s, t);
    expect(kbEdges(s)).not.toContain(edge);
    expect(declRows(s)).toEqual([]);
    expect(graphOf(s).nodes.some((n) => n.startsWith("entity|"))).toBe(false);
  });

  it("E15 processing order does not change the graph", async () => {
    const docs: Record<string, string> = {
      "a.md": kbDoc({ entities: [ent("kb:Package/kb", "kb:Package")], relations: [rel("kb:about", "skos:Concept/transport"), rel("skos:broader", "skos:Concept/transport", { subject: "skos:Concept/reconnection" })] }),
      "b.md": kbDoc({ relations: [rel("kb:about", "skos:Concept/transport"), rel("skos:broader", "skos:Concept/transport", { subject: "skos:Concept/reconnection" }), rel("kb:feeds", "[[c]]", { subject: "kb:Package/kb" })] }),
      "c.md": kbDoc({ entities: [ent("kb:Package/kb", "kb:Package")], relations: [rel("kb:about", "skos:Concept/transport")] }),
    };
    const perms = [["a", "b", "c"], ["a", "c", "b"], ["b", "a", "c"], ["b", "c", "a"], ["c", "a", "b"], ["c", "b", "a"]];
    const graphs: Array<ReturnType<typeof graphOf>> = [];
    for (const perm of perms) {
      const t = tree();
      const s = newStore();
      const order: string[] = [];
      const wrapped = new Proxy(s, {
        get(target, key) {
          if (key === "addNode") return (n: { type: string; name: string; path: string | null }) => {
            if (n.type === "file" && n.path) order.push(n.name);
            return target.addNode(n as never);
          };
          const v = (target as unknown as Record<string | symbol, unknown>)[key];
          return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(target) : v;
        },
      });
      for (const name of perm) {
        t.put(`docs/${name}.md`, docs[`${name}.md`]);
        await idx(wrapped as never, t);
      }
      expect(order).toEqual(perm.map((n) => `${n}.md`));
      graphs.push(graphOf(s));
    }
    const t = tree();
    for (const [n, c] of Object.entries(docs)) t.put(`docs/${n}`, c);
    const fresh = newStore();
    await idx(fresh, t);
    for (const g of graphs) expect(g).toEqual(graphOf(fresh));
    expect(kbEdges(fresh)).toEqual(expect.arrayContaining(["entity:kb:Package/kb|file:c.md|kb:feeds"]));
  });

  it("E40 an entity→file edge goes with its declarer", async () => {
    const t = tree();
    t.put("docs/a.md", kbDoc({ relations: [rel("kb:dependsOn", "[[b]]", { subject: "kb:Component/bridge" })] }));
    t.put("docs/b.md", "# B\n\nPlain.\n");
    const s = newStore();
    await idx(s, t);
    expect(kbEdges(s)).toContain("entity:kb:Component/bridge|file:b.md|kb:dependsOn");
    t.rm("docs/a.md");
    await idx(s, t);
    expect(kbEdges(s).some((e) => e.endsWith("|kb:dependsOn"))).toBe(false);
    const fresh = newStore();
    await idx(fresh, t);
    expect(graphOf(s)).toEqual(graphOf(fresh));
  });

  it("E41 two declarers, either deletion order", async () => {
    for (const first of ["a", "b"]) {
      const second = first === "a" ? "b" : "a";
      const t = tree();
      const doc = kbDoc({ relations: [rel("kb:dependsOn", "[[c]]", { subject: "kb:Component/bridge" })] });
      t.put("docs/a.md", doc);
      t.put("docs/b.md", doc);
      const s = newStore();
      await idx(s, t);
      t.rm(`docs/${first}.md`);
      await idx(s, t);
      expect(kbEdges(s)).toContain("entity:kb:Component/bridge|file:c.md|kb:dependsOn");
      expect(declRows(s, "kb:dependsOn")).toHaveLength(1);
      t.rm(`docs/${second}.md`);
      await idx(s, t);
      expect(kbEdges(s).some((e) => e.endsWith("|kb:dependsOn"))).toBe(false);
    }
  });

  it("E42 the same name in different node kinds stays distinct, in either insertion order", async () => {
    const fileDoc = (t: Tree) => t.put("docs/kb:Component/a.md", "# A\n\nA file whose source-relative name equals an entity id.\n");
    const declDoc = (t: Tree) => t.put("docs/d.md", kbDoc({ relations: [rel("kb:dependsOn", "kb:Component/a.md")] }));
    const results: Array<ReturnType<typeof graphOf>> = [];
    for (const order of ["file-first", "decl-first"]) {
      const t = tree();
      const s = newStore();
      if (order === "file-first") {
        fileDoc(t);
        await idx(s, t);
        declDoc(t);
        await idx(s, t);
      } else {
        declDoc(t);
        await idx(s, t);
        fileDoc(t);
        await idx(s, t);
      }
      const g = graphOf(s);
      expect(g.edges).toContain("file:d.md|entity:kb:Component/a.md|kb:dependsOn");
      expect(g.edges.some((e) => e.includes("|file:kb:Component/a.md|kb:dependsOn"))).toBe(false);
      expect(g.nodes).toEqual(expect.arrayContaining(["file|kb:Component/a.md|kb:Component/a.md", "entity|kb:Component/a.md|null"]));
      results.push(g);
    }
    expect(results[0]).toEqual(results[1]);
  });

  it("E43 dropRoot prunes the root's declarations and collects its entities", async () => {
    const t = tree();
    t.put("extra/x.md", broader().replace("skos:Concept/reconnection", "skos:Concept/a").replace("skos:Concept/transport", "skos:Concept/b"));
    const s = newStore();
    await idx(s, t, { sources: [{ root: "extra", dir: t.abs("extra") }] });
    expect(kbEdges(s)).toContain("entity:skos:Concept/a|entity:skos:Concept/b|skos:broader");
    s.reconcileChunkMap();
    s.dropRoot("extra");
    expect(declRows(s).filter((d) => d.root === "extra")).toEqual([]);
    expect(kbEdges(s).some((e) => e.endsWith("|skos:broader"))).toBe(false);
    expect(graphOf(s).nodes.some((n) => n.includes("skos:Concept/"))).toBe(false);
  });

  it("E45 re-chunking one declarer keeps the other declarer's edge", async () => {
    const t = tree();
    const doc = kbDoc({ relations: [rel("kb:dependsOn", "[[c]]", { subject: "kb:Component/x" })] });
    t.put("docs/a.md", doc);
    t.put("docs/b.md", doc);
    const s = newStore();
    await idx(s, t);
    t.put("docs/a.md", "# A\n\nNo relation any more.\n");
    await idx(s, t);
    expect(kbEdges(s)).toContain("entity:kb:Component/x|file:c.md|kb:dependsOn");
    const d = declRows(s, "kb:dependsOn");
    expect(d).toHaveLength(1);
    expect(d[0].path).toBe("b.md");
  });

  it("E79 declarations hold typed (type, name) keys, not rowids", async () => {
    const t = tree();
    t.put("docs/a.md", kbDoc({ relations: [rel("kb:dependsOn", "[[c]]", { subject: "kb:Component/x" })] }));
    t.put("docs/c.md", "# C\n\nPlain.\n");
    const s = newStore();
    await idx(s, t);
    const d = declRows(s, "kb:dependsOn")[0];
    expect([d.src_type, d.src_name, d.dst_type, d.dst_name]).toEqual(["entity", "kb:Component/x", "file", "c.md"]);
    const before = Number(q(s, "SELECT id FROM nodes WHERE type='file' AND name='c.md'")[0].id);
    // c.md is deleted and recreated while a.md still points at it: its node id may change, the decl still matches
    t.rm("docs/c.md");
    await idx(s, t);
    t.put("docs/c.md", "# C\n\nRecreated.\n");
    await idx(s, t);
    expect(Number(q(s, "SELECT count(*) n FROM nodes WHERE type='file' AND name='c.md'")[0].n)).toBe(1);
    void before;
    expect(declRows(s, "kb:dependsOn")[0].dst_name).toBe("c.md");
    // promotion targets are read from graph_decls alone: with `nodes` emptied the query still answers
    const keep = q(s, "SELECT * FROM nodes");
    s.immediate((db) => db.exec("DELETE FROM nodes"));
    expect(s.declTargets("kb:dependsOn")).toEqual([{ root: "docs", path: "a.md" }]);
    s.immediate((db) => {
      for (const n of keep) db.prepare("INSERT INTO nodes(id,type,name,path) VALUES(?,?,?,?)").run(n.id, n.type, n.name, n.path);
    });
    s.deleteByPath("docs", "a.md");
    expect(kbEdges(s).some((e) => e.endsWith("|kb:dependsOn"))).toBe(false);
    expect(declRows(s)).toEqual([]);
  });
});

describe("schema upgrade (D7)", () => {
  /** Rewind a freshly built db to look like the previous engine's: no graph_decls, user_version 4, `4:` gates. */
  function rewindToV4(dbPath: string): void {
    const s = newStore(dbPath);
    s.immediate((db) => {
      db.exec("DROP TABLE IF EXISTS graph_decls");
      db.exec("UPDATE kb_meta SET v = '4:' || substr(v, 3) WHERE k LIKE 'gate:%'");
    });
    s.setUserVersion(4);
    s.close();
  }
  const sources = (t: Tree) => [{ id: "docs", dir: t.abs("docs") }];
  const base = (t: Tree, extra: Record<string, unknown> = {}) => ({ sources: sources(t), indexOpts: { cwd: t.root, diagnostics: () => {}, ...extra }, gate: { frontmatter: { searchableKeys: ["title"], facetKeys: [] } } });

  it("E16 the first gated pass over a v4 store re-chunks once and equals a first index", async () => {
    const t = tree();
    t.put("docs/a.md", about("skos:Concept/transport"));
    t.put("docs/b.md", about("skos:Concept/transport"));
    const db = join(t.root, "kb", "index.db");
    mkdirSync(join(t.root, "kb"), { recursive: true });
    await runIndexAtomic({ dbPath: db, ...base(t) });
    const control = join(t.root, "kb", "control.db");
    await runIndexAtomic({ dbPath: control, ...base(t) });
    rewindToV4(db);
    // open with the new engine: the table is created in place, no chunk rowid moves
    const rowids = (p: string) => {
      const s = newStore(p);
      const r = q(s, "SELECT rowid FROM chunks ORDER BY rowid").map((x) => Number(x.rowid));
      s.close();
      return r;
    };
    const before = rowids(db);
    const opened = newStore(db);
    expect(q(opened, "SELECT name FROM sqlite_master WHERE name='graph_decls'")).toHaveLength(1);
    opened.close();
    expect(rowids(db)).toEqual(before);
    const p1 = await runIndexAtomic({ dbPath: db, ...base(t) });
    expect(p1.changed).toBe(2);
    const s = newStore(db);
    const c = newStore(control);
    expect(graphOf(s)).toEqual(graphOf(c));
    expect(String(q(s, "SELECT v FROM kb_meta WHERE k='gate:docs'")[0].v).startsWith("5:")).toBe(true);
    s.close();
    c.close();
    const p2 = await runIndexAtomic({ dbPath: db, ...base(t) });
    expect(p2.changed).toBe(0);
    expect(existsSync(db)).toBe(true);
  });

  it("X5 an interrupted upgrade pass leaves the gate unstamped; the next pass heals", async () => {
    const t = tree();
    for (const n of ["a", "b", "c", "d"]) t.put(`docs/${n}.md`, about("skos:Concept/transport"));
    mkdirSync(join(t.root, "kb"), { recursive: true });
    const db = join(t.root, "kb", "index.db");
    const control = join(t.root, "kb", "control.db");
    await runIndexAtomic({ dbPath: db, ...base(t) });
    await runIndexAtomic({ dbPath: control, ...base(t) });
    rewindToV4(db);
    const ac = new AbortController();
    await expect(runIndexAtomic({ dbPath: db, ...base(t, { batchSize: 1, signal: ac.signal, onProgress: () => ac.abort() }) })).rejects.toBeInstanceOf(KbIndexAborted);
    const mid = newStore(db);
    expect(String(q(mid, "SELECT v FROM kb_meta WHERE k='gate:docs'")[0].v).startsWith("5:")).toBe(false);
    mid.close();
    await runIndexAtomic({ dbPath: db, ...base(t) });
    const s = newStore(db);
    const c = newStore(control);
    expect(graphOf(s)).toEqual(graphOf(c));
    expect(String(q(s, "SELECT v FROM kb_meta WHERE k='gate:docs'")[0].v).startsWith("5:")).toBe(true);
  });
});
