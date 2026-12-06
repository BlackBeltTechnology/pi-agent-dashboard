// Shared fixtures for the kb semantic-annotation plane tests: a tmp project tree, canonical `kb:` block
// authoring, an indexing driver that captures diagnostics, and graph/decl snapshots.
// See change: add-kb-semantic-annotation-plane.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type IndexOptions, type IndexSource, indexSource } from "../../indexer.js";
import type { OntologySnapshot } from "../../ontology.js";
import { loadOntology } from "../../ontology.js";
import { SqliteFtsStore } from "../../sqlite-store.js";

export interface Tree {
  root: string;
  abs(rel: string): string;
  put(rel: string, text: string): void;
  rm(rel: string): void;
  dispose(): void;
}
let tick = 1000;
export function mkTree(prefix = "kb-plane-"): Tree {
  const root = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  const abs = (rel: string) => join(root, rel);
  return {
    root,
    abs,
    put(rel, text) {
      mkdirSync(dirname(abs(rel)), { recursive: true });
      writeFileSync(abs(rel), text);
      const t = new Date(Date.now() + (tick += 5000)); // a strictly newer mtime so incremental passes see the edit
      utimesSync(abs(rel), t, t);
    },
    rm(rel) {
      rmSync(abs(rel), { force: true });
    },
    dispose() {
      rmSync(root, { recursive: true, force: true });
    },
  };
}

export function newStore(path = ":memory:"): SqliteFtsStore {
  const s = new SqliteFtsStore(path);
  s.init();
  return s;
}

// ── canonical `kb:` authoring ────────────────────────────────────────────────
export type Item = Record<string, string | number | boolean | undefined>;
const PLAIN = new Set(["status", "source"]);
function itemLines(it: Item): string[] {
  const out: string[] = [];
  let first = true;
  for (const [k, v] of Object.entries(it)) {
    if (v === undefined) continue;
    const val = typeof v === "string" && !PLAIN.has(k) ? `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"` : String(v);
    out.push(`${first ? "    - " : "      "}${k}: ${val}`);
    first = false;
  }
  return out;
}
/** A relation item: status defaults to `approved`, source to `llm` (the common reviewed case). */
export const rel = (predicate: string, object: string, o: { subject?: string; status?: string; source?: string } = {}): Item => ({ subject: o.subject, predicate, object, status: o.status ?? "approved", source: o.source ?? "llm" });
export const ent = (id: string, type: string, o: { status?: string; source?: string; primary?: boolean } = {}): Item => ({ id, type, status: o.status ?? "approved", source: o.source ?? "llm", primary: o.primary });

export function kbDoc(o: { head?: string[]; relations?: Item[]; entities?: Item[]; body?: string; annotator?: string[] } = {}): string {
  const fm = [...(o.head ?? [])];
  if (o.relations || o.entities || o.annotator) {
    fm.push("kb:");
    if (o.annotator) fm.push("  annotator:", ...o.annotator.map((l) => `    ${l}`));
    if (o.entities?.length) fm.push("  entities:", ...o.entities.flatMap(itemLines));
    if (o.relations?.length) fm.push("  relations:", ...o.relations.flatMap(itemLines));
  }
  return `---\n${fm.join("\n")}\n---\n${o.body ?? "# Doc\n\nSome body text for the document.\n"}`;
}

// ── indexing driver ──────────────────────────────────────────────────────────
export interface Run {
  diag: string[];
  stats: Awaited<ReturnType<typeof indexSource>>;
}
export function ontologyOf(path?: string): OntologySnapshot {
  return loadOntology({ path });
}
/** Index one or more sources of `tree` into `store` (default: `docs/` as root `docs`), capturing diagnostics. */
export async function idx(store: SqliteFtsStore, tree: Tree, o: { sources?: IndexSource[]; force?: boolean; opts?: Partial<IndexOptions>; ontology?: OntologySnapshot } = {}): Promise<Run> {
  const diag: string[] = [];
  const sources = o.sources ?? [{ root: "docs", dir: tree.abs("docs") }];
  let stats = { scanned: 0, changed: 0, deleted: 0, chunks: 0 } as Run["stats"];
  for (const s of sources) {
    stats = await indexSource(store, s, { cwd: tree.root, diagnostics: (l) => diag.push(l), ontology: o.ontology ?? ontologyOf(), force: o.force, ...o.opts });
  }
  return { diag, stats };
}

type Row = Record<string, string | number | null>;
export const q = (s: SqliteFtsStore, sql: string, ...a: unknown[]): Row[] => s.read((db) => db.prepare(sql).all(...a) as Row[]);

/** Typed node + edge sets (order independent). */
export function graphOf(s: SqliteFtsStore) {
  const nodes = q(s, "SELECT type, name, path FROM nodes").map((r) => `${r.type}|${r.name}|${r.path}`).sort();
  const edges = q(s, "SELECT a.type AS st, a.name AS s, b.type AS dt, b.name AS d, e.rel FROM edges e JOIN nodes a ON a.id=e.src JOIN nodes b ON b.id=e.dst")
    .map((r) => `${r.st}:${r.s}|${r.dt}:${r.d}|${r.rel}`)
    .sort();
  return { nodes, edges };
}
/** Only the kb-plane edges (everything except the four built-in rels). */
export const kbEdges = (s: SqliteFtsStore): string[] => graphOf(s).edges.filter((e) => !/\|(child_of|links_to|references|has_tag)$/.test(e));
export const declRows = (s: SqliteFtsStore, rel?: string): Row[] => q(s, `SELECT root, path, src_type, src_name, dst_type, dst_name, rel FROM graph_decls ${rel ? "WHERE rel = ?" : ""} ORDER BY root, path, rel, src_name, dst_name`, ...(rel ? [rel] : []));
export const chunkRowids = (s: SqliteFtsStore, root: string, path: string): number[] => q(s, "SELECT rowid AS r FROM chunks WHERE root=? AND path=? ORDER BY rowid", root, path).map((r) => Number(r.r));

// ── project-level helpers (config, build, HOME isolation) ───────────────────
import { writeFileSync as _w } from "node:fs";
import { type ResolvedConfig, indexOptionsFromConfig, loadConfig } from "../../config.js";
import { runIndexAtomic } from "../../index-run.js";

/** Write `.pi/dashboard/knowledge_base.json` for `t` and load it (HOME must already be isolated). */
export function mkProject(t: Tree, o: { sources?: string[]; annotation?: Record<string, unknown>; extra?: Record<string, unknown> } = {}): ResolvedConfig {
  const p = t.abs(".pi/dashboard/knowledge_base.json");
  mkdirSync(dirname(p), { recursive: true });
  _w(p, JSON.stringify({ sources: (o.sources ?? ["docs"]).map((ref) => ({ ref })), ...(o.annotation ? { annotation: o.annotation } : {}), ...(o.extra ?? {}) }));
  return loadConfig(t.root);
}
export const srcsOf = (cfg: ResolvedConfig) => cfg.resolvedSources.map((s) => ({ root: s.id, dir: s.dir }));
export function buildIndex(cfg: ResolvedConfig, extra: Partial<IndexOptions> = {}) {
  return runIndexAtomic({ dbPath: cfg.dbAbsPath, sources: cfg.resolvedSources.map((s) => ({ id: s.id, dir: s.dir })), indexOpts: indexOptionsFromConfig(cfg, { diagnostics: () => {}, ...extra }), gate: cfg });
}
/** Isolate HOME (global kb config, global lessons) for a test; returns the restore function. */
export function isolateHome(): () => void {
  const home = mkTree("kb-home-");
  const prev = process.env.HOME;
  process.env.HOME = home.root;
  return () => {
    if (prev === undefined) delete process.env.HOME;
    else process.env.HOME = prev;
    home.dispose();
  };
}
/** Rewind a built db to look like the previous engine's: no graph_decls, user_version 4, `4:` gates. */
export function rewindToV4(dbPath: string): void {
  const s = newStore(dbPath);
  s.immediate((db) => {
    db.exec("DROP TABLE IF EXISTS graph_decls");
    db.exec("UPDATE kb_meta SET v = '4:' || substr(v, 3) WHERE k LIKE 'gate:%'");
  });
  s.setUserVersion(4);
  s.close();
}
