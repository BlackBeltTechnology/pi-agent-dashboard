// Default KbStore backend over node:sqlite (Node built-in; FTS5 verified).
// Zero runtime deps. Requires --experimental-sqlite on current Node.
// better-sqlite3 is a drop-in fallback behind the same KbStore interface.

import { mkdirSync, statSync, unlinkSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { ensureDbGitignored } from "./db-gitignore.js";
import type { Chunk, FileState, Filter, GraphEdge, GraphNode, KbEdgeDecl, KbHit, KbStore, RawDb, SearchOpts, StorePropertyRow } from "./types.js";

/** Bump when the frontmatter structural schema/behavior changes so an existing
 *  DB force-reindexes once on open (design D6). */
export const SCHEMA_VERSION = 5;
/** Default per-search proximity time budget, ms (design D2 of change
 *  bound-kb-proximity-search). A backstop: the exact window search (D1) keeps
 *  measured calls far below it. */
const PROXIMITY_BUDGET_MS = 250;

const DDL = `
CREATE VIRTUAL TABLE IF NOT EXISTS chunks USING fts5(
  root UNINDEXED, path UNINDEXED, chunk_id UNINDEXED, doc_type UNINDEXED,
  parent_chunk_id UNINDEXED, level UNINDEXED, body_hash UNINDEXED,
  heading_path, heading, body,
  -- Line anchors appended AFTER body so the body column keeps index 9 (bm25 and
  -- snippet are positional). FTS5 has no ALTER TABLE ADD COLUMN, so adding
  -- them is a SCHEMA_VERSION bump + one-time full reindex (design D3a).
  start_line UNINDEXED, end_line UNINDEXED,
  tokenize='porter unicode61'
);
CREATE TABLE IF NOT EXISTS files (
  root TEXT, path TEXT, mtime_ms REAL, sha256 TEXT,
  PRIMARY KEY (root, path)
);
CREATE TABLE IF NOT EXISTS nodes (
  id INTEGER PRIMARY KEY, type TEXT, name TEXT, path TEXT,
  UNIQUE(type, name)
);
CREATE TABLE IF NOT EXISTS edges (
  src INTEGER, dst INTEGER, rel TEXT, weight REAL DEFAULT 1,
  PRIMARY KEY (src, dst, rel)
);
CREATE INDEX IF NOT EXISTS idx_edges_src ON edges(src);
CREATE INDEX IF NOT EXISTS idx_edges_dst ON edges(dst);
-- owned-row lookups (heading nodes by file path) must not scan the nodes table per file.
CREATE INDEX IF NOT EXISTS idx_nodes_path ON nodes(path);
CREATE TABLE IF NOT EXISTS properties (
  root TEXT, path TEXT, key TEXT,
  value TEXT, value_num REAL, value_date TEXT, value_raw TEXT
);
-- The unique index doubles as the (root,path) lookup for delete-by-path (its
-- leading columns), so no separate idx_props_path is needed — one fewer index to
-- maintain on the hot per-file insert path.
CREATE UNIQUE INDEX IF NOT EXISTS idx_props_uniq ON properties(root, path, key, value);
CREATE INDEX IF NOT EXISTS idx_props_kv ON properties(key, value);
CREATE TABLE IF NOT EXISTS kb_meta (k TEXT PRIMARY KEY, v TEXT);
-- chunk rowids per (root,path): written by replaceItem (git scope) AND by every docs
-- insertChunk. \`chunks\` is FTS5 with UNINDEXED root/path, so \`DELETE … WHERE path=?\`
-- scans the whole table (O(N) per item, quadratic over a bulk ingest); a rowid delete
-- is O(log N). See change: fix-kb-index-integrity (D5).
CREATE TABLE IF NOT EXISTS item_rows (root TEXT, path TEXT, rid INTEGER, PRIMARY KEY (root, path, rid));
-- kb-plane edge ownership: one row per (declaring file, kb-plane edge). Endpoints are typed (type,name)
-- keys, never node rowids, so a swept-then-recreated node keeps matching. See change:
-- add-kb-semantic-annotation-plane (D3).
CREATE TABLE IF NOT EXISTS graph_decls (
  root TEXT, path TEXT, src_type TEXT, src_name TEXT, dst_type TEXT, dst_name TEXT, rel TEXT,
  PRIMARY KEY (root, path, src_type, src_name, dst_type, dst_name, rel)
);
CREATE INDEX IF NOT EXISTS idx_decls_edge ON graph_decls(src_type, src_name, dst_type, dst_name, rel);
CREATE INDEX IF NOT EXISTS idx_decls_rel ON graph_decls(rel, dst_type, dst_name);
`;

/** Build correlated EXISTS predicates for facet filters. All values are bound as
 *  parameters (never interpolated) — SQL-injection guard (design D7). */
function buildFilterClauses(filters: Filter[] | undefined, outer: string): { clauses: string[]; args: unknown[] } {
  const clauses: string[] = [];
  const args: unknown[] = [];
  const norm = (v: unknown) => String(v).toLowerCase().trim();
  // Match column for equality by declared type: number→value_num, date→value_date,
  // else the normalized string value (the parser may pre-coerce numeric scalars,
  // so eq on a typed key must not compare the lossy string column).
  const eqCol = (t?: string) => (t === "number" ? "value_num" : t === "date" ? "value_date" : "value");
  const eqVal = (t: string | undefined, v: unknown) => (t === "number" ? Number(v) : t === "date" ? String(v) : norm(v));
  for (const f of filters ?? []) {
    if (f.op === "eq" && f.value != null) {
      const col = eqCol(f.type);
      clauses.push(`EXISTS (SELECT 1 FROM properties p WHERE p.root=${outer}.root AND p.path=${outer}.path AND p.key=? AND p.${col}=?)`);
      args.push(f.key, eqVal(f.type, f.value));
    } else if (f.op === "in" && f.values?.length) {
      const col = eqCol(f.type);
      const ph = f.values.map(() => "?").join(",");
      clauses.push(`EXISTS (SELECT 1 FROM properties p WHERE p.root=${outer}.root AND p.path=${outer}.path AND p.key=? AND p.${col} IN (${ph}))`);
      args.push(f.key, ...f.values.map((v) => eqVal(f.type, v)));
    } else if ((f.op === "gte" || f.op === "lte") && f.value != null) {
      const col = f.type === "number" ? "value_num" : f.type === "date" ? "value_date" : "value";
      const cmp = f.op === "gte" ? ">=" : "<=";
      clauses.push(`EXISTS (SELECT 1 FROM properties p WHERE p.root=${outer}.root AND p.path=${outer}.path AND p.key=? AND p.${col} IS NOT NULL AND p.${col} ${cmp} ?)`);
      args.push(f.key, f.type === "number" ? Number(f.value) : f.type === "date" ? String(f.value) : norm(f.value));
    }
  }
  return { clauses, args };
}

// FTS5 query builder: OR the alphanumeric terms (recall + BM25 ranks).
function toMatch(q: string): string {
  const terms = tokenize(q);
  const kept = terms.length ? terms : rawTokens(q);
  return kept.map((t) => `"${t}"`).join(" OR ");
}

export class SqliteFtsStore implements KbStore {
  private db: DatabaseSync;
  readonly dbPath: string;
  /** Opened via `openExisting`: SELECT-only handle, must never issue DDL against the saved file. */
  private readonly existingOnly: boolean;
  /** fts5vocab view used for document frequencies (persistent in a writer, connection-local TEMP when `existingOnly`). */
  private vocabTable = "chunks_vocab";
  // Prepared-statement cache: re-preparing per row on a hot insert path (chunks
  // + properties, many per file) is a measurable reindex cost. Cache by SQL.
  private stmts = new Map<string, ReturnType<DatabaseSync["prepare"]>>();
  private prep(sql: string) {
    let s = this.stmts.get(sql);
    if (!s) { s = this.db.prepare(sql); this.stmts.set(sql, s); }
    return s;
  }
  /**
   * `existingOnly` opens a side-effect-free handle for read-only callers: no
   * `mkdir`, no `journal_mode=WAL` (a mode change rewrites a DELETE-mode file
   * header), and the caller must NOT call `init()` (no DDL / schema migration).
   * Prefer {@link SqliteFtsStore.openExisting}.
   */
  constructor(dbPath: string, opts: { existingOnly?: boolean; busyTimeoutMs?: number } = {}) {
    this.dbPath = dbPath;
    this.existingOnly = opts.existingOnly === true;
    if (!opts.existingOnly && dbPath !== ":memory:") {
      mkdirSync(dirname(dbPath), { recursive: true });
      ensureDbGitignored(dbPath);
    }
    // an existing-only handle is opened `mode=rw` (a URI): SQLite fails with SQLITE_CANTOPEN instead of CREATING an empty
    // schema-less file when the path vanished between the caller's stat and this open (a plain open would create it).
    // A read-write (not `readOnly`) handle is kept on purpose — see `openExisting`.
    this.db = new DatabaseSync(opts.existingOnly && dbPath !== ":memory:" ? `${pathToFileURL(resolve(dbPath)).href}?mode=rw` : dbPath);
    // Let a concurrent reader (e.g. `/stats` during a reindex) wait briefly for a
    // batch's write lock instead of failing with SQLITE_BUSY. See change:
    // fix-kb-index-feedback. Set BEFORE `journal_mode`: that pragma reads the file, and
    // fails at once while another connection holds it exclusively (its closing checkpoint).
    this.db.exec(`PRAGMA busy_timeout=${Math.max(0, Math.trunc(opts.busyTimeoutMs ?? 5000))}`);
    if (!opts.existingOnly) this.db.exec("PRAGMA journal_mode=WAL");
  }
  /**
   * Open an EXISTING db without creating, migrating or re-moding it. Returns
   * null for a missing or 0-byte file (callers treat that as an empty index).
   * A read-write handle is used on purpose: a `readOnly` connection cannot
   * create the WAL `-shm` sidecar once the writer checkpointed and removed it
   * (SQLITE_CANTOPEN). Callers must only issue SELECTs.
   *
   * One bounded reopen: a worktree can be removed and re-created under the shared query worker, so an open
   * that fails is followed by one more stat. Absent or 0 bytes → null; otherwise exactly one more open, whose
   * failure is rethrown. Seam (tests): `beforeOpen(attempt)` runs before each open (attempt 1, 2),
   * `afterOpenFailed()` after a failed open, before the second stat.
   * See change: context-manager-kernel (review r10 B2).
   */
  static openExisting(dbPath: string, seam: { beforeOpen?: (attempt: number) => void; afterOpenFailed?: () => void } = {}): SqliteFtsStore | null {
    const present = (): boolean => {
      try {
        return statSync(dbPath).size > 0;
      } catch {
        return false;
      }
    };
    if (!present()) return null;
    seam.beforeOpen?.(1); // test seam: the path changes between the final stat and the open
    try {
      return new SqliteFtsStore(dbPath, { existingOnly: true });
    } catch {
      // the open refuses to create the file, so a vanished path fails here; it may exist again by now
    }
    seam.afterOpenFailed?.();
    if (!present()) return null; // still absent (or empty): the absent-db outcome
    seam.beforeOpen?.(2);
    return new SqliteFtsStore(dbPath, { existingOnly: true }); // a failure now is real: rethrown
  }

  /** True when `chunks` exists with the current column set (`start_line`). Read-only probe. */
  hasCurrentSchema(): { table: boolean; current: boolean } {
    const cols = (this.db.prepare("PRAGMA table_info(chunks)").all() as Array<{ name: string }>).map((c) => c.name);
    return { table: cols.length > 0, current: cols.includes("start_line") };
  }

  /** Indexed file count per root. `files` has a (root,path) PK, so this is cheap (no FTS scan). */
  filesByRoot(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const r of this.db.prepare("SELECT root, COUNT(*) AS n FROM files GROUP BY root").all() as Array<{ root: string; n: number }>) out[r.root] = Number(r.n);
    return out;
  }

  init() {
    this.migrateChunksSchema();
    this.db.exec(DDL);
  }

  /** Rebuild the `chunks` FTS5 table when its column set predates the current
   *  DDL. `CREATE VIRTUAL TABLE IF NOT EXISTS` is a NO-OP on an existing table
   *  and FTS5 has no `ALTER TABLE ADD COLUMN`, so without this an older store
   *  keeps its 10-column table and every `insertChunk` throws "table chunks has
   *  no column named start_line" — permanently un-reindexable. Chunks are
   *  derived data, so dropping is safe; `files` (the mtime/sha256 state) is
   *  cleared with them, or the next INCREMENTAL walk would skip every unchanged
   *  file and leave the rebuilt table empty. Runs for every opener, not just the
   *  `runIndexAtomic` version gate. See change: asciidoc-support (design D3a). */
  private migrateChunksSchema(): void {
    let cols: string[];
    try {
      cols = (this.db.prepare("PRAGMA table_info(chunks)").all() as any[]).map((r) => String(r.name));
    } catch {
      return; // no table yet → the DDL below creates it at the current shape
    }
    if (cols.length === 0) return;
    if (cols.includes("start_line") && cols.includes("end_line")) return;
    this.db.exec("DROP TABLE IF EXISTS chunks");
    // Everything below is derived from the same walk; clearing it keeps the
    // rebuilt index free of rows the deletion sweep can no longer reach (that
    // sweep reads `listPaths`, which now returns nothing).
    for (const t of ["files", "nodes", "edges", "properties", "item_rows", "graph_decls"]) {
      try {
        this.db.exec(`DELETE FROM ${t}`);
      } catch { /* table absent in a pre-DDL store — nothing to clear */ }
    }
  }
  /** IMMEDIATE: take the writer lock up front (honouring `busy_timeout`). A deferred BEGIN pins a WAL
   *  snapshot on the batch's first read; if another connection commits before the batch's first write,
   *  SQLite fails the upgrade with SQLITE_BUSY at once, bypassing `busy_timeout`. */
  begin() {
    this.db.exec("BEGIN IMMEDIATE");
  }
  /** Lower/raise the SQLITE_BUSY wait on this connection (git scope keeps it
   *  within the search budget). See change: add-kb-git-forge-scope (G1). */
  setBusyTimeout(ms: number): void {
    this.db.exec(`PRAGMA busy_timeout=${Math.max(0, Math.trunc(ms))}`);
  }
  /** BEGIN IMMEDIATE … COMMIT around a synchronous `fn` (ROLLBACK on throw), so
   *  the writer lock is held from the first statement to COMMIT. The existing
   *  `begin()` (batch-level, no callback) is not used by the git scope. */
  immediate<T>(fn: (db: RawDb) => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const r = fn(this.db as unknown as RawDb);
      this.db.exec("COMMIT");
      this.dfCache.clear();
      return r;
    } catch (e) {
      try {
        this.db.exec("ROLLBACK");
      } catch { /* the failing statement may have already ended the txn */ }
      throw e;
    }
  }
  /** Run a synchronous `fn` inside ONE deferred read transaction: in WAL mode the first read pins a snapshot, so every
   *  read of `fn` sees one index version even when a writer commits meanwhile. Always ended in `finally`; never held
   *  across an await. Nested (a transaction already open on this connection) → `fn` runs inside it.
   *  See change: context-manager-kernel (review r7 B2). */
  snapshot<T>(fn: () => T): T {
    if ((this.db as unknown as { isTransaction?: boolean }).isTransaction) return fn();
    this.db.exec("BEGIN");
    try {
      return fn();
    } finally {
      try {
        this.db.exec("ROLLBACK");
      } catch { /* the transaction already ended */ }
    }
  }
  /** Plain (non-transactional) read access to the raw connection. */
  read<T>(fn: (db: RawDb) => T): T {
    return fn(this.db as unknown as RawDb);
  }
  /** Placeholder node (path NULL) so `addEdge` to a not-yet-indexed target is kept. */
  ensureNode(id: string): void {
    this.prep("INSERT OR IGNORE INTO nodes(type,name,path) VALUES('file',?,NULL)").run(id);
  }
  /** Replace chunks + OUTBOUND edges of `path`; the node (and so every inbound
   *  edge) survives, so a re-synced PR keeps the links pointing at it. */
  replaceItem(root: string, path: string, chunks: Chunk[], outboundEdges: GraphEdge[]): void {
    this.dfCache.clear();
    const old = this.prep("SELECT rid FROM item_rows WHERE root=? AND path=?").all(root, path) as Array<{ rid: number }>;
    if (old.length) {
      for (const r of old) this.prep("DELETE FROM chunks WHERE rowid=?").run(r.rid);
      this.prep("DELETE FROM item_rows WHERE root=? AND path=?").run(root, path);
    }
    this.prep("INSERT INTO nodes(type,name,path) VALUES('file',?,?) ON CONFLICT(type,name) DO UPDATE SET path=excluded.path").run(path, path);
    const src = this.prep("SELECT id FROM nodes WHERE type='file' AND name=?").get(path) as { id: number };
    this.prep("DELETE FROM edges WHERE src=?").run(src.id);
    for (const c of chunks) {
      const r = this.insertChunkRow(c);
      this.prep("INSERT INTO item_rows(root,path,rid) VALUES(?,?,?)").run(root, path, Number(r.lastInsertRowid));
    }
    for (const e of outboundEdges) {
      this.ensureNode(e.dst);
      const dst = this.prep("SELECT id FROM nodes WHERE type='file' AND name=?").get(e.dst) as { id: number };
      this.prep("INSERT OR IGNORE INTO edges(src,dst,rel,weight) VALUES(?,?,?,?)").run(src.id, dst.id, e.rel, e.weight ?? 1);
    }
  }
  /** Indexed (non-placeholder) item paths starting with `prefix`. Reads the
   *  indexed `nodes(type,name)` unique key as a range, not the FTS table. */
  findPathsByPrefix(_root: string, prefix: string, max: number): string[] {
    const hi = `${prefix}\uffff`;
    return (this.prep("SELECT name FROM nodes WHERE type='file' AND path IS NOT NULL AND name >= ? AND name < ? ORDER BY name LIMIT ?").all(prefix, hi, Math.max(1, Math.trunc(max))) as Array<{ name: string }>).map((r) => r.name);
  }
  commit() {
    this.db.exec("COMMIT");
    // An index batch just changed the corpus; cached document frequencies (and
    // therefore IDF) are stale. The fts5vocab view itself is live.
    this.dfCache.clear();
  }
  rollback() {
    try {
      this.db.exec("ROLLBACK");
    } catch {}
  }
  close() {
    this.db.close();
  }
  /** Fold the WAL into the main file and close, so a temp-path build is one
   *  self-contained file ready to install onto `dbPath` (hard link or online
   *  backup — see `installIndex` in index-run.ts). TRUNCATE-checkpoint + close
   *  BEFORE the install so the single main file holds every committed page.
   *  See changes: harden-kb-index-failure-atomicity, fix-kb-index-integrity (D1). */
  checkpointAndClose() {
    try {
      this.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    } catch {}
    this.db.close();
  }
  /** Close and remove this DB file + WAL sidecars — cleanup for a failed run
   *  that itself created the file (never touches a pre-existing valid DB). */
  closeAndUnlink() {
    try {
      this.db.close();
    } catch {}
    for (const ext of ["", "-wal", "-shm"]) {
      try {
        unlinkSync(this.dbPath + ext);
      } catch {}
    }
  }

  getFileState(root: string, path: string): FileState | null {
    const r = this.db.prepare("SELECT mtime_ms, sha256 FROM files WHERE root=? AND path=?").get(root, path) as any;
    return r ? { mtimeMs: r.mtime_ms, sha256: r.sha256 } : null;
  }
  setFileState(root: string, path: string, s: FileState) {
    this.db.prepare("INSERT INTO files(root,path,mtime_ms,sha256) VALUES(?,?,?,?) ON CONFLICT(root,path) DO UPDATE SET mtime_ms=excluded.mtime_ms, sha256=excluded.sha256").run(root, path, s.mtimeMs, s.sha256);
  }
  listPaths(root: string): string[] {
    return (this.db.prepare("SELECT path FROM files WHERE root=?").all(root) as any[]).map((r) => r.path);
  }
  /** Delete exactly the rows owned by file `path`: its chunks (rowid-addressed via
   *  `item_rows`, incl. the `:meta` chunk), its heading nodes, edges sourced at its
   *  file/heading nodes, properties and file state. Its FILE node is kept (so edges
   *  from OTHER files that point at it survive a re-chunk); see `demoteNode` for a
   *  deleted file. `keepGraph` leaves the path-keyed graph rows (edges, heading nodes) alone: they
   *  are shared with a surviving root's file at the same relative path (`dropRoot`).
   *  See changes: fix-kb-index-integrity (D4, D5), context-manager-kernel. */
  deleteByPath(root: string, path: string, keepGraph = false) {
    this.dfCache.clear();
    // verify-before-delete: a reused rowid now holding another file's chunk is never deleted.
    for (const r of this.prep("SELECT rid FROM item_rows WHERE root=? AND path=?").all(root, path) as Array<{ rid: number }>) {
      this.prep("DELETE FROM chunks WHERE rowid=? AND root=? AND path=?").run(r.rid, root, path);
    }
    this.prep("DELETE FROM item_rows WHERE root=? AND path=?").run(root, path);
    // kb-plane edges go only through their declarations: always this root's own (never shared across roots).
    this.deleteDecls(root, path);
    if (!keepGraph) {
      // Built-in outbound edges are name-keyed. Two index-driven statements (an OR across src/dst with a rel
      // filter defeats idx_edges_src/dst).
      this.prep(`DELETE FROM edges WHERE src IN (SELECT id FROM nodes WHERE (type='file' AND name=?1) OR (type='heading' AND path=?1)) AND rel IN ('child_of','links_to','references','has_tag')`).run(path);
      this.prep(`DELETE FROM edges WHERE dst IN (SELECT id FROM nodes WHERE type='heading' AND path=?1) AND rel IN ('child_of','links_to','references','has_tag')`).run(path);
      this.prep("DELETE FROM nodes WHERE type='heading' AND path=?").run(path);
    }
    this.prep("DELETE FROM properties WHERE root=? AND path=?").run(root, path);
    this.prep("DELETE FROM files WHERE root=? AND path=?").run(root, path);
  }
  /** Delete `(root,path)`'s declaration rows and every kb-plane edge left with no declaration. */
  private deleteDecls(root: string, path: string): void {
    const decls = this.prep("SELECT src_type, src_name, dst_type, dst_name, rel FROM graph_decls WHERE root=? AND path=?").all(root, path) as Array<{ src_type: string; src_name: string; dst_type: string; dst_name: string; rel: string }>;
    if (!decls.length) return;
    this.prep("DELETE FROM graph_decls WHERE root=? AND path=?").run(root, path);
    for (const d of decls) {
      if (this.prep("SELECT 1 FROM graph_decls WHERE src_type=? AND src_name=? AND dst_type=? AND dst_name=? AND rel=? LIMIT 1").get(d.src_type, d.src_name, d.dst_type, d.dst_name, d.rel)) continue;
      this.prep(
        `DELETE FROM edges WHERE rel=?5
           AND src=(SELECT id FROM nodes WHERE type=?1 AND name=?2)
           AND dst=(SELECT id FROM nodes WHERE type=?3 AND name=?4)`,
      ).run(d.src_type, d.src_name, d.dst_type, d.dst_name, d.rel);
    }
  }
  /** Distinct `(root, path)` of every file whose decls cite `curie` (`kb:cites` → entity). Reads `graph_decls` only. */
  declTargets(curie: string): Array<{ root: string; path: string }> {
    return this.prep("SELECT DISTINCT root, path FROM graph_decls WHERE rel = 'kb:cites' AND dst_type = 'entity' AND dst_name = ? ORDER BY root, path").all(curie) as Array<{ root: string; path: string }>;
  }
  /** A deleted file's node becomes a placeholder (path NULL) so inbound links keep their target. */
  demoteNode(path: string): void {
    this.prep("UPDATE nodes SET path=NULL WHERE type='file' AND name=?").run(path);
  }
  /** Remove path-less nodes (placeholders, tags) no edge references. */
  sweepPlaceholders(): number {
    const r = this.prep("DELETE FROM nodes WHERE path IS NULL AND id NOT IN (SELECT src FROM edges) AND id NOT IN (SELECT dst FROM edges)").run();
    return Number(r.changes);
  }
  /** `PRAGMA data_version` changes when ANOTHER connection commits to the file. */
  private dataVersion(): number {
    return Number((this.db.prepare("PRAGMA data_version").get() as { data_version: number }).data_version);
  }
  private mapVersion: number | null = null;
  /** Rebuild the `item_rows` record from `chunks` (25 ms on 3000 files / 40k chunks)
   *  and drop file state of files owning non-qualified (pre-fix) heading nodes so the
   *  walk re-chunks them. Runs at the start of this connection's first pass and of
   *  every pass after another connection committed (`data_version`), inside one
   *  BEGIN IMMEDIATE; a failure throws BEFORE any per-file delete. Cheap no-op
   *  otherwise. See change: fix-kb-index-integrity (D5). */
  reconcileChunkMap(): void {
    if (this.existingOnly) return;
    if (this.mapVersion !== null && this.dataVersion() === this.mapVersion) return;
    // The version is read INSIDE the write transaction: no other connection can commit between the
    // rebuild and the read, so `mapVersion` never claims a newer state than the rebuilt map.
    this.mapVersion = this.immediate((db) => {
      db.exec("DELETE FROM item_rows");
      db.exec("INSERT OR IGNORE INTO item_rows(root,path,rid) SELECT root, path, rowid FROM chunks");
      const LEGACY = "type='heading' AND path IS NOT NULL AND substr(name, 1, length(path) + 1) <> path || '#'";
      // Pre-fix (bare) heading nodes exist only after a rollback or a stale writer; skip the walk otherwise.
      if (db.prepare(`SELECT 1 FROM nodes WHERE ${LEGACY} LIMIT 1`).get()) {
        db.exec(`DELETE FROM files WHERE path IN (SELECT path FROM nodes WHERE ${LEGACY})`);
        // A bare node is shared by every file with that heading path and only its last writer owns
        // it: also re-chunk every file that has a chunk under such a bare node name.
        db.exec(`DELETE FROM files WHERE path IN (
          SELECT c.path FROM chunks c JOIN nodes n ON n.type='heading' AND n.name = c.heading_path
          WHERE n.path IS NOT NULL AND substr(n.name, 1, length(n.path) + 1) <> n.path || '#')`);
      }
      return Number((db.prepare("PRAGMA data_version").get() as { data_version: number }).data_version);
    });
  }

  deletePropertiesByPath(root: string, path: string) {
    this.db.prepare("DELETE FROM properties WHERE root=? AND path=?").run(root, path);
  }
  insertProperty(r: StorePropertyRow) {
    // INSERT OR IGNORE + UNIQUE(root,path,key,value) de-dups within-file duplicates.
    this.prep("INSERT OR IGNORE INTO properties(root,path,key,value,value_num,value_date,value_raw) VALUES(?,?,?,?,?,?,?)").run(r.root, r.path, r.key, r.value, r.valueNum, r.valueDate, r.valueRaw);
  }
  facets(keys: string[], opts: { root?: string; filters?: Filter[] } = {}): Record<string, Record<string, number>> {
    const out: Record<string, Record<string, number>> = {};
    if (!keys.length) return out;
    const where: string[] = [`key IN (${keys.map(() => "?").join(",")})`];
    const args: unknown[] = [...keys];
    if (opts.root) { where.push("o.root = ?"); args.push(opts.root); }
    const f = buildFilterClauses(opts.filters, "o");
    where.push(...f.clauses);
    args.push(...f.args);
    // Distinct FILES, not rows: two sources with the same relative path are two
    // files, so count distinct (root,path) — within-file duplicates already
    // collapse via the UNIQUE(root,path,key,value) index.
    const sql = `SELECT key, value, COUNT(DISTINCT root || char(31) || path) n FROM properties o WHERE ${where.join(" AND ")} GROUP BY key, value`;
    for (const r of this.db.prepare(sql).all(...(args as any[])) as any[]) {
      (out[r.key] ??= {})[r.value] = r.n as number;
    }
    return out;
  }
  getUserVersion(): number {
    return (this.db.prepare("PRAGMA user_version").get() as any).user_version as number;
  }
  setUserVersion(v: number) {
    // PRAGMA does not accept a bound parameter; v is an internal integer constant.
    this.db.exec(`PRAGMA user_version = ${Math.trunc(v)}`);
  }
  getMeta(k: string): string | null {
    const r = this.db.prepare("SELECT v FROM kb_meta WHERE k=?").get(k) as any;
    return r ? (r.v as string) : null;
  }
  setMeta(k: string, v: string) {
    this.db.prepare("INSERT INTO kb_meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run(k, v);
  }
  deleteMeta(k: string) {
    this.db.prepare("DELETE FROM kb_meta WHERE k=?").run(k);
  }

  /** Every source root that owns rows (files, chunk map, properties) or a gate/engine record.
   *  Run `reconcileChunkMap` first so `item_rows` covers every chunk. Seeding reads it to find
   *  the roots of a snapshot. See change: add-kb-worktree-seed (D3). */
  rootsPresent(): string[] {
    const out = new Set<string>();
    for (const sql of ["SELECT DISTINCT root AS r FROM files", "SELECT DISTINCT root AS r FROM item_rows", "SELECT DISTINCT root AS r FROM properties"]) {
      for (const row of this.db.prepare(sql).all() as Array<{ r: string | null }>) if (row.r != null) out.add(row.r);
    }
    for (const row of this.db.prepare("SELECT k FROM kb_meta WHERE k LIKE 'gate:%' OR k LIKE 'engine:%'").all() as Array<{ k: string }>) {
      out.add(row.k.slice(row.k.indexOf(":") + 1));
    }
    return [...out];
  }

  /** A path vanished from `root`: delete its rows there. Graph rows are keyed by relative path, so a path a
   *  surviving root also owns keeps them and that root's file state is invalidated (its next walk re-extracts
   *  the graph from its own content); otherwise the file node is demoted to a placeholder.
   *  See change: context-manager-kernel. */
  dropGonePath(root: string, path: string): void {
    const shared = this.prep("SELECT 1 FROM files WHERE path=? AND root<>? UNION ALL SELECT 1 FROM item_rows WHERE path=? AND root<>? LIMIT 1").get(path, root, path, root);
    this.deleteByPath(root, path, !!shared);
    if (shared) this.prep("UPDATE files SET mtime_ms=-1, sha256='' WHERE path=? AND root<>?").run(path, root);
    else this.demoteNode(path);
  }

  /** Remove every row a source `root` owns, in one transaction: per-path rows via `deleteByPath`
   *  (chunks, heading nodes, owned edges, properties, file state), the file node demoted to a
   *  placeholder (inbound links keep their target), its `gate:`/`engine:` records, then the
   *  unreferenced path-less nodes. Needs a complete `item_rows` (`reconcileChunkMap`). Graph rows are
   *  keyed by relative path: a path a surviving root also owns keeps them, and that root's file state is
   *  invalidated so its next walk re-extracts the graph from its own content.
   *  See change: add-kb-worktree-seed (D3). */
  dropRoot(root: string): void {
    this.immediate(() => {
      const paths = new Set<string>();
      for (const sql of ["SELECT path FROM files WHERE root=?", "SELECT DISTINCT path FROM item_rows WHERE root=?", "SELECT DISTINCT path FROM properties WHERE root=?", "SELECT DISTINCT path FROM graph_decls WHERE root=?"]) {
        for (const r of this.prep(sql).all(root) as Array<{ path: string }>) paths.add(r.path);
      }
      for (const p of paths) this.dropGonePath(root, p);
      this.prep("DELETE FROM kb_meta WHERE k=? OR k=?").run(`gate:${root}`, `engine:${root}`);
      this.sweepPlaceholders();
    });
  }

  /** Set every file's stored mtime of `roots` to -1 so the next walk re-hashes each file
   *  (content compare) instead of trusting an mtime recorded by another checkout. */
  invalidateMtimes(roots: string[]): void {
    for (const r of roots) this.prep("UPDATE files SET mtime_ms=-1 WHERE root=?").run(r);
  }

  insertChunk(c: Chunk) {
    const r = this.insertChunkRow(c);
    this.prep("INSERT OR IGNORE INTO item_rows(root,path,rid) VALUES(?,?,?)").run(c.root, c.path, Number(r.lastInsertRowid));
  }
  private insertChunkRow(c: Chunk) {
    return this.prep("INSERT INTO chunks(root,path,chunk_id,doc_type,parent_chunk_id,level,body_hash,heading_path,heading,body,start_line,end_line) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(c.root, c.path, c.chunkId, c.docType, c.parentChunkId, c.level, c.bodyHash, c.headingPath, c.heading, c.body, c.startLine ?? null, c.endLine ?? null);
  }
  addNode(n: GraphNode) {
    this.prep("INSERT INTO nodes(type,name,path) VALUES(?,?,?) ON CONFLICT(type,name) DO UPDATE SET path=COALESCE(excluded.path, nodes.path)").run(n.type, n.name, n.path);
  }
  /** Resolve an endpoint by `(type, name)`; an untyped (legacy) caller falls back to the bare-name lookup. */
  private nodeId(type: string | undefined, name: string): number | undefined {
    const r = (type ? this.prep("SELECT id FROM nodes WHERE type=? AND name=?").get(type, name) : this.prep("SELECT id FROM nodes WHERE name=? LIMIT 1").get(name)) as { id: number } | undefined;
    return r?.id;
  }
  addEdge(e: GraphEdge) {
    const src = this.nodeId(e.srcType, e.src);
    const dst = this.nodeId(e.dstType, e.dst);
    if (src === undefined || dst === undefined) return;
    this.prep("INSERT OR IGNORE INTO edges(src,dst,rel,weight) VALUES(?,?,?,?)").run(src, dst, e.rel, e.weight ?? 1);
  }
  /** Write one kb-plane edge declared by `(root, path)`: ensure both endpoints (path-less when new), the
   *  edge, and the ownership row. */
  addKbEdge(root: string, path: string, d: KbEdgeDecl): void {
    for (const [t, n] of [[d.srcType, d.srcName], [d.dstType, d.dstName]] as const) {
      this.prep("INSERT OR IGNORE INTO nodes(type,name,path) VALUES(?,?,NULL)").run(t, n);
    }
    this.addEdge({ src: d.srcName, srcType: d.srcType, dst: d.dstName, dstType: d.dstType, rel: d.rel });
    this.prep("INSERT OR IGNORE INTO graph_decls(root,path,src_type,src_name,dst_type,dst_name,rel) VALUES(?,?,?,?,?,?,?)").run(root, path, d.srcType, d.srcName, d.dstType, d.dstName, d.rel);
  }

  /** Porter stems for raw tokens, computed by SQLite's OWN tokenizer so they
   *  match what FTS5 actually indexed. A raw token is NOT a usable key into the
   *  vocab table: FTS5 stores `collaps`, and no prefix range anchored at
   *  `collapsed` can reach a key that sorts BEFORE it. The helper tables live in
   *  `temp.`, so this works against a read-only main DB. */
  private stemReady: boolean | null = null;
  private stemCache = new Map<string, string>();
  private stems(tokens: string[]): Map<string, string> {
    const out = new Map<string, string>();
    const missing = [...new Set(tokens.filter((t) => !this.stemCache.has(t)))];
    if (this.stemReady === null) {
      try {
        this.db.exec("CREATE VIRTUAL TABLE IF NOT EXISTS temp.kb_stem USING fts5(t, tokenize='porter unicode61')");
        this.db.exec("CREATE VIRTUAL TABLE IF NOT EXISTS temp.kb_stem_vocab USING fts5vocab(kb_stem, 'instance')");
        this.stemReady = true;
      } catch {
        this.stemReady = false;
      }
    }
    if (this.stemReady && missing.length) {
      try {
        this.db.exec("DELETE FROM temp.kb_stem");
        const ins = this.db.prepare("INSERT INTO temp.kb_stem(rowid, t) VALUES(?,?)");
        missing.forEach((t, i) => ins.run(i + 1, t));
        // 'instance' carries the source rowid, so each stem maps back to its token.
        for (const r of this.db.prepare("SELECT term, doc FROM temp.kb_stem_vocab").all() as any[]) {
          const tok = missing[(Number(r.doc) || 0) - 1];
          if (tok !== undefined) this.stemCache.set(tok, String(r.term));
        }
      } catch { /* stemming unavailable → fall back to the raw token below */ }
    }
    for (const t of tokens) out.set(t, this.stemCache.get(t) ?? t);
    return out;
  }

  /** Corpus document frequency for raw tokens, via the fts5vocab shadow table.
   *  Keys are exact porter stems (see `stems()`), so df is exact rather than a
   *  prefix over-estimate. `fts5vocab` is a live view over the FTS index, but
   *  `dfCache` is not — it is dropped on `commit()`/`deleteByPath`, the points at
   *  which an index batch can have moved the counts. Falls back to df=0 when the
   *  vocab table cannot be created (e.g. a read-only DB). */
  private dfCache = new Map<string, number>();
  private dfVersion: number | null = null;
  private vocabReady: boolean | null = null;
  private documentFrequencies(tokens: string[]): Map<string, number> {
    const out = new Map<string, number>();
    // Another connection's commit moves the counts without touching this handle's
    // own invalidation points: `data_version` is the cross-connection signal.
    const dv = this.dataVersion();
    if (this.dfVersion !== dv) {
      this.dfCache.clear();
      this.dfVersion = dv;
    }
    const stem = this.stems(tokens);
    const keys = [...new Set(tokens.map((t) => stem.get(t) as string))];
    const missing = keys.filter((k) => !this.dfCache.has(k));
    if (this.vocabReady === null) {
      try {
        if (this.existingOnly) {
          // A read-only handle must not write DDL into the saved index. Reuse the
          // persistent view if a writer already made one; otherwise a TEMP view
          // (connection-local; lives in the temp database, never in the saved file).
          const persisted = this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='chunks_vocab'").get();
          if (!persisted) {
            this.db.exec("CREATE VIRTUAL TABLE IF NOT EXISTS temp.chunks_vocab_ro USING fts5vocab(main, chunks, 'row')");
            this.vocabTable = "temp.chunks_vocab_ro";
          }
        } else {
          this.db.exec("CREATE VIRTUAL TABLE IF NOT EXISTS chunks_vocab USING fts5vocab(chunks, 'row')");
        }
        this.vocabReady = true;
      } catch {
        this.vocabReady = false;
      }
    }
    if (this.vocabReady && missing.length) {
      const ph = missing.map(() => "?").join(",");
      try {
        const rows = this.db.prepare(`SELECT term, doc FROM ${this.vocabTable} WHERE term IN (${ph})`).all(...missing) as any[];
        for (const k of missing) this.dfCache.set(k, 0); // absent term = df 0
        for (const r of rows) this.dfCache.set(String(r.term), Number(r.doc) || 0);
      } catch { /* vocab unusable → leave uncached, treated as df 0 below */ }
    }
    for (const t of tokens) out.set(t, this.dfCache.get(stem.get(t) as string) ?? 0);
    return out;
  }

  /** IDF weights for the given tokens over the current corpus. */
  private idf(tokens: string[]): Map<string, number> {
    const n = Math.max(1, this.counts().chunks);
    const df = this.documentFrequencies(tokens);
    const out = new Map<string, number>();
    for (const t of tokens) out.set(t, Math.log(1 + n / (1 + (df.get(t) ?? 0))));
    return out;
  }

  search(query: string, opts: SearchOpts = {}): KbHit[] {
    // Coerce numerics that get interpolated into SQL (bm25 weights, LIMIT) to
    // finite, bounded numbers — never trust raw config/flag values in a SQL string.
    const num = (v: unknown, dflt: number, min: number, max: number): number => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
    };
    const fw = opts.fieldWeights;
    const w = {
      headingPath: num(fw?.headingPath, 8, 0, 1000),
      heading: num(fw?.heading, 4, 0, 1000),
      body: num(fw?.body, 1, 0, 1000),
    };
    const limit = num(opts.limit, 10, 1, 1000);
    const wantDedup = opts.dedup !== false;
    const wantSourceDedup = opts.sourceDedup !== false;
    // Coverage rerank is opt-IN: measured a net regression on the bundled
    // fixtures. See openspec/changes/fix-kb-search-retrieval-quality/measurements.md.
    const wantCoverage = opts.coverageRerank === true;
    // Source dedup collapses many sections of one file into one slot, so a pool
    // sized at `limit` would starve the page — fetch a multiple of `limit`
    // (design D2), still bounded by the pre-existing 4000 ceiling.
    const fetch = Math.min(4000, wantSourceDedup ? limit * 6 : wantDedup ? limit * 4 : limit);
    const qterms = tokenize(query);

    // --- one BM25 pass, optionally restricted to a doc-type lane -------------
    const pass = (match: string, docType?: string, depth = fetch): any[] => {
      const where: string[] = ["chunks MATCH ?"];
      const args: any[] = [match];
      if (opts.root) { where.push("root = ?"); args.push(opts.root); }
      if (docType) { where.push("doc_type = ?"); args.push(docType); }
      // path-prefix restriction pushed into SQL (git scope `kind` filter): the
      // LIMIT below must see only matching paths or the page cannot fill.
      if (opts.pathPrefix?.length) {
        where.push(`(${opts.pathPrefix.map(() => "path LIKE ? ESCAPE '\\'").join(" OR ")})`);
        args.push(...opts.pathPrefix.map((p) => `${p.replace(/[\\%_]/g, "\\$&")}%`));
      }
      // excluded (root, prefix) pairs pushed into SQL, like `pathPrefix`; absent/empty → no clause
      for (const ex of opts.excludePaths ?? []) {
        // `instr` is exact: case-sensitive and wildcard-free (`LIKE` folds ASCII case, so `lessons/` would also hide `Lessons/`)
        where.push("NOT (root = ? AND instr(path, ?) = 1)");
        args.push(ex.root, ex.pathPrefix);
      }
      // structured facet filters (opt-in; absent → no clause → identical query)
      const ff = buildFilterClauses(opts.filters, "chunks");
      where.push(...ff.clauses);
      args.push(...ff.args);
      const sql = `SELECT root, path, chunk_id chunkId, doc_type docType, body_hash bodyHash,
      parent_chunk_id parentChunkId, heading_path headingPath, heading, body,
      bm25(chunks, 0,0,0,0,0,0,0, ${w.headingPath}, ${w.heading}, ${w.body}, 0,0) score,
      snippet(chunks, 9, '[', ']', ' … ', 12) snippet
      FROM chunks WHERE ${where.join(" AND ")} ORDER BY score LIMIT ${depth}`;
      return this.db.prepare(sql).all(...args) as any[];
    };

    // --- query expansion ------------------------------------------------------
    // PRF is engine-side (design D4) and is applied ONLY with coverage rerank on:
    // expanding an OR-query deepens the very dilution the rerank exists to cure
    // (measured: PRF alone P@5 0.366 → 0.297).
    const mode = opts.queryExpansion ?? "off";
    let match = toMatch(expandQuery(query, opts));
    if (!match) return [];
    let extraTerms: string[] = [];
    if (mode === "prf" && wantCoverage) {
      extraTerms = this.prfTerms(query, qterms, pass(match, opts.docType), opts);
      if (extraTerms.length) match = toMatch(`${query} ${extraTerms.join(" ")}`);
    }

    // --- lanes ----------------------------------------------------------------
    // An `agents` chunk is 3.2% of the index and ~3x longer than a `doc` chunk,
    // so BM25 length normalisation buries the per-file record layer ~30:1. The
    // fix is engine-side: rank an `agents` lane separately and interleave a
    // reserved share of the page (design D3). An explicit docType bypasses it.
    const laneShare = opts.docType ? 0 : Math.min(1, Math.max(0, Number(opts.laneQuota ?? 0.5) || 0));
    // Dense fusion (change: add-omni-embedding-retrieval, design D5): hydrate the caller's precomputed
    // candidates and RRF-fuse them into each lane's BM25 pool BEFORE the page steps below, which then
    // run unchanged. No candidates (or all stale) → `denseRows` is empty and every line below is the
    // lexical path, untouched.
    const denseRows = opts.dense?.length ? this.hydrateDense(opts.dense, opts) : [];
    const mainRows = this.fuseDense(pass(match, opts.docType), opts.docType ? denseRows.filter((r) => r.docType === opts.docType) : denseRows, opts);
    // Same depth as the main lane. A shallower pool would be cheaper only in
    // theory: `doc_type` is an UNINDEXED FTS5 column, so this pass scans the
    // whole match set regardless of LIMIT. It would, however, make
    // `suppressedSections` depend on WHICH lane surfaced a source — an `agents`
    // file with more matching sections than the shallow pool would under-report.
    const agentsRows = laneShare > 0 ? this.fuseDense(pass(match, "agents"), denseRows.filter((r) => r.docType === "agents"), opts) : [];

    // The lead rule (design D2) compares each lane's best RAW BM25(+proximity)
    // score. Neither MMR nor `coverageRerank` mutates `score` — they only
    // reorder — and the capture below is a MIN over the lane, so it is
    // reorder-invariant by construction. Reading `hits[0].score` instead would
    // NOT be: `coverageRerank` fully re-sorts, so its head is not the
    // best-scoring candidate. The min is what makes the position moot.
    const bodies = new Map<string, string>();
    // Proximity time budget (design D2): one running total for both lanes,
    // charged only with time spent inside proximityDelta; rows arrive in BM25
    // order, so once it is spent the remaining rows score plain BM25.
    // Proximity is a BM25-scale adjustment; fused scores are rescaled RRF, so it is skipped for a fused pool.
    const proximityOn = !!opts.proximityBoost && qterms.length >= 2 && denseRows.length === 0;
    const proximityBudget = num(opts.proximityBudgetMs, PROXIMITY_BUDGET_MS, 0, 60000);
    let proximitySpentMs = 0;
    let proximityExamined = 0;
    let proximitySkipped = 0;
    const lane = (rows: any[], captureRawBest?: (best: number) => void): KbHit[] => {
      let hits: KbHit[] = rows.map((r) => {
        bodies.set(r.chunkId, r.body);
        let score = r.score;
        if (proximityOn) {
          proximityExamined++;
          if (proximitySpentMs >= proximityBudget) proximitySkipped++;
          else {
            const t0 = performance.now();
            score += proximityDelta(qterms, r.body);
            proximitySpentMs += performance.now() - t0;
          }
        }
        return { root: r.root, path: r.path, headingPath: r.headingPath, chunkId: r.chunkId, docType: r.docType, score, snippet: r.snippet, parentChunkId: r.parentChunkId } as KbHit & { parentChunkId: string | null };
      });

      if (wantDedup) {
        // exact-content collapse; prefer higher-priority root, then best score.
        // Runs FIRST so `akaPaths` is computed against the full candidate set —
        // source dedup then operates over already-collapsed hits (design D1).
        const prio = opts.rootPriority ?? {};
        const byChunk = new Map<string, any>(rows.map((r) => [r.chunkId, r]));
        const groups = new Map<string, KbHit[]>();
        for (const h of hits) {
          const key = byChunk.get(h.chunkId).bodyHash;
          (groups.get(key) ?? groups.set(key, []).get(key)!).push(h);
        }
        hits = [];
        for (const g of groups.values()) {
          g.sort((a, b) => (prio[b.root] ?? 0) - (prio[a.root] ?? 0) || a.score - b.score);
          const head = g[0];
          if (g.length > 1) head.akaPaths = g.slice(1).map((x) => x.path);
          hits.push(head);
        }
        hits.sort((a, b) => a.score - b.score);
      }

      if (wantSourceDedup) {
        // One slot per (root, path); representative = best (lowest) BM25 score;
        // the rest become a per-source count the render surfaces.
        const groups = new Map<string, KbHit[]>();
        for (const h of hits) {
          const key = `${h.root}\u001f${h.path}`;
          (groups.get(key) ?? groups.set(key, []).get(key)!).push(h);
        }
        hits = [];
        for (const g of groups.values()) {
          g.sort((a, b) => a.score - b.score);
          const head = g[0];
          head.suppressedSections = g.length - 1;
          hits.push(head);
        }
        hits.sort((a, b) => a.score - b.score);
      }

      if (captureRawBest && hits.length) captureRawBest(hits.reduce((b, h) => Math.min(b, h.score), Number.POSITIVE_INFINITY));

      // lexical MMR diversity (Tier A)
      const div = opts.diversity;
      if (div?.enabled) hits = mmr(hits, bodies, div.lambda, fetch);
      if (wantCoverage) hits = this.coverageRerank(hits, bodies, qterms, extraTerms);
      return hits;
    };

    // Lead-slot rule (change fix-kb-search-lane-composition, design D1/D2). The
    // running-share quota cannot ever take slot 1 — `(0+1)/(0+1) <= share` is
    // false for every share < 1 — so rank 1 gets its own knob. `0` = off.
    const leadMargin = Math.min(1, Math.max(0, Number(opts.laneLeadMargin ?? 0) || 0));
    let mainBest = Number.NaN;
    let reservedBest = Number.NaN;
    const main = lane(mainRows, (b) => { mainBest = b; });
    let hits: KbHit[];
    if (laneShare > 0 && agentsRows.length) {
      const reserved = lane(agentsRows, (b) => { reservedBest = b; });
      // Sign-safe relative margin: scores are negative and ascending-better, so
      // a ratio test would invert across the sign boundary. At margin 1 this
      // reduces to `r0 <= 0` — an unconditional lead, the documented degenerate
      // endpoint.
      // NOTE the decision/pick asymmetry under `coverageRerank` (default OFF):
      // the decision reads the lane's raw BEST, while the pick is
      // `reserved[0]` — the lane's own head, which a coverage re-sort may have
      // moved off that best. Deliberate: the lane's internal ordering is the
      // lane's business, and the rule only decides WHICH lane leads. Both
      // knobs are opt-in, so the interaction is spot-checked (D6), not shipped.
      const leadFirst =
        leadMargin > 0 &&
        Number.isFinite(mainBest) &&
        Number.isFinite(reservedBest) &&
        reservedBest - mainBest <= leadMargin * Math.abs(mainBest);
      hits = interleaveLanes(main, reserved, laneShare, limit, wantSourceDedup, leadFirst);
    } else {
      hits = main.slice(0, limit);
    }

    if (proximitySkipped > 0) {
      console.warn(`[kb] proximity budget ${proximityBudget}ms exhausted; ${proximitySkipped} of ${proximityExamined} rows scored without proximity`);
    }

    // optional cross-encoder rerank (Tier C): no-op without an injected reranker
    if (opts.rerank) {
      const rer = opts.reranker;
      if (rer) {
        const reranked = rer(query, hits);
        // search() is sync; only a sync reranker can reorder here. An async
        // reranker (Promise) is ignored — keep BM25 order rather than wipe hits.
        if (!(reranked instanceof Promise)) hits = reranked;
      }
      // no reranker present → clean no-op, BM25 order preserved
    }

    // parent small-to-big (Tier B, on by default)
    if (opts.expandParent) {
      for (const h of hits) {
        const pc = (h as any).parentChunkId as string | null;
        if (!pc) continue;
        const parent = this.getChunkById(h.root, pc);
        if (parent && parent.chunkId !== h.chunkId) {
          // Collapse to headingPath only: root/path/docType dup the child (same
          // file by construction), score is a constant 0, snippet repeats
          // headingPath, chunkId is not a tool refetch key. See change: slim-kb-search-output.
          h.parent = { headingPath: parent.headingPath };
        }
      }
    }
    // drop internal parentChunkId from hits
    return hits.map(({ ...h }) => { delete (h as any).parentChunkId; return h; });
  }

  /** Look up the dense candidates' chunks under the same root / path-prefix / facet filters as a
   *  lexical pass. Candidates whose `(root, chunkId)` is not in the index are dropped (stale
   *  vectors between `kb index` and `kb embed`). One scan: `chunk_id` is an UNINDEXED FTS column,
   *  so per-candidate lookups would each scan the table. Rows carry `denseRank` (best rank wins). */
  private hydrateDense(dense: NonNullable<SearchOpts["dense"]>, opts: SearchOpts): any[] {
    const wanted = new Map<string, number>();
    for (const d of dense) {
      const key = `${d.root}\u001f${d.chunkId}`;
      const prev = wanted.get(key);
      if (prev === undefined || d.rank < prev) wanted.set(key, d.rank);
    }
    const ids = [...new Set(dense.map((d) => d.chunkId))];
    if (!ids.length) return [];
    const where: string[] = [`chunk_id IN (${ids.map(() => "?").join(",")})`];
    const args: any[] = [...ids];
    if (opts.root) { where.push("root = ?"); args.push(opts.root); }
    if (opts.pathPrefix?.length) {
      where.push(`(${opts.pathPrefix.map(() => "path LIKE ? ESCAPE '\\'").join(" OR ")})`);
      args.push(...opts.pathPrefix.map((p) => `${p.replace(/[\\%_]/g, "\\$&")}%`));
    }
    const ff = buildFilterClauses(opts.filters, "chunks");
    where.push(...ff.clauses);
    args.push(...ff.args);
    const rows = this.db
      .prepare(`SELECT root, path, chunk_id chunkId, doc_type docType, body_hash bodyHash, parent_chunk_id parentChunkId, heading_path headingPath, heading, body FROM chunks WHERE ${where.join(" AND ")}`)
      .all(...args) as any[];
    const out: any[] = [];
    for (const r of rows) {
      const rank = wanted.get(`${r.root}\u001f${r.chunkId}`);
      if (rank === undefined) continue;
      const flat = String(r.body).replace(/\s+/g, " ").trim();
      out.push({ ...r, denseRank: rank, score: 0, snippet: flat.length > 160 ? `${flat.slice(0, 160)} …` : flat });
    }
    return out.sort((a, b) => a.denseRank - b.denseRank);
  }

  /** Reciprocal-rank fusion of one lane's BM25 rows (rank = BM25 order) with its dense rows.
   *  `score` stays on the BM25 convention (lower = better, negative) and on its scale: the fused
   *  values are rescaled so the best row carries the lane's best |BM25|. Every downstream step
   *  (exact dedup, MMR's relevance/diversity trade-off, the lane-lead margin) was tuned on that
   *  scale and therefore keeps its meaning. Rows are returned best-first. */
  private fuseDense(lex: any[], dense: any[], opts: SearchOpts): any[] {
    if (!dense.length) return lex;
    const fk = Math.max(1e-9, Number(opts.omni?.fusion?.k ?? 60) || 60);
    const dwRaw = Number(opts.omni?.fusion?.denseWeight ?? 1);
    const dw = Number.isFinite(dwRaw) && dwRaw >= 0 ? dwRaw : 1;
    const merged = new Map<string, any>();
    lex.forEach((r, i) => merged.set(`${r.root}\u001f${r.chunkId}`, { ...r, lexRank: i + 1 }));
    for (const d of dense) {
      const hit = merged.get(`${d.root}\u001f${d.chunkId}`);
      if (hit) hit.denseRank = d.denseRank;
      else merged.set(`${d.root}\u001f${d.chunkId}`, { ...d });
    }
    const rrf = (r: any) => (r.lexRank ? 1 / (fk + r.lexRank) : 0) + (r.denseRank ? dw / (fk + r.denseRank) : 0);
    const rows = [...merged.values()].map((r) => ({ r, f: rrf(r) }));
    rows.sort((a, b) => b.f - a.f || (a.r.lexRank ?? Infinity) - (b.r.lexRank ?? Infinity) || (a.r.denseRank ?? Infinity) - (b.r.denseRank ?? Infinity));
    const top = rows[0].f;
    const lexBest = lex.reduce((m, r) => Math.max(m, Math.abs(r.score)), 0);
    const scale = top > 0 ? (lexBest > 0 ? lexBest : 1) / top : 0;
    return rows.map(({ r, f }) => ({ ...r, score: f > 0 ? -(f * scale) : 0 }));
  }

  /** Resolve a node argument to ids: exact name first (file path, qualified
   *  `<file>#<heading path>`, tag); else, when it carries no `#`, every heading node
   *  whose heading-path part equals it (union over files). Exact comparison via the
   *  node's own `path`, never LIKE. See change: fix-kb-index-integrity (D4). */
  private resolveNodeIds(name: string): number[] {
    const exact = this.prep("SELECT id FROM nodes WHERE name = ?").all(name) as Array<{ id: number }>;
    if (exact.length || name.includes("#")) return exact.map((r) => r.id);
    return (
      this.prep(
        "SELECT id FROM nodes WHERE type='heading' AND path IS NOT NULL AND substr(name, 1, length(path) + 1) = path || '#' AND substr(name, length(path) + 2) = ?",
      ).all(name) as Array<{ id: number }>
    ).map((r) => r.id);
  }
  neighbors(node: string, depth: number, rel?: string): GraphNode[] {
    const seeds = this.resolveNodeIds(node);
    if (!seeds.length) return [];
    const ph = seeds.map(() => "?").join(",");
    // `kb:cites` is an inert vocabulary citation: never traversed unless asked for (design D6).
    const relClause = rel ? "AND e.rel = ?" : "AND e.rel <> 'kb:cites'";
    const sql = `
      WITH RECURSIVE reach(id, d) AS (
        SELECT id, 0 FROM nodes WHERE id IN (${ph})
        UNION
        SELECT e.dst, r.d+1 FROM edges e JOIN reach r ON e.src = r.id
        WHERE r.d < ? ${relClause}
      )
      SELECT DISTINCT n.type, n.name, n.path FROM reach JOIN nodes n USING(id) WHERE n.id NOT IN (${ph})`;
    const params: unknown[] = [...seeds, depth];
    if (rel) params.push(rel);
    params.push(...seeds);
    return (this.db.prepare(sql).all(...(params as any[])) as any[]).map((r) => ({ type: r.type, name: r.name, path: r.path }));
  }
  /** One graph node row by its (type, name) identity, or null. See change: context-manager-kernel. */
  getNode(type: GraphNode["type"], name: string): GraphNode | null {
    const r = this.prep("SELECT type, name, path FROM nodes WHERE type=? AND name=?").get(type, name) as GraphNode | undefined;
    return r ? { type: r.type, name: r.name, path: r.path } : null;
  }
  backlinks(node: string, rel?: string): GraphNode[] {
    const targets = this.resolveNodeIds(node);
    if (!targets.length) return [];
    const ph = targets.map(() => "?").join(",");
    const sql = `SELECT DISTINCT n.type, n.name, n.path FROM edges e
      JOIN nodes n ON e.src = n.id WHERE e.dst IN (${ph}) AND e.src NOT IN (${ph}) AND ${rel ? "e.rel = ?" : "e.rel <> 'kb:cites'"}`;
    const params: unknown[] = [...targets, ...targets];
    if (rel) params.push(rel);
    return (this.db.prepare(sql).all(...(params as any[])) as any[]).map((r) => ({ type: r.type, name: r.name, path: r.path }));
  }
  /** Fetch a chunk by path (+ optional section). A path-only fetch of a
   *  multi-chunk file returns the FIRST chunk plus a `suppressedSections` count
   *  — it must never silently hand back one arbitrary slice of N (design D7). */
  getChunk(root: string, path: string, headingPath?: string): Chunk | null {
    if (headingPath) {
      const r = this.db.prepare("SELECT * FROM chunks WHERE root=? AND path=? AND heading_path=? LIMIT 1").get(root, path, headingPath) as any;
      return r ? rowToChunk(r) : null;
    }
    const r = this.db.prepare("SELECT * FROM chunks WHERE root=? AND path=? ORDER BY rowid LIMIT 1").get(root, path) as any;
    if (!r) return null;
    const n = (this.db.prepare("SELECT COUNT(*) n FROM chunks WHERE root=? AND path=?").get(root, path) as any).n as number;
    return { ...rowToChunk(r), suppressedSections: Math.max(0, n - 1) };
  }

  /** Distinct chunk roots (source ids) in the index — remote roots included,
   *  unlike the filesystem-only `resolvedSources`. See change: fix-kb-get-roots-and-guard. */
  listRoots(): string[] {
    return (this.db.prepare("SELECT DISTINCT root FROM chunks ORDER BY root").all() as any[]).map((r) => r.root);
  }

  /** Section lookup for a fetch: exact `heading_path` first (first match only,
   *  as `getChunk`); else, when `section` has no ` > `, every chunk of the file
   *  whose LAST heading equals it, in document order. Exact suffix comparison,
   *  no LIKE. `getChunk` keeps its exact semantics. See change: fix-kb-get-roots-and-guard (D3). */
  getChunkBySection(root: string, path: string, section: string): Chunk[] {
    const exact = this.db.prepare("SELECT * FROM chunks WHERE root=? AND path=? AND heading_path=? ORDER BY rowid LIMIT 1").get(root, path, section) as any;
    if (exact) return [rowToChunk(exact)];
    if (section.includes(" > ")) return [];
    return (
      this.db
        .prepare("SELECT * FROM chunks WHERE root=? AND path=? AND substr(heading_path, -(length(?) + 3)) = ' > ' || ? ORDER BY rowid")
        .all(root, path, section, section) as any[]
    ).map(rowToChunk);
  }

  /** Every chunk of `root`, grouped by path, document order within a path. One scan —
   *  the per-path `getChunks` is O(chunks) each (UNINDEXED columns), so a bulk reader
   *  (`kb embed` unit enumeration) must use this. See change: add-omni-embedding-retrieval. */
  listChunks(root: string): Chunk[] {
    return (this.db.prepare("SELECT * FROM chunks WHERE root=? ORDER BY path, rowid").all(root) as any[]).map(rowToChunk);
  }

  /** All chunks of a file in document order — the non-truncating companion to a
   *  path-only `getChunk`. */
  getChunks(root: string, path: string): Chunk[] {
    return (this.db.prepare("SELECT * FROM chunks WHERE root=? AND path=? ORDER BY rowid").all(root, path) as any[]).map(rowToChunk);
  }

  /** Rerank by IDF-weighted coverage of the ORIGINAL query terms, BM25 as the
   *  tiebreak. PRF-appended terms count at half weight so expansion can never
   *  dominate the sort (design D4). */
  private coverageRerank(hits: KbHit[], bodies: Map<string, string>, qterms: string[], extraTerms: string[]): KbHit[] {
    if (!qterms.length || hits.length < 2) return hits;
    const all = [...qterms, ...extraTerms];
    const idf = this.idf(all);
    const cov = new Map<string, number>();
    for (const h of hits) {
      const toks = new Set(tokenize(`${h.headingPath} ${bodies.get(h.chunkId) ?? ""}`));
      let c = 0;
      for (const t of qterms) if (hasStem(toks, t)) c += idf.get(t) ?? 0;
      for (const t of extraTerms) if (hasStem(toks, t)) c += 0.5 * (idf.get(t) ?? 0);
      cov.set(h.chunkId, c);
    }
    return [...hits].sort((a, b) => (cov.get(b.chunkId)! - cov.get(a.chunkId)!) || a.score - b.score);
  }

  /** RM3-style pseudo-relevance feedback: mine the top candidates of a first
   *  pass for terms absent from the query and below the corpus-frequency
   *  ceiling, rank by freq × IDF, return the top `terms` (design D4). */
  private prfTerms(query: string, qterms: string[], firstPass: any[], opts: SearchOpts): string[] {
    const cfg = opts.prf ?? {};
    const want = Math.max(0, Math.trunc(cfg.terms ?? 6));
    const topK = Math.max(1, Math.trunc(cfg.topK ?? 10));
    const ceiling = Math.min(1, Math.max(0, cfg.dfCeiling ?? 0.1));
    // RM3 needs a feedback SET. When the first pass returns only a handful of
    // candidates the "top-k relevant" docs are simply the whole corpus, so the
    // mined terms carry no discriminating signal and only dilute the OR-query.
    if (!want || firstPass.length < MIN_FEEDBACK_DOCS) return [];
    const seen = new Set(qterms);
    const freq = new Map<string, number>();
    for (const r of firstPass.slice(0, topK)) {
      for (const t of tokenize(`${r.headingPath} ${r.body}`)) {
        if (seen.has(t)) continue;
        freq.set(t, (freq.get(t) ?? 0) + 1);
      }
    }
    // Bound the df round trip: only the most frequent feedback candidates.
    const cands = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([t]) => t);
    if (!cands.length) return [];
    const n = Math.max(1, this.counts().chunks);
    const df = this.documentFrequencies(cands);
    return cands
      .filter((t) => (df.get(t) ?? 0) / n <= ceiling)
      .map((t) => [t, (freq.get(t) ?? 0) * Math.log(1 + n / (1 + (df.get(t) ?? 0)))] as const)
      .sort((a, b) => b[1] - a[1])
      .slice(0, want)
      .map(([t]) => t);
  }
  getChunkById(root: string, chunkId: string): Chunk | null {
    const r = this.db.prepare("SELECT * FROM chunks WHERE root=? AND chunk_id=? LIMIT 1").get(root, chunkId) as any;
    return r ? rowToChunk(r) : null;
  }
  counts() {
    const c = (q: string) => (this.db.prepare(q).get() as any).n as number;
    return {
      files: c("SELECT COUNT(*) n FROM files"),
      chunks: c("SELECT COUNT(*) n FROM chunks"),
      nodes: c("SELECT COUNT(*) n FROM nodes"),
      edges: c("SELECT COUNT(*) n FROM edges"),
    };
  }
}

/** Minimum first-pass candidates before PRF mining is meaningful (design D4). */
const MIN_FEEDBACK_DOCS = 5;

const STOP = new Set("the for and how what with you your does can from that this are into use using get set all a an of to in on is be as it or by at do".split(" "));
/** Case/compat folds `unicode61` performs that `toLowerCase` does not (design D1 rule 1). */
const FOLD_EXCEPTIONS: Record<string, string> = {
  "\u017f": "s", "\u1e9b": "s", "\u03c2": "\u03c3", "\u00b5": "\u03bc", "\u03d0": "\u03b2", "\u03d1": "\u03b8",
  "\u03d5": "\u03c6", "\u03d6": "\u03c0", "\u03f0": "\u03ba", "\u03f1": "\u03c1", "\u03f5": "\u03b5", "\u1fbe": "\u03b9",
};
const ASCII_ONLY = /^[\x00-\x7f]*$/;
const ASCII_LETTER = /^[A-Za-z]$/;
const NONSPACING_MARK = /^\p{Mn}$/u;
const COMBINING_MARK = /^\p{M}$/u;

/** Fold one non-ASCII code point as `unicode61` remove_diacritics=1 does (D1 rules 1–3). */
function foldChar(ch: string): string {
  const ex = FOLD_EXCEPTIONS[ch];
  if (ex !== undefined) return ex;
  if (NONSPACING_MARK.test(ch)) return "";
  const d = ch.normalize("NFD");
  if (d.length === 2 && ASCII_LETTER.test(d[0]) && COMBINING_MARK.test(d[1])) return d[0];
  return ch;
}

/** Case + diacritic fold mirroring the index's `unicode61` normalization (pre-stemming).
 *  Fold first, lowercase last (so `İ` folds before toLowerCase expands it); the
 *  final-sigma fixup undoes toLowerCase's context-sensitive `Σ→ς`. */
function fold(s: string): string {
  if (ASCII_ONLY.test(s)) return s.toLowerCase();
  return s.replace(/[^\x00-\x7f]/gu, foldChar).toLowerCase().replace(/\u03c2/g, "\u03c3");
}

/** Folded runs of ≥2 Unicode letters/digits, no stopword filter (design D2).
 *  Tokens are PRE-stemming: look them up in the FTS vocab only via `stems()`/MATCH.
 *  @internal */
export function rawTokens(s: string): string[] {
  return fold(s).match(/[\p{L}\p{N}]{2,}/gu) ?? [];
}

/** Stopword-filtered `rawTokens()`. @internal */
export function tokenize(s: string): string[] {
  return rawTokens(s).filter((t) => !STOP.has(t));
}

function rowToChunk(r: any): Chunk {
  const c: Chunk = { root: r.root, path: r.path, chunkId: r.chunk_id, headingPath: r.heading_path, heading: r.heading, level: r.level, parentChunkId: r.parent_chunk_id, docType: r.doc_type, body: r.body, bodyHash: r.body_hash };
  // Optional line anchors: absent (NULL) for markdown chunks — keep them off the
  // object entirely so a markdown chunk round-trips byte-identically.
  if (r.start_line != null) c.startLine = Number(r.start_line);
  if (r.end_line != null) c.endLine = Number(r.end_line);
  return c;
}

/** Query expansion (Tier C). synonym = curated glossary; off/agent =
 *  pass-through (the caller already reformulated). `prf` is NOT handled here:
 *  it needs a first retrieval pass, so `search()` owns it (design D4).
 *  No model dependency. */
function expandQuery(query: string, opts: SearchOpts): string {
  const mode = opts.queryExpansion ?? "off";
  if (mode !== "synonym" || !opts.synonyms) return query;
  const extra: string[] = [];
  for (const t of tokenize(query)) for (const syn of opts.synonyms[t] ?? []) extra.push(syn);
  return extra.length ? `${query} ${extra.join(" ")}` : query;
}

/** Stem-tolerant membership: FTS5 indexes porter stems while `tokenize()`
 *  yields raw tokens, so `collapsed` must count as covering `collapse`.
 *  The prefix arm is bounded to a shared stem of at least STEM_MIN characters —
 *  an unbounded prefix test saturates coverage (every candidate "covers" every
 *  short term) and collapses the rerank into noise. */
const STEM_MIN = 4;
function hasStem(tokens: Set<string>, term: string): boolean {
  if (tokens.has(term)) return true;
  if (term.length < STEM_MIN) return false;
  for (const t of tokens) {
    if (t.length < STEM_MIN) continue;
    if (t.startsWith(term) || term.startsWith(t)) return true;
  }
  return false;
}

/** Interleave a reserved-share lane with the unrestricted lane (design D3).
 *  A source already emitted by either lane is never repeated, and a lane that
 *  runs dry yields its remaining slots to the other. */
function interleaveLanes(main: KbHit[], reserved: KbHit[], share: number, limit: number, dedupSources: boolean, leadFirst = false): KbHit[] {
  const out: KbHit[] = [];
  const seen = new Set<string>();
  let mi = 0;
  let ri = 0;
  let taken = 0;
  // The lanes overlap (the unrestricted lane also sees `agents` chunks), so a
  // source taken by one lane is skipped in the other — but only when the caller
  // asked for source dedup at all.
  const next = (arr: KbHit[], i: number): number => {
    if (!dedupSources) return i;
    while (i < arr.length && seen.has(`${arr[i].root}\u001f${arr[i].path}`)) i++;
    return i;
  };
  while (out.length < limit) {
    mi = next(main, mi);
    ri = next(reserved, ri);
    const mHas = mi < main.length;
    const rHas = ri < reserved.length;
    if (!mHas && !rHas) break;
    // Slot 1 is decided by the lead rule; slots 2..N by the running share.
    // The lead pick is an ordinary reserved take — it increments `taken` and
    // populates `seen`, so slot 2 then reads `2/2 = 1 > share` and yields.
    const wantReserved = rHas && (!mHas || (out.length === 0 && leadFirst) || (taken + 1) / (out.length + 1) <= share);
    const pick = wantReserved ? reserved[ri++] : main[mi++];
    if (wantReserved) taken++;
    if (dedupSources) seen.add(`${pick.root}\u001f${pick.path}`);
    out.push(pick);
  }
  return out;
}

/** Proximity/in-order boost: reward hits whose query terms appear close and in
 *  query order in the body. Returns a delta to ADD to the bm25 score (negative
 *  = better). bm25 is asc (lower=better), so a good proximity lowers the score. */
export function proximityDelta(queryTerms: string[], body: string): number {
  if (queryTerms.length < 2) return 0;
  const best = minInOrderSpan(queryTerms, body);
  if (!isFinite(best)) return 0;
  // window 1..~40 → delta 0..-2 (closer = bigger boost); normalise -0 to +0
  const d = -Math.max(0, 2 - best / 20);
  return d === 0 ? 0 : d;
}

/** Smallest in-order span (last position − first position) of a chain hitting
 *  every query term in query order; `Infinity` when a term is missing.
 *  Exported for tests only (not re-exported from the package index). */
export function minInOrderSpan(queryTerms: string[], body: string): number {
  const tokens = rawTokens(body);
  const pos: Record<string, number[]> = Object.create(null);
  tokens.forEach((t, i) => { (pos[t] ??= []).push(i); });
  const lists: number[][] = [];
  for (const q of queryTerms) {
    const arr = pos[q];
    if (!arr) return Infinity;
    lists.push(arr);
  }
  // A non-decreasing chain's span telescopes to p_last − p_first, and for a
  // fixed first position the earliest admissible successor per term (≥, so a
  // repeated query term may reuse a position) minimises p_last. Exact and
  // O(|pos[q0]| · k · log n). See change: bound-kb-proximity-search (design D1).
  let best = Infinity;
  for (const p0 of lists[0]) {
    let cur = p0;
    for (let i = 1; i < lists.length; i++) {
      const arr = lists[i];
      const j = lowerBound(arr, cur);
      if (j === arr.length) return best; // cur only grows with p0: no later start fits
      cur = arr[j];
      if (cur - p0 >= best) break;
    }
    if (cur - p0 < best) best = cur - p0;
    if (best === 0) break;
  }
  return best;
}

/** First index in ascending `arr` with `arr[i] >= x` (`arr.length` if none). */
function lowerBound(arr: number[], x: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Lexical MMR diversification over an already-ranked list. */
function mmr(ranked: KbHit[], bodies: Map<string, string>, lambda: number, limit: number): KbHit[] {
  if (ranked.length <= limit) return ranked;
  const tok = (h: KbHit) => new Set(tokenize(bodies.get(h.chunkId) ?? h.headingPath));
  const sets = new Map<string, Set<string>>();
  ranked.forEach((h) => sets.set(h.chunkId, tok(h)));
  const jaccard = (a: Set<string>, b: Set<string>) => {
    let inter = 0;
    for (const t of a) if (b.has(t)) inter++;
    const uni = a.size + b.size - inter;
    return uni ? inter / uni : 0;
  };
  const out: KbHit[] = [ranked[0]];
  const remaining = ranked.slice(1);
  while (out.length < limit && remaining.length) {
    let bestI = 0;
    let bestScore = -Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const h = remaining[i];
      const rel = -h.score; // higher bm25-relevance = better
      let maxSim = 0;
      for (const o of out) maxSim = Math.max(maxSim, jaccard(sets.get(h.chunkId)!, sets.get(o.chunkId)!));
      const score = lambda * rel - (1 - lambda) * maxSim;
      if (score > bestScore) { bestScore = score; bestI = i; }
    }
    out.push(remaining.splice(bestI, 1)[0]);
  }
  return out;
}
