// Vector plane (change: add-omni-embedding-retrieval, design D4): a SEPARATE
// node:sqlite file (`<kbdb>.vec.db`) holding embedding BLOBs, plus brute-force
// cosine kNN over a lazily loaded Float32 slab per (model, unit). No native
// SQLite extension, no new dependency. The search/eval layers talk to the
// `VectorStore` interface only, so a different backend is a swap.
import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** Embedding unit kinds (`media` = non-markdown items, written by `kb embed --media`). */
export type VectorUnit = "chunk" | "file" | "row" | "fused" | "media";

/** Full identity of one vector (design D4): model + unit kind + source root (or
 *  media set) + source path + a unit id unique within that path for that kind. */
export interface VectorKey {
  model: string;
  unit: VectorUnit;
  root: string;
  path: string;
  unitId: string;
}

/** Everything about a vector except the vector itself. */
export interface VectorMeta extends VectorKey {
  docType: string | null;
  /** `text` for markdown units; `image` | `pdf-page` | `audio` | `video` for media. */
  modality: string;
  mediaSet: string | null;
  startS: number | null;
  endS: number | null;
  label: string | null;
  /** The kb chunk this vector resolves to for fusion (markdown units); null for media. */
  chunkId: string | null;
  contentHash: string;
  dim: number;
}

/** A vector to store. Unset metadata defaults to markdown-unit values. */
export interface VectorRecord extends VectorKey, Partial<Omit<VectorMeta, keyof VectorKey | "contentHash" | "dim">> {
  contentHash: string;
  vec: Float32Array;
}

export interface VectorHit extends VectorMeta {
  /** Cosine similarity (higher = closer). */
  score: number;
}

/** Metadata pre-filter applied BEFORE ranking, so the requested K comes from the filtered set. */
export interface VectorFilter {
  docType?: string;
  root?: string;
  modality?: string;
  mediaSet?: string;
}

export interface VectorStore {
  /** Insert or replace vectors in ONE transaction. Normalises each vector to unit L2. */
  upsert(records: VectorRecord[]): void;
  remove(keys: VectorKey[]): void;
  /** Metadata of every vector of `model` (optionally one `unit`) — no vector payload. */
  list(model: string, unit?: VectorUnit): VectorMeta[];
  /** Top-`k` by cosine over ONE model's vectors of the given unit kind(s). Never mixes models. */
  knn(model: string, unit: VectorUnit | VectorUnit[], query: Float32Array, k: number, filter?: VectorFilter): VectorHit[];
  /** Dimension recorded for `model`, or null when it has no vectors. */
  modelDim(model: string): number | null;
  close(): void;
}

/** The vector plane sits next to the lexical index, never inside it. */
export function vecDbPath(kbDbPath: string): string {
  return `${kbDbPath}.vec.db`;
}

/** Raised when the vector plane cannot be opened/read (absent, corrupt). */
export class VectorPlaneError extends Error {
  readonly file: string;
  constructor(message: string, file: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "VectorPlaneError";
    this.file = file;
  }
}

const DDL = `
CREATE TABLE IF NOT EXISTS vectors (
  model TEXT NOT NULL, unit TEXT NOT NULL, root TEXT NOT NULL, path TEXT NOT NULL, unit_id TEXT NOT NULL,
  doc_type TEXT, modality TEXT NOT NULL DEFAULT 'text', media_set TEXT,
  start_s REAL, end_s REAL, label TEXT, chunk_id TEXT,
  content_hash TEXT NOT NULL, dim INTEGER NOT NULL, vec BLOB NOT NULL,
  PRIMARY KEY (model, unit, root, path, unit_id)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS vec_models (model TEXT PRIMARY KEY, dim INTEGER NOT NULL, validated_json TEXT);
`;

const META_COLS = "model, unit, root, path, unit_id, doc_type, modality, media_set, start_s, end_s, label, chunk_id, content_hash, dim";

function rowToMeta(r: any): VectorMeta {
  return {
    model: r.model, unit: r.unit, root: r.root, path: r.path, unitId: r.unit_id,
    docType: r.doc_type ?? null, modality: r.modality, mediaSet: r.media_set ?? null,
    startS: r.start_s ?? null, endS: r.end_s ?? null, label: r.label ?? null, chunkId: r.chunk_id ?? null,
    contentHash: r.content_hash, dim: Number(r.dim),
  };
}

/** One (model, unit) slab: contiguous Float32 vectors + interned filter columns. */
interface Slab {
  dim: number;
  n: number;
  vecs: Float32Array;
  metas: VectorMeta[];
  docType: Int32Array;
  root: Int32Array;
  modality: Int32Array;
  mediaSet: Int32Array;
  dict: Map<string, number>;
}

export interface SqliteVectorStoreOpts {
  /** Create the file when absent (writers). Readers pass `false` and get a
   *  `VectorPlaneError` instead of an empty database being created. Default true. */
  create?: boolean;
}

export class SqliteVectorStore implements VectorStore {
  private db: DatabaseSync;
  private slabs = new Map<string, Slab>();
  private dataVersion = -1;
  private stmts = new Map<string, ReturnType<DatabaseSync["prepare"]>>();

  readonly path: string;
  constructor(path: string, opts: SqliteVectorStoreOpts = {}) {
    this.path = path;
    const memory = path === ":memory:";
    if (!memory && opts.create === false && !existsSync(path)) throw new VectorPlaneError(`vector plane not built: ${path} (run \`kb embed\`)`, path);
    try {
      if (!memory) mkdirSync(dirname(path), { recursive: true });
      this.db = new DatabaseSync(path);
      this.db.exec("PRAGMA busy_timeout=5000");
      if (!memory) this.db.exec("PRAGMA journal_mode=WAL");
      this.db.exec(DDL);
    } catch (e) {
      throw new VectorPlaneError(`vector plane unusable: ${path}: ${(e as Error).message}`, path, { cause: e });
    }
  }

  private prep(sql: string) {
    let s = this.stmts.get(sql);
    if (!s) { s = this.db.prepare(sql); this.stmts.set(sql, s); }
    return s;
  }

  upsert(records: VectorRecord[]): void {
    if (!records.length) return;
    const ins = this.prep(
      `INSERT OR REPLACE INTO vectors(model, unit, root, path, unit_id, doc_type, modality, media_set, start_s, end_s, label, chunk_id, content_hash, dim, vec)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    );
    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const r of records) {
        const dim = r.vec.length;
        const known = this.prep("SELECT dim FROM vec_models WHERE model=?").get(r.model) as { dim: number } | undefined;
        if (known && Number(known.dim) !== dim) throw new Error(`model ${r.model} has dim ${known.dim}; got a ${dim}-d vector`);
        if (!known) this.prep("INSERT INTO vec_models(model, dim) VALUES (?,?)").run(r.model, dim);
        const v = normalised(r.vec);
        const blob = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
        ins.run(r.model, r.unit, r.root, r.path, r.unitId, r.docType ?? null, r.modality ?? "text", r.mediaSet ?? null, r.startS ?? null, r.endS ?? null, r.label ?? null, r.chunkId ?? null, r.contentHash, dim, blob);
      }
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    for (const r of records) this.slabs.delete(slabKey(r.model, r.unit));
  }

  remove(keys: VectorKey[]): void {
    if (!keys.length) return;
    const del = this.prep("DELETE FROM vectors WHERE model=? AND unit=? AND root=? AND path=? AND unit_id=?");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const k of keys) del.run(k.model, k.unit, k.root, k.path, k.unitId);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    for (const k of keys) this.slabs.delete(slabKey(k.model, k.unit));
  }

  list(model: string, unit?: VectorUnit): VectorMeta[] {
    const rows = unit
      ? this.prep(`SELECT ${META_COLS} FROM vectors WHERE model=? AND unit=?`).all(model, unit)
      : this.prep(`SELECT ${META_COLS} FROM vectors WHERE model=?`).all(model);
    return (rows as any[]).map(rowToMeta);
  }

  modelDim(model: string): number | null {
    const r = this.prep("SELECT dim FROM vec_models WHERE model=?").get(model) as { dim: number } | undefined;
    return r ? Number(r.dim) : null;
  }

  knn(model: string, unit: VectorUnit | VectorUnit[], query: Float32Array, k: number, filter: VectorFilter = {}): VectorHit[] {
    this.refreshIfForeignWrite();
    const q = normalised(query);
    const top: Array<{ score: number; slab: Slab; i: number }> = [];
    const want = Math.max(0, Math.trunc(k));
    if (!want) return [];
    for (const u of Array.isArray(unit) ? unit : [unit]) {
      const slab = this.slab(model, u);
      if (!slab || slab.dim !== q.length) continue;
      const fd = filter.docType === undefined ? -2 : (slab.dict.get(`d:${filter.docType}`) ?? -1);
      const fr = filter.root === undefined ? -2 : (slab.dict.get(`r:${filter.root}`) ?? -1);
      const fm = filter.modality === undefined ? -2 : (slab.dict.get(`m:${filter.modality}`) ?? -1);
      const fs = filter.mediaSet === undefined ? -2 : (slab.dict.get(`s:${filter.mediaSet}`) ?? -1);
      if (fd === -1 || fr === -1 || fm === -1 || fs === -1) continue; // filter value absent from this slab → nothing can match
      const { vecs, dim, n } = slab;
      let floor = top.length === want ? top[want - 1].score : -Infinity; // worst kept score once `top` is full
      for (let i = 0; i < n; i++) {
        if (fd !== -2 && slab.docType[i] !== fd) continue;
        if (fr !== -2 && slab.root[i] !== fr) continue;
        if (fm !== -2 && slab.modality[i] !== fm) continue;
        if (fs !== -2 && slab.mediaSet[i] !== fs) continue;
        const score = dot(vecs, i * dim, q, dim);
        if (top.length === want && score <= floor) continue;
        insertTop(top, { score, slab, i }, want);
        if (top.length === want) floor = top[want - 1].score;
      }
    }
    return top.map((t) => ({ ...t.slab.metas[t.i], score: t.score }));
  }

  close(): void {
    this.slabs.clear();
    this.stmts.clear();
    this.db.close();
  }

  /** Another connection committed since we cached → cached slabs may be stale. */
  private refreshIfForeignWrite(): void {
    const dv = Number((this.prep("PRAGMA data_version").get() as { data_version: number }).data_version);
    if (dv !== this.dataVersion) {
      this.dataVersion = dv;
      this.slabs.clear();
    }
  }

  private slab(model: string, unit: VectorUnit): Slab | null {
    const key = slabKey(model, unit);
    const hit = this.slabs.get(key);
    if (hit) return hit;
    const rows = this.prep(`SELECT ${META_COLS}, vec FROM vectors WHERE model=? AND unit=? ORDER BY root, path, unit_id`).all(model, unit) as any[];
    if (!rows.length) return null;
    const dim = Number(rows[0].dim);
    const n = rows.length;
    const vecs = new Float32Array(n * dim);
    const bytes = new Uint8Array(vecs.buffer);
    const dict = new Map<string, number>();
    const code = (prefix: string, v: string | null): number => {
      if (v === null) return -3;
      const k = `${prefix}:${v}`;
      let c = dict.get(k);
      if (c === undefined) { c = dict.size; dict.set(k, c); }
      return c;
    };
    const slab: Slab = { dim, n, vecs, metas: new Array(n), docType: new Int32Array(n), root: new Int32Array(n), modality: new Int32Array(n), mediaSet: new Int32Array(n), dict };
    rows.forEach((r, i) => {
      const blob = r.vec as Uint8Array;
      bytes.set(blob.subarray(0, dim * 4), i * dim * 4);
      slab.metas[i] = rowToMeta(r);
      slab.docType[i] = code("d", r.doc_type ?? null);
      slab.root[i] = code("r", r.root);
      slab.modality[i] = code("m", r.modality);
      slab.mediaSet[i] = code("s", r.media_set ?? null);
    });
    this.slabs.set(key, slab);
    return slab;
  }
}

const slabKey = (model: string, unit: string) => `${model}\u001f${unit}`;

function normalised(v: Float32Array): Float32Array {
  let s = 0;
  for (let i = 0; i < v.length; i++) s += v[i] * v[i];
  const out = new Float32Array(v.length);
  const inv = s > 0 ? 1 / Math.sqrt(s) : 0;
  for (let i = 0; i < v.length; i++) out[i] = v[i] * inv;
  return out;
}

/** Dot product of `a[off..off+dim)` with `b`, unrolled over four independent accumulators. */
function dot(a: Float32Array, off: number, b: Float32Array, dim: number): number {
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
  let j = 0;
  for (; j + 3 < dim; j += 4) {
    s0 += a[off + j] * b[j];
    s1 += a[off + j + 1] * b[j + 1];
    s2 += a[off + j + 2] * b[j + 2];
    s3 += a[off + j + 3] * b[j + 3];
  }
  for (; j < dim; j++) s0 += a[off + j] * b[j];
  return s0 + s1 + s2 + s3;
}

/** Insert into a descending-by-score list capped at `cap`. */
function insertTop<T extends { score: number }>(top: T[], item: T, cap: number): void {
  let p = top.length;
  while (p > 0 && top[p - 1].score < item.score) p--;
  if (p >= cap) return;
  top.splice(p, 0, item);
  if (top.length > cap) top.pop();
}
