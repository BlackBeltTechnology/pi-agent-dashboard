// Vocabulary promotion: targeted, source-qualified, checkpointed re-index; resume, serialization, abort, gates.
// See change: add-kb-semantic-annotation-plane (test-plan E9-E11, E27, E32-E39, E67, E76, X2-X4, X6; design §10 D2).
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { indexOptionsFromConfig, loadConfig, type ResolvedConfig } from "../config.js";
import { setRunningEngineForTest, sourceIsSeedable, stampSource } from "../index-gate.js";
import { removeKbIndex } from "../index-run.js";
import { indexSource, KbIndexAborted, reindexSelected } from "../indexer.js";
import { KbPromotionInProgress, loadOntology, PROMOTE_KEY, readCheckpoint } from "../ontology.js";
import { promoteTerm, rejectTerm, resumePendingPromotion } from "../ontology-promote.js";
import { enqueueUnknown, projectQueuePath, readOntologyForEdit, readQueue, writeOntologyCas } from "../ontology-store.js";
import { SqliteFtsStore } from "../sqlite-store.js";
import { buildIndex, chunkRowids, declRows, graphOf, isolateHome, kbDoc, kbEdges, mkProject, mkTree, newStore, ontologyOf, q, rel, rewindToV4, srcsOf, type Tree } from "./helpers/kb-plane.js";

/** Mirrors ontology-store's lock location: OS temp dir, keyed by the canonical kb-ontology dir. */
const lockOf = (dir: string) => join(tmpdir(), `kb-ontology-${createHash("sha256").update(realpathSync(dir)).digest("hex").slice(0, 24)}.lock`);

const trees: Tree[] = [];
let restoreHome: () => void;
beforeEach(() => {
  restoreHome = isolateHome();
});
afterEach(() => {
  restoreHome();
  for (const t of trees.splice(0)) t.dispose();
});
const tree = (): Tree => {
  const t = mkTree();
  trees.push(t);
  return t;
};
const isPartOf = (target: string, status = "approved") => kbDoc({ relations: [rel("schema:isPartOf", target, { status })] });
const queue = (cfg: ResolvedConfig, curie: string, file = "docs/a.md", kind: "predicate" | "type" = "predicate") => enqueueUnknown(projectQueuePath(cfg.cwd), curie, kind, file);
const openDb = (cfg: ResolvedConfig) => new SqliteFtsStore(cfg.dbAbsPath);
const snapshot = (cfg: ResolvedConfig) => {
  const s = openDb(cfg);
  const out = {
    chunks: q(s, "SELECT root, path, rowid FROM chunks ORDER BY rowid").map((r) => `${r.root}|${r.path}|${r.rowid}`),
    files: q(s, "SELECT root, path, mtime_ms, sha256 FROM files ORDER BY root, path").map((r) => `${r.root}|${r.path}|${r.mtime_ms}|${r.sha256}`),
    props: q(s, "SELECT root, path, key, value FROM properties ORDER BY root, path, key, value").map((r) => `${r.root}|${r.path}|${r.key}|${r.value}`),
    graph: graphOf(s),
    meta: q(s, "SELECT k, v FROM kb_meta ORDER BY k").map((r) => `${r.k}=${r.v}`),
  };
  s.close();
  return out;
};
/** A first index of the same tree under the CURRENT on-disk ontology, into a fresh db. */
async function firstIndexGraph(t: Tree, sources: string[] = ["docs"]) {
  const cfg = loadConfig(t.root);
  const fresh = join(t.root, "fresh", "index.db");
  const { runIndexAtomic } = await import("../index-run.js");
  const { indexOptionsFromConfig } = await import("../config.js");
  await runIndexAtomic({ dbPath: fresh, sources: cfg.resolvedSources.filter((s) => sources.includes(s.id)).map((s) => ({ id: s.id, dir: s.dir })), indexOpts: indexOptionsFromConfig(cfg, { diagnostics: () => {} }), gate: cfg });
  const s = newStore(fresh);
  const g = graphOf(s);
  s.close();
  return g;
}
const checkpointOf = (cfg: ResolvedConfig) => {
  const s = openDb(cfg);
  const cp = readCheckpoint(s);
  s.close();
  return cp;
};

describe("promote (D2)", () => {
  it("E9 re-indexes only the files that cite the term and equals a first index under the new ontology", async () => {
    const t = tree();
    t.put("docs/a.md", isPartOf("[[p]]"));
    t.put("docs/b.md", isPartOf("[[q]]"));
    t.put("docs/c.md", "# C\n\nNo kb block here.\n");
    const cfg = mkProject(t);
    queue(cfg, "schema:isPartOf");
    await buildIndex(cfg);
    expect(kbEdges(openDb(cfg)).some((e) => e.endsWith("|schema:isPartOf"))).toBe(false);
    const before = snapshot(cfg);
    const out = await promoteTerm(cfg, "schema:isPartOf", srcsOf(cfg));
    expect(out).toBe("promoted schema:isPartOf: re-indexed 2 file(s)");
    const after = snapshot(cfg);
    expect(after.graph.edges).toEqual(expect.arrayContaining(["file:a.md|file:p.md|schema:isPartOf", "file:b.md|file:q.md|schema:isPartOf"]));
    const rows = (s: typeof before, path: string) => s.chunks.filter((r) => r.includes(`|${path}|`));
    expect(rows(after, "c.md")).toEqual(rows(before, "c.md"));
    expect(after.files.filter((f) => f.includes("|c.md|"))).toEqual(before.files.filter((f) => f.includes("|c.md|")));
    expect(after.props.filter((f) => f.includes("|c.md|"))).toEqual(before.props.filter((f) => f.includes("|c.md|")));
    expect(rows(after, "a.md")).not.toEqual(rows(before, "a.md"));
    expect(after.graph).toEqual(await firstIndexGraph(t));
    expect(loadOntology({ path: cfg.ontologyPathAbs }).terms.version).toBe("2025.2");
    expect(readQueue(projectQueuePath(cfg.cwd))).toEqual([]);
    expect(checkpointOf(cfg)).toBeNull();
  });

  it("E10 without a database it edits ontology + queue only and creates no index", async () => {
    const t = tree();
    t.put("docs/a.md", isPartOf("[[p]]"));
    const cfg = mkProject(t);
    queue(cfg, "schema:isPartOf");
    const out = await promoteTerm(cfg, "schema:isPartOf", srcsOf(cfg));
    expect(out).toBe("promoted schema:isPartOf: no index; re-indexed 0 file(s)");
    expect(loadOntology({ path: cfg.ontologyPathAbs }).terms.predicates["schema:isPartOf"]).toBeDefined();
    expect(loadOntology({ path: cfg.ontologyPathAbs }).terms.version).toBe("2025.2");
    expect(readQueue(projectQueuePath(cfg.cwd))).toEqual([]);
    expect(existsSync(cfg.dbAbsPath)).toBe(false);
    expect(readdirSync(join(t.root, ".pi/dashboard")).some((n) => n.includes(".tmp-") || n === "kb")).toBe(false);
  });

  it("E11 reject stop-lists the term and re-indexes nothing", async () => {
    const t = tree();
    t.put("docs/a.md", isPartOf("[[p]]"));
    t.put("docs/b.md", isPartOf("[[q]]"));
    const cfg = mkProject(t);
    queue(cfg, "schema:isPartOf");
    await buildIndex(cfg);
    const before = snapshot(cfg);
    const out = await rejectTerm(cfg, "schema:isPartOf", srcsOf(cfg));
    expect(out).toBe("rejected schema:isPartOf: stop-listed");
    const after = snapshot(cfg);
    expect(after.chunks).toEqual(before.chunks);
    expect(after.files).toEqual(before.files);
    expect(after.graph).toEqual(before.graph);
    expect(loadOntology({ path: cfg.ontologyPathAbs }).terms.stopList).toEqual(["schema:isPartOf"]);
    // gates were restamped: the next normal pass changes nothing
    const again = await buildIndex(loadConfig(t.root));
    expect(again.changed).toBe(0);
  });

  it("E27 promotion unblocks only the approved item and never touches markdown", async () => {
    const t = tree();
    const doc = kbDoc({ relations: [rel("schema:isPartOf", "[[p]]"), rel("schema:isPartOf", "[[q]]", { status: "proposed" }), rel("schema:isPartOf", "[[r]]", { status: "rejected" })] });
    t.put("docs/a.md", doc);
    const cfg = mkProject(t);
    queue(cfg, "schema:isPartOf");
    await buildIndex(cfg);
    await promoteTerm(cfg, "schema:isPartOf", srcsOf(cfg));
    const edges = kbEdges(openDb(cfg)).filter((e) => e.endsWith("|schema:isPartOf"));
    expect(edges).toEqual(["file:a.md|file:p.md|schema:isPartOf"]);
    expect(readFileSync(t.abs("docs/a.md"), "utf8")).toBe(doc);
  });

  it("E32 promotion is source-qualified", async () => {
    const t = tree();
    t.put("docs/x.md", isPartOf("[[p]]"));
    t.put("extra/x.md", "# X\n\nSame relative path, no block.\n");
    const cfg = mkProject(t, { sources: ["docs", "extra"] });
    queue(cfg, "schema:isPartOf", "docs/x.md");
    await buildIndex(cfg);
    const before = snapshot(cfg);
    const out = await promoteTerm(cfg, "schema:isPartOf", srcsOf(cfg));
    expect(out).toBe("promoted schema:isPartOf: re-indexed 1 file(s)");
    const after = snapshot(cfg);
    const of = (s: typeof before, root: string) => s.chunks.filter((r) => r.startsWith(`${root}|x.md|`));
    expect(of(after, "docs")).not.toEqual(of(before, "docs"));
    expect(of(after, "extra")).toEqual(of(before, "extra"));
    expect(after.props.filter((p) => p.startsWith("extra|"))).toEqual(before.props.filter((p) => p.startsWith("extra|")));
    expect(after.files.filter((f) => f.startsWith("extra|"))).toEqual(before.files.filter((f) => f.startsWith("extra|")));
  });

  it("E76 endpoint types are cited, so promoting a type finds the file", async () => {
    const t = tree();
    t.put("docs/a.md", kbDoc({ relations: [rel("kb:about", "kb:Widget/x")] }));
    const cfg = mkProject(t);
    await buildIndex(cfg);
    const s = openDb(cfg);
    expect(declRows(s, "kb:cites").map((d) => d.dst_name).sort()).toEqual(["kb:Widget", "kb:about"]);
    s.close();
    expect(await promoteTerm(cfg, "kb:Widget", srcsOf(cfg))).toBe("promoted kb:Widget: re-indexed 1 file(s)");
    expect(loadOntology({ path: cfg.ontologyPathAbs }).terms.types).toContain("kb:Widget");
  });

  it("E39 a store behind the engine only gets ontology + queue updated", async () => {
    const t = tree();
    t.put("docs/a.md", isPartOf("[[p]]"));
    const cfg = mkProject(t);
    queue(cfg, "schema:isPartOf");
    await buildIndex(cfg);
    rewindToV4(cfg.dbAbsPath);
    const rowids = () => {
      const s = openDb(cfg);
      const r = q(s, "SELECT rowid FROM chunks ORDER BY rowid").map((x) => Number(x.rowid));
      s.close();
      return r;
    };
    const before = rowids();
    const out = await promoteTerm(cfg, "schema:isPartOf", srcsOf(cfg));
    expect(out).toBe("promoted schema:isPartOf: index rebuild pending; re-indexed 0 file(s)");
    expect(rowids()).toEqual(before);
    const s = openDb(cfg);
    expect(q(s, "SELECT name FROM sqlite_master WHERE name='graph_decls'")).toHaveLength(0);
    s.close();
    expect(loadOntology({ path: cfg.ontologyPathAbs }).terms.predicates["schema:isPartOf"]).toBeDefined();
    expect(readQueue(projectQueuePath(cfg.cwd))).toEqual([]);
  });
});

describe("selected re-index (D2)", () => {
  const files = (t: Tree) => {
    t.put("docs/a.md", "# A\n\nAlpha body text.\n");
    t.put("docs/c.md", "# C\n\nCharlie body text.\n");
  };
  it("E33 re-chunks the target, keeps the bystander, runs no deletion sweep", async () => {
    const t = tree();
    files(t);
    const s = newStore();
    const src = { root: "docs", dir: t.abs("docs") };
    await indexSource(s, src, { cwd: t.root });
    const a0 = chunkRowids(s, "docs", "a.md");
    const c0 = chunkRowids(s, "docs", "c.md");
    const props0 = q(s, "SELECT * FROM properties WHERE path='c.md'");
    t.rm("docs/c.md"); // a walk would delete c.md's rows; a selected pass must not
    const st = await reindexSelected(s, src, ["a.md"], { cwd: t.root });
    expect(st.changed).toBe(1);
    expect(chunkRowids(s, "docs", "a.md")).not.toEqual(a0);
    expect(chunkRowids(s, "docs", "c.md")).toEqual(c0);
    expect(q(s, "SELECT * FROM properties WHERE path='c.md'")).toEqual(props0);
    expect(q(s, "SELECT * FROM files WHERE path='c.md'")).toHaveLength(1);
  });

  it("E34 an ignored target is removed exactly as the walk would", async () => {
    const t = tree();
    files(t);
    const s = newStore();
    const src = { root: "docs", dir: t.abs("docs") };
    await indexSource(s, src, { cwd: t.root });
    t.put("docs/.gitignore", "a.md\n");
    await reindexSelected(s, src, ["a.md"], { cwd: t.root });
    const walked = newStore();
    await indexSource(walked, src, { cwd: t.root });
    expect(q(s, "SELECT path FROM chunks WHERE path='a.md'")).toEqual([]);
    expect(graphOf(s)).toEqual(graphOf(walked));
    expect(q(s, "SELECT root, path FROM files ORDER BY path")).toEqual(q(walked, "SELECT root, path FROM files ORDER BY path"));
  });

  it("X6 honours abort and progress like a walk", async () => {
    const t = tree();
    for (const n of ["a", "b", "c", "d"]) t.put(`docs/${n}.md`, `# ${n}\n\nBody for ${n}.\n`);
    const s = newStore();
    const src = { root: "docs", dir: t.abs("docs") };
    await indexSource(s, src, { cwd: t.root });
    const before = Object.fromEntries(["a", "b", "c", "d"].map((n) => [n, chunkRowids(s, "docs", `${n}.md`)]));
    const ac = new AbortController();
    const seen: Array<{ done: number; total: number }> = [];
    await expect(
      reindexSelected(s, src, ["a.md", "b.md", "c.md", "d.md"], {
        cwd: t.root,
        batchSize: 1,
        signal: ac.signal,
        onProgress: (p) => {
          seen.push({ done: p.done, total: p.total });
          if (p.done === 2) ac.abort();
        },
      }),
    ).rejects.toBeInstanceOf(KbIndexAborted);
    expect(seen).toEqual([{ done: 1, total: 4 }, { done: 2, total: 4 }]);
    for (const n of ["a", "b"]) expect(chunkRowids(s, "docs", `${n}.md`)).not.toEqual(before[n]);
    for (const n of ["c", "d"]) expect(chunkRowids(s, "docs", `${n}.md`)).toEqual(before[n]);
  });
});

describe("frozen snapshot and gates (D2)", () => {
  it("E36 an out-of-band ontology edit forces every source once", async () => {
    const t = tree();
    t.put("docs/a.md", isPartOf("[[p]]"));
    t.put("docs/b.md", "# B\n\nPlain.\n");
    const cfg = mkProject(t);
    await buildIndex(cfg);
    const file = JSON.parse(readFileSync(join(__dirname, "../../ontology/ontology.default.json"), "utf8"));
    file.predicates["schema:isPartOf"] = { source: "llm", domain: "*", range: "*" };
    mkdirSync(dirname(cfg.ontologyPathAbs), { recursive: true });
    writeFileSync(cfg.ontologyPathAbs, JSON.stringify(file));
    const cfg2 = loadConfig(t.root);
    const r = await buildIndex(cfg2);
    expect(r.changed).toBe(2);
    expect(kbEdges(openDb(cfg2))).toContain("file:a.md|file:p.md|schema:isPartOf");
    expect(snapshot(cfg2).graph).toEqual(await firstIndexGraph(t));
    expect((await buildIndex(loadConfig(t.root))).changed).toBe(0);
  });

  it("E37 the index writers agree on graph and gate value", async () => {
    const t = tree();
    t.put("docs/a.md", isPartOf("[[p]]"));
    t.put("docs/b.md", kbDoc({ relations: [rel("kb:dependsOn", "[[a]]")] }));
    const cfg = mkProject(t);
    await buildIndex(cfg);
    // a second writer: the CLI's in-place loop (indexSource + stampSource) over a fresh db
    const alt = newStore(join(t.root, "alt.db"));
    for (const s of cfg.resolvedSources) {
      const { indexOptionsFromConfig } = await import("../config.js");
      await indexSource(alt, { root: s.id, dir: s.dir }, indexOptionsFromConfig(cfg, { force: true, diagnostics: () => {} }));
      stampSource(alt, cfg, s.id);
    }
    const main = openDb(cfg);
    expect(graphOf(alt)).toEqual(graphOf(main));
    expect(q(alt, "SELECT v FROM kb_meta WHERE k='gate:docs'")).toEqual(q(main, "SELECT v FROM kb_meta WHERE k='gate:docs'"));
  });

  it("E38 an index built under another ontology is not seedable", async () => {
    const t = tree();
    t.put("docs/a.md", isPartOf("[[p]]"));
    setRunningEngineForTest("test-engine");
    try {
      const cfg0 = mkProject(t);
      const s = newStore(join(t.root, "seed.db"));
      for (const src of cfg0.resolvedSources) {
        await indexSource(s, { root: src.id, dir: src.dir }, { cwd: t.root, ontology: cfg0.ontologySnapshot });
        stampSource(s, cfg0, src.id);
      }
      s.setUserVersion(5);
      expect(sourceIsSeedable(s, cfg0, "docs")).toBe(true);
      const cfg1 = { ...cfg0, ontologySnapshot: ontologyOf() };
      cfg1.ontologySnapshot = { ...cfg1.ontologySnapshot, hash: "other-ontology-hash" };
      expect(sourceIsSeedable(s, cfg1, "docs")).toBe(false);
    } finally {
      setRunningEngineForTest(undefined);
    }
  });

  it("E35 an unresolved checkpoint root is never read; its gate is dropped; promotion completes", async () => {
    const t = tree();
    t.put("docs/a.md", "# A\n\nPlain.\n");
    const cfg = mkProject(t);
    await buildIndex(cfg);
    const next = ontologyOf();
    const s = openDb(cfg);
    s.setMeta("gate:gone", "5:stale");
    s.setMeta(PROMOTE_KEY, JSON.stringify({ curie: "schema:isPartOf", prev: "p", next: next.hash, targets: [{ root: "gone", path: "secret.md" }] }));
    const n = await resumePendingPromotion(s, { sources: srcsOf(cfg), indexOpts: { cwd: t.root, ontology: next }, gate: cfg });
    expect(n).toBe(0);
    expect(s.getMeta("gate:gone")).toBeNull();
    expect(readCheckpoint(s)).toBeNull();
    s.close();
  });
});

describe("R1-B6 a root that resolved but vanished", () => {
  it("R1-B6 its gate is dropped (not restamped) so its next pass is forced", async () => {
    const t = tree();
    t.put("docs/a.md", "# A\n\nPlain.\n");
    t.put("notes/n.md", "# N\n\nPlain.\n");
    const cfg = mkProject(t, { sources: ["docs", "notes"] });
    await buildIndex(cfg);
    const next = ontologyOf();
    const s = openDb(cfg);
    expect(s.getMeta("gate:notes")).not.toBeNull();
    rmSync(t.abs("notes"), { recursive: true, force: true });
    s.setMeta(PROMOTE_KEY, JSON.stringify({ curie: "schema:isPartOf", prev: cfg.ontologySnapshot.hash, next: next.hash, targets: [{ root: "notes", path: "n.md" }] }));
    await resumePendingPromotion(s, { sources: srcsOf(cfg), indexOpts: { cwd: t.root, ontology: next }, gate: { ...cfg, ontologySnapshot: next } });
    expect(s.getMeta("gate:notes")).toBeNull();
    expect(readCheckpoint(s)).toBeNull();
    s.close();
  });
});

describe("interrupted and concurrent promotion (D2)", () => {
  async function fixture() {
    const t = tree();
    for (const n of ["a", "b"]) t.put(`docs/${n}.md`, isPartOf("[[p]]"));
    t.put("docs/c.md", "# C\n\nPlain.\n");
    const cfg = mkProject(t);
    queue(cfg, "schema:isPartOf");
    await buildIndex(cfg);
    return { t, cfg };
  }

  it("X2 an interrupted promotion resumes on the next index", async () => {
    const { t, cfg } = await fixture();
    const before = snapshot(cfg);
    await expect(promoteTerm(cfg, "schema:isPartOf", srcsOf(cfg), { afterCheckpoint: () => { throw new Error("killed after checkpoint"); } })).rejects.toThrow("killed after checkpoint");
    expect(loadOntology({ path: cfg.ontologyPathAbs }).terms.predicates["schema:isPartOf"]).toBeDefined();
    expect(checkpointOf(cfg)?.targets).toHaveLength(2);
    expect(readQueue(projectQueuePath(cfg.cwd)).map((e) => e.curie)).toEqual(["schema:isPartOf"]);
    const cfg2 = loadConfig(t.root);
    const r = await buildIndex(cfg2);
    expect(r.changed).toBe(0); // the walk had nothing left: the resume re-chunked the targets first
    const after = snapshot(cfg2);
    const rows = (s: typeof before, p: string) => s.chunks.filter((x) => x.includes(`|${p}|`));
    expect(rows(after, "a.md")).not.toEqual(rows(before, "a.md"));
    expect(rows(after, "c.md")).toEqual(rows(before, "c.md"));
    expect(checkpointOf(cfg2)).toBeNull();
    expect(readQueue(projectQueuePath(cfg2.cwd))).toEqual([]);
    expect(after.graph).toEqual(await firstIndexGraph(t));
  });

  it("X3 a pass holding the old snapshot aborts and writes nothing after the checkpoint", async () => {
    const { t, cfg } = await fixture();
    const h0 = cfg.ontologySnapshot.hash;
    const side = openDb(cfg);
    let maxAtCheckpoint = -1;
    t.put("docs/d.md", "# D\n\nNew.\n");
    t.put("docs/e.md", "# E\n\nNew.\n");
    t.put("docs/f.md", "# F\n\nNew.\n");
    const main = openDb(cfg);
    await expect(
      indexSource(main, { root: "docs", dir: t.abs("docs") }, {
        cwd: t.root,
        ontology: cfg.ontologySnapshot,
        batchSize: 1,
        onProgress: (p) => {
          if (p.done === 1 && maxAtCheckpoint < 0) {
            side.immediate(() => side.setMeta(PROMOTE_KEY, JSON.stringify({ curie: "schema:isPartOf", prev: h0, next: "h1", targets: [] })));
            maxAtCheckpoint = Number(q(side, "SELECT max(rowid) m FROM chunks")[0].m);
          }
        },
      }),
    ).rejects.toThrow("kb index: ontology promotion in progress; retry");
    expect(Number(q(main, "SELECT max(rowid) m FROM chunks")[0].m)).toBe(maxAtCheckpoint);
    expect(new KbPromotionInProgress().message).toBe("kb index: ontology promotion in progress; retry");
  });

  it("R1-B4/R2-B3 a promotion that starts AND finishes between two batches aborts the old-snapshot pass", async () => {
    const { t, cfg } = await fixture();
    const side = openDb(cfg);
    let maxAtFinish = -1;
    for (const n of ["d", "e", "f"]) t.put(`docs/${n}.md`, `# ${n}\n\nNew.\n`);
    const main = openDb(cfg);
    await expect(
      indexSource(main, { root: "docs", dir: t.abs("docs") }, indexOptionsFromConfig(cfg, {
        batchSize: 1,
        onProgress: (p) => {
          if (p.done === 1 && maxAtFinish < 0) {
            // A whole promotion lands here: ontology rewritten under its checkpoint, then the checkpoint cleared.
            const { file, raw } = readOntologyForEdit(cfg.ontologyPathAbs);
            side.immediate(() => {
              side.setMeta(PROMOTE_KEY, JSON.stringify({ curie: "schema:isPartOf", prev: cfg.ontologySnapshot.hash, next: "h1", targets: [] }));
              writeOntologyCas(cfg.ontologyPathAbs, { ...file, version: "9.9", predicates: { ...file.predicates, "schema:isPartOf": { source: "llm", domain: "*", range: "*" } } }, raw);
            });
            side.immediate(() => side.deleteMeta(PROMOTE_KEY));
            expect(readCheckpoint(side)).toBeNull();
            maxAtFinish = Number(q(side, "SELECT max(rowid) m FROM chunks")[0].m);
          }
        },
      })),
    ).rejects.toThrow(KbPromotionInProgress);
    expect(Number(q(main, "SELECT max(rowid) m FROM chunks")[0].m)).toBe(maxAtFinish);
    main.close();
    side.close();
  });

  it("R2-B3 a real promotion between two sources stops the stale writer before the next source and its stamp", async () => {
    const t = tree();
    t.put("docs/a.md", isPartOf("[[p]]"));
    t.put("notes/n.md", isPartOf("[[q]]"));
    const cfg = mkProject(t, { sources: ["docs", "notes"] });
    queue(cfg, "schema:isPartOf", "docs/a.md");
    await buildIndex(cfg);
    const stale = loadConfig(t.root); // the writer loaded its snapshot here
    const s = openDb(cfg);
    await indexSource(s, { root: "docs", dir: t.abs("docs") }, indexOptionsFromConfig(stale));
    await promoteTerm(cfg, "schema:isPartOf", srcsOf(cfg)); // starts and finishes between the writer's sources
    const before = q(s, "SELECT max(rowid) m FROM chunks")[0].m;
    t.put("notes/n2.md", "# N2\n\nNew.\n");
    await expect(indexSource(s, { root: "notes", dir: t.abs("notes") }, indexOptionsFromConfig(stale))).rejects.toThrow(KbPromotionInProgress);
    expect(q(s, "SELECT max(rowid) m FROM chunks")[0].m).toBe(before);
    const gate = s.getMeta("gate:docs");
    stampSource(s, stale, "docs");
    expect(s.getMeta("gate:docs")).toBe(gate); // a stale snapshot never stamps
    s.close();
  });

  it("R2-B3 a delayed promotion worker that resumes after a later promotion writes nothing", async () => {
    const t = tree();
    t.put("docs/a.md", kbDoc({ relations: [rel("schema:isPartOf", "[[p]]"), rel("schema:hasPart", "[[q]]")] }));
    const cfg = mkProject(t);
    await buildIndex(cfg);
    let rowsAfterSecond = "";
    const r1 = await promoteTerm(cfg, "schema:isPartOf", srcsOf(cfg), {
      afterCheckpoint: async () => {
        // While the first worker is delayed, a second promotion finishes the first checkpoint and its own.
        await promoteTerm(cfg, "schema:hasPart", srcsOf(cfg));
        const s = openDb(cfg);
        rowsAfterSecond = JSON.stringify(q(s, "SELECT rowid, path FROM chunks ORDER BY rowid"));
        s.close();
      },
    });
    expect(r1).toMatch(/^promoted schema:isPartOf: re-indexed 0 file\(s\)$/);
    const s = openDb(cfg);
    expect(JSON.stringify(q(s, "SELECT rowid, path FROM chunks ORDER BY rowid"))).toBe(rowsAfterSecond);
    s.close();
    expect(snapshot(loadConfig(t.root)).graph).toEqual(await firstIndexGraph(t));
  });

  it("R3-B5 a delayed worker whose checkpoint another writer already finished re-chunks nothing", async () => {
    const t = tree();
    t.put("docs/a.md", isPartOf("[[p]]"));
    const cfg = mkProject(t);
    await buildIndex(cfg);
    let rowsAfterOther = "";
    const r = await promoteTerm(cfg, "schema:isPartOf", srcsOf(cfg), {
      afterCheckpoint: async () => {
        const c2 = loadConfig(t.root);
        const s = openDb(cfg);
        await resumePendingPromotion(s, { sources: srcsOf(c2), indexOpts: indexOptionsFromConfig(c2), gate: c2 }); // another writer finishes OUR checkpoint
        rowsAfterOther = JSON.stringify(q(s, "SELECT rowid, path FROM chunks ORDER BY rowid"));
        s.close();
      },
    });
    expect(r).toMatch(/re-indexed 0 file\(s\)$/);
    const s = openDb(cfg);
    expect(JSON.stringify(q(s, "SELECT rowid, path FROM chunks ORDER BY rowid"))).toBe(rowsAfterOther);
    s.close();
  });

  it("R2-B9 an interruption after finalize keeps a cleanup record; the next writer dequeues", async () => {
    const { t, cfg } = await fixture();
    await expect(promoteTerm(cfg, "schema:isPartOf", srcsOf(cfg), { afterFinalize: () => { throw new Error("killed after finalize"); } })).rejects.toThrow("killed after finalize");
    expect(checkpointOf(cfg)).toBeNull();
    expect(readQueue(projectQueuePath(cfg.cwd)).map((e) => e.curie)).toEqual(["schema:isPartOf"]);
    await buildIndex(loadConfig(t.root)); // any docs writer resumes the cleanup
    expect(readQueue(projectQueuePath(cfg.cwd))).toEqual([]);
    const s = openDb(cfg);
    expect(s.getMeta("ontology:promote-cleanup")).toBeNull();
    s.close();
  });

  it("X4 two concurrent promotes serialize", async () => {
    const t = tree();
    t.put("docs/a.md", isPartOf("[[p]]"));
    t.put("docs/b.md", kbDoc({ relations: [rel("schema:hasPart", "[[q]]")] }));
    const cfg = mkProject(t);
    await buildIndex(cfg);
    const [r1, r2] = await Promise.all([promoteTerm(cfg, "schema:isPartOf", srcsOf(cfg)), promoteTerm(cfg, "schema:hasPart", srcsOf(cfg))]);
    expect(r1).toMatch(/^promoted schema:isPartOf: re-indexed \d+ file\(s\)$/);
    expect(r2).toMatch(/^promoted schema:hasPart: re-indexed \d+ file\(s\)$/);
    const onto = loadOntology({ path: cfg.ontologyPathAbs });
    expect(Object.keys(onto.terms.predicates)).toEqual(expect.arrayContaining(["schema:isPartOf", "schema:hasPart"]));
    expect(checkpointOf(cfg)).toBeNull();
    expect(snapshot(loadConfig(t.root)).graph).toEqual(await firstIndexGraph(t));
  });
});

describe("write boundaries (security)", () => {
  it("promote and reject refuse an ontology.path outside .pi/dashboard/kb-ontology/", async () => {
    const t = tree();
    t.put("docs/a.md", "# A\n\nPlain.\n");
    const cfg = mkProject(t, { extra: { ontology: { path: "../evil.json" } } });
    await expect(promoteTerm(cfg, "schema:isPartOf", srcsOf(cfg))).rejects.toThrow(/under \.pi\/dashboard\/kb-ontology/);
    await expect(rejectTerm(cfg, "schema:isPartOf", srcsOf(cfg))).rejects.toThrow(/kb-ontology/);
    expect(existsSync(join(t.root, "..", "evil.json"))).toBe(false);
  });

  it("R1-B2 an absolute ontology.path in another checkout's kb-ontology dir is refused", async () => {
    const t = tree();
    const other = tree();
    t.put("docs/a.md", "# A\n\nPlain.\n");
    const foreign = other.abs(".pi/dashboard/kb-ontology/ontology.json");
    const cfg = mkProject(t, { extra: { ontology: { path: foreign } } });
    await expect(promoteTerm(cfg, "schema:isPartOf", srcsOf(cfg))).rejects.toThrow(/kb-ontology/);
    await expect(rejectTerm(cfg, "schema:isPartOf", srcsOf(cfg))).rejects.toThrow(/kb-ontology/);
    expect(existsSync(foreign)).toBe(false);
  });

  it("R1-B2 a symlinked kb-ontology parent that resolves outside the project is refused", async () => {
    const t = tree();
    const outside = tree();
    t.put("docs/a.md", "# A\n\nPlain.\n");
    mkdirSync(outside.abs("target"), { recursive: true });
    mkdirSync(t.abs(".pi/dashboard"), { recursive: true });
    symlinkSync(outside.abs("target"), t.abs(".pi/dashboard/kb-ontology"));
    const cfg = mkProject(t);
    await expect(promoteTerm(cfg, "schema:isPartOf", srcsOf(cfg))).rejects.toThrow(/kb-ontology/);
    await expect(rejectTerm(cfg, "schema:isPartOf", srcsOf(cfg))).rejects.toThrow(/kb-ontology/);
    expect(readdirSync(outside.abs("target"))).toEqual([]);
  });

  it("R1-B2 a checkpoint's queuePath is never trusted: only the project queue is rewritten", async () => {
    const t = tree();
    const outside = tree();
    t.put("docs/a.md", isPartOf("[[p]]"));
    const cfg = mkProject(t);
    queue(cfg, "schema:isPartOf");
    await buildIndex(cfg);
    const foreignQueue = outside.abs("review-queue.jsonl");
    const foreignBody = `${JSON.stringify({ curie: "schema:isPartOf", kind: "predicate", files: ["x.md"] })}\n`;
    outside.put("review-queue.jsonl", foreignBody);
    const next = ontologyOf();
    const s = openDb(cfg);
    s.setMeta(PROMOTE_KEY, JSON.stringify({ curie: "schema:isPartOf", prev: "p", next: next.hash, targets: [], queuePath: foreignQueue }));
    await resumePendingPromotion(s, { sources: srcsOf(cfg), indexOpts: { cwd: t.root, ontology: next }, gate: cfg });
    s.close();
    expect(readFileSync(foreignQueue, "utf8")).toBe(foreignBody);
    expect(readQueue(projectQueuePath(cfg.cwd))).toEqual([]);
  });

  it("R2-B1 a resumed promotion never writes a queue whose parent resolves outside the project", async () => {
    const t = tree();
    const outside = tree();
    t.put("docs/a.md", isPartOf("[[p]]"));
    const body = `${JSON.stringify({ curie: "schema:isPartOf", kind: "predicate", files: ["docs/a.md"] })}\n`;
    outside.put("kb-ontology/review-queue.jsonl", body);
    mkdirSync(t.abs(".pi/dashboard"), { recursive: true });
    symlinkSync(outside.abs("kb-ontology"), t.abs(".pi/dashboard/kb-ontology"));
    const cfg = mkProject(t);
    await buildIndex(cfg);
    const s = openDb(cfg);
    s.setMeta("ontology:promote-cleanup", JSON.stringify({ curie: "schema:isPartOf" }));
    await resumePendingPromotion(s, { sources: srcsOf(cfg), indexOpts: indexOptionsFromConfig(cfg), gate: cfg });
    s.close();
    expect(readFileSync(outside.abs("kb-ontology/review-queue.jsonl"), "utf8")).toBe(body);
    expect(() => enqueueUnknown(projectQueuePath(cfg.cwd), "schema:x", "predicate", "docs/a.md")).toThrow(/kb-ontology/);
    expect(readFileSync(outside.abs("kb-ontology/review-queue.jsonl"), "utf8")).toBe(body);
  });

  it("R2-B8 concurrent processes enqueueing and dequeueing lose no update", async () => {
    const t = tree();
    const cfg = mkProject(t);
    const qp = projectQueuePath(cfg.cwd);
    for (let i = 0; i < 30; i++) enqueueUnknown(qp, `del:t${i}`, "predicate", "docs/a.md");
    const store = fileURLToPath(new URL("../ontology-store.js", import.meta.url) /* tsx maps .js → the .ts source */);
    const script = t.abs("q.mts");
    writeFileSync(script, `import { enqueueUnknown, dequeue } from ${JSON.stringify(store)};\nconst [q, who] = process.argv.slice(2);\nfor (let i = 0; i < 30; i++) {\n  if (who === "d") dequeue(q, \`del:t\${i}\`);\n  else enqueueUnknown(q, \`p\${who}:t\${i}\`, "predicate", "docs/a.md");\n}\n`);
    const run = (who: string) =>
      new Promise<number>((res) => spawn(process.execPath, ["--import", "tsx", script, qp, who], { stdio: "ignore" }).on("exit", (c) => res(c ?? 1)));
    expect(await Promise.all(["1", "2", "3", "d"].map(run))).toEqual([0, 0, 0, 0]);
    const got = readQueue(qp).map((e) => e.curie).sort();
    const want = ["1", "2", "3"].flatMap((w) => Array.from({ length: 30 }, (_, i) => `p${w}:t${i}`)).sort();
    expect(got).toEqual(want);
  }, 60_000);

  it("CR-T3 a checkpoint target that became a directory is removed like the walk would, never read", async () => {
    const t = tree();
    t.put("docs/a.md", "# A\n\nAlpha body text.\n");
    const cfg = mkProject(t);
    await buildIndex(cfg);
    rmSync(t.abs("docs/a.md"), { force: true });
    mkdirSync(t.abs("docs/a.md"));
    const s = openDb(cfg);
    await expect(reindexSelected(s, { root: "docs", dir: t.abs("docs") }, ["a.md"], indexOptionsFromConfig(cfg))).resolves.toBeDefined();
    expect(q(s, "SELECT path FROM chunks WHERE path = 'a.md'")).toEqual([]);
    s.close();
  });

  it("R3-B7 an ancestor replaced by a symlink between two batches is re-checked at use", async () => {
    const t = tree();
    const outside = tree();
    t.put("docs/a/x.md", "# X\n\nAlpha body text.\n");
    t.put("docs/b/y.md", "# Y\n\nBravo body text.\n");
    const cfg = mkProject(t);
    await buildIndex(cfg);
    outside.put("b/y.md", "# Outside\n\nMust never be indexed.\n");
    const s = openDb(cfg);
    await reindexSelected(s, { root: "docs", dir: t.abs("docs") }, ["a/x.md", "b/y.md"], indexOptionsFromConfig(cfg, {
      batchSize: 1,
      onProgress: (p) => {
        if (p.done === 1) {
          rmSync(t.abs("docs/b"), { recursive: true, force: true });
          symlinkSync(outside.abs("b"), t.abs("docs/b"));
        }
      },
    }));
    expect(q(s, "SELECT count(*) n FROM chunks WHERE body LIKE '%Must never%'")[0].n).toBe(0);
    expect(q(s, "SELECT path FROM chunks WHERE path = 'b/y.md'")).toEqual([]);
    s.close();
  });

  it("R2-B7 a selected target under a directory replaced by a symlink is never read; its rows go like the walk's", async () => {
    const t = tree();
    const outside = tree();
    t.put("docs/sub/a.md", "# A\n\nAlpha body text.\n");
    const cfg = mkProject(t);
    await buildIndex(cfg);
    outside.put("sub/a.md", "# Outside\n\nMust never be indexed.\n");
    outside.put("sub/.gitignore", "!*\n");
    rmSync(t.abs("docs/sub"), { recursive: true, force: true });
    symlinkSync(outside.abs("sub"), t.abs("docs/sub"));
    const s = openDb(cfg);
    await reindexSelected(s, { root: "docs", dir: t.abs("docs") }, ["sub/a.md"], indexOptionsFromConfig(cfg));
    expect(q(s, "SELECT path FROM chunks WHERE path = 'sub/a.md'")).toEqual([]);
    expect(q(s, "SELECT count(*) n FROM chunks WHERE body LIKE '%Must never%'")[0].n).toBe(0);
    s.close();
  });

  /** A child that holds the project's ontology lock (`BEGIN IMMEDIATE` on the lock db) for `holdMs`, optionally runs
   *  `during` (a JS statement) while holding, then exits — or dies (`process.kill(process.pid, "SIGKILL")`). */
  const holdLock = (t: Tree, dir: string, holdMs: number, opts: { during?: string; die?: boolean } = {}) => {
    const script = t.abs("hold.mjs");
    writeFileSync(
      script,
      `import { DatabaseSync } from "node:sqlite";\nimport { writeFileSync } from "node:fs";\nconst db = new DatabaseSync(${JSON.stringify(lockOf(dir))});\ndb.exec("BEGIN IMMEDIATE");\nprocess.stdout.write("held\\n");\nconst until = Date.now() + ${holdMs};\n${opts.during ? `setTimeout(() => { ${opts.during} }, ${Math.floor(holdMs / 3)});` : ""}\nsetTimeout(() => { ${opts.die ? 'process.kill(process.pid, "SIGKILL");' : 'db.exec("COMMIT"); process.exit(0);'} }, ${holdMs});\nvoid until; void writeFileSync;\n`,
    );
    const child = spawn(process.execPath, [script], { stdio: ["ignore", "pipe", "ignore"] });
    const held = new Promise<void>((res) => child.stdout.on("data", () => res()));
    const exited = new Promise<number | null>((res) => child.on("exit", (c) => res(c)));
    return { held, exited };
  };
  const runEnq = (t: Tree, qp: string, curie: string, env: Record<string, string> = {}) => {
    const store = fileURLToPath(new URL("../ontology-store.js", import.meta.url) /* tsx maps .js → the .ts source */);
    const script = t.abs("enq.mts");
    writeFileSync(script, `import { enqueueUnknown } from ${JSON.stringify(store)};\nenqueueUnknown(process.argv[2], process.argv[3], "predicate", "docs/a.md");\n`);
    return new Promise<number>((res) => spawn(process.execPath, ["--import", "tsx", script, qp, curie], { stdio: "ignore", env: { ...process.env, ...env } }).on("exit", (c) => res(c ?? 1)));
  };

  it("R3-B1/CR-T7 a queue mutation waiting on the lock re-checks the path: a parent swapped meanwhile is never written", async () => {
    const t = tree();
    const outside = tree();
    const cfg = mkProject(t);
    const qp = projectQueuePath(cfg.cwd);
    enqueueUnknown(qp, "schema:first", "predicate", "docs/a.md");
    const h = holdLock(t, dirname(qp), 1500);
    await h.held;
    const child = runEnq(t, qp, "schema:late", { KB_QUEUE_LOCK_WAIT_MS: "8000" });
    await new Promise((r) => setTimeout(r, 400)); // the child is now waiting on the lock
    renameSync(t.abs(".pi/dashboard/kb-ontology"), t.abs(".pi/dashboard/kb-ontology.moved"));
    symlinkSync(outside.root, t.abs(".pi/dashboard/kb-ontology"));
    await h.exited;
    expect(await child).not.toBe(0);
    expect(readdirSync(outside.root)).toEqual([]);
  }, 20_000);

  it("CR-T6/T7 a crashed lock holder never wedges the queue; a live holder blocks until it releases", async () => {
    const t = tree();
    const cfg = mkProject(t);
    const qp = projectQueuePath(cfg.cwd);
    enqueueUnknown(qp, "schema:first", "predicate", "docs/a.md");
    // live holder: a short wait times out, nothing written
    const live = holdLock(t, dirname(qp), 1500);
    await live.held;
    expect(await runEnq(t, qp, "schema:blocked", { KB_QUEUE_LOCK_WAIT_MS: "200" })).not.toBe(0);
    await live.exited;
    expect(readQueue(qp).map((e) => e.curie)).toEqual(["schema:first"]);
    // holder killed while holding: the OS drops its lock; the next mutation proceeds at once
    const dead = holdLock(t, dirname(qp), 300, { die: true });
    await dead.held;
    await dead.exited;
    expect(await runEnq(t, qp, "schema:after", { KB_QUEUE_LOCK_WAIT_MS: "2000" })).toBe(0);
    expect(readQueue(qp).map((e) => e.curie).sort()).toEqual(["schema:after", "schema:first"]);
  }, 20_000);

  it("CR-T5 concurrent db-less promotions of different terms keep both", async () => {
    const t = tree();
    t.put("docs/a.md", "# A\n\nPlain.\n");
    const cfg = mkProject(t);
    const promote = fileURLToPath(new URL("../ontology-promote.js", import.meta.url));
    const config = fileURLToPath(new URL("../config.js", import.meta.url));
    const script = t.abs("prom.mts");
    writeFileSync(script, `import { promoteTerm } from ${JSON.stringify(promote)};\nimport { loadConfig } from ${JSON.stringify(config)};\nconst cfg = loadConfig(process.argv[2]);\nfor (let i = 0; i < 8; i++) await promoteTerm(cfg, \`\${process.argv[3]}\${i}\`, []);\n`);
    const run = (p: string) => new Promise<number>((res) => spawn(process.execPath, ["--import", "tsx", script, t.root, p], { stdio: "ignore" }).on("exit", (c) => res(c ?? 1)));
    expect(await Promise.all([run("schema:a"), run("schema:b"), run("schema:c")])).toEqual([0, 0, 0]);
    const preds = Object.keys(loadOntology({ path: cfg.ontologyPathAbs }).terms.predicates);
    for (const p of ["schema:a", "schema:b", "schema:c"]) for (let i = 0; i < 8; i++) expect(preds, `${p}${i}`).toContain(`${p}${i}`);
  }, 60_000);

  it("CR-T4 a term already on disk (rename landed, checkpoint did not) still re-indexes its citing files", async () => {
    const t = tree();
    t.put("docs/a.md", isPartOf("[[p]]"));
    const cfg = mkProject(t);
    await buildIndex(cfg);
    const { file, raw } = readOntologyForEdit(cfg.ontologyPathAbs);
    writeOntologyCas(cfg.ontologyPathAbs, { ...file, version: "9.3", predicates: { ...file.predicates, "schema:isPartOf": { source: "llm", domain: "*", range: "*" } } }, raw);
    const r = await promoteTerm(cfg, "schema:isPartOf", srcsOf(cfg));
    expect(r).toMatch(/already in the ontology; re-indexed 1 file\(s\)$/);
    const s = openDb(cfg);
    expect(kbEdges(s)).toContain("file:a.md|file:p.md|schema:isPartOf");
    s.close();
  });

  it("R3-B5 a pass holding an old snapshot never deletes a live checkpoint at resume", async () => {
    const t = tree();
    t.put("docs/a.md", isPartOf("[[p]]"));
    const cfg = mkProject(t);
    await buildIndex(cfg);
    const h0 = loadConfig(t.root);
    const { file, raw } = readOntologyForEdit(cfg.ontologyPathAbs);
    writeOntologyCas(cfg.ontologyPathAbs, { ...file, version: "9.1", predicates: { ...file.predicates, "schema:isPartOf": { source: "llm", domain: "*", range: "*" } } }, raw);
    const h2 = loadConfig(t.root).ontologySnapshot.hash;
    const s = openDb(cfg);
    const live = JSON.stringify({ curie: "schema:isPartOf", prev: "h1", next: h2, targets: [] });
    s.setMeta(PROMOTE_KEY, live);
    await expect(resumePendingPromotion(s, { sources: srcsOf(h0), indexOpts: indexOptionsFromConfig(h0), gate: h0 })).rejects.toThrow(KbPromotionInProgress);
    expect(s.getMeta(PROMOTE_KEY)).toBe(live);
    s.close();
  });

  it("R3-B8 a later promotion never forgets an earlier unfinished queue cleanup", async () => {
    const t = tree();
    t.put("docs/a.md", isPartOf("[[p]]"));
    t.put("docs/b.md", kbDoc({ relations: [rel("schema:hasPart", "[[q]]")] }));
    const cfg = mkProject(t);
    queue(cfg, "schema:isPartOf");
    queue(cfg, "schema:hasPart", "docs/b.md");
    await buildIndex(cfg);
    await expect(promoteTerm(cfg, "schema:isPartOf", srcsOf(cfg), { afterFinalize: () => { throw new Error("killed after finalize"); } })).rejects.toThrow("killed");
    await promoteTerm(loadConfig(t.root), "schema:hasPart", srcsOf(cfg));
    expect(readQueue(projectQueuePath(cfg.cwd))).toEqual([]);
    const s = openDb(cfg);
    expect(s.getMeta("ontology:promote-cleanup")).toBeNull();
    s.close();
  });

  it("a checkpoint target with a traversal path is never read", async () => {
    const t = tree();
    t.put("docs/a.md", "# A\n\nPlain.\n");
    t.put("outside.md", "# Outside\n\nMust never be indexed through docs.\n");
    const s = newStore();
    const src = { root: "docs", dir: t.abs("docs") };
    await reindexSelected(s, src, ["../outside.md", "/etc/hosts"], { cwd: t.root });
    expect(q(s, "SELECT path FROM chunks")).toEqual([]);
  });
});

describe("downgrade helper (D7)", () => {
  it("E67 removes the db and its sidecars, nothing else", () => {
    const t = tree();
    const names = ["index.db", "index.db-wal", "index.db-shm", "index.db.tmp-1"];
    for (const n of names) writeFileSync((t.put(`kb/${n}`, "x"), t.abs(`kb/${n}`)), "x");
    const user: Record<string, string> = { "kb/ontology.json": "{}", "kb/review-queue.jsonl": "", "kb/a.md": "# a", "kb/b.md": "# b", "kb/c.md": "# c" };
    for (const [n, c] of Object.entries(user)) t.put(n, c);
    const removed = removeKbIndex(t.abs("kb/index.db"));
    expect(removed.map((p) => p.split("/").pop()).sort()).toEqual([...names].sort());
    for (const n of names) expect(existsSync(t.abs(`kb/${n}`))).toBe(false);
    for (const [n, c] of Object.entries(user)) expect(readFileSync(t.abs(n), "utf8")).toBe(c);
  });
});
