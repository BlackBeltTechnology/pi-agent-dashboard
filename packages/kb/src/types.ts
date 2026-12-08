// Core types + the KbStore abstraction (design §2.5).
// Storage engine is accessed ONLY through KbStore — never via direct SQL in
// the chunker/indexer/search/CLI — so a future Turso/Tantivy or better-sqlite3
// backend is a swap, not a rewrite.

export type DocType = "doc" | "agents" | "source-md";

/** A structural (heading) chunk of a markdown file (design §3). */
export interface Chunk {
  root: string; // configured source root id (relative or label)
  path: string; // relative path within the source, portable
  chunkId: string; // stable id within file (e.g. "<sha8>:<ordinal>")
  headingPath: string; // breadcrumb: "A > B > C"
  heading: string; // leaf heading
  level: number; // 0 = preamble/file, 1..6 = ATX depth
  parentChunkId: string | null;
  docType: DocType;
  body: string; // section text (breadcrumb is indexed via columns, not prepended)
  bodyHash: string; // sha256 of trimmed body (exact-content dedup)
  /** 1-based inclusive line anchors into the source file. Populated by the
   *  AsciiDoc chunker; absent for markdown chunks (adoc-first extension,
   *  design D3a). See change: asciidoc-support. */
  startLine?: number;
  endLine?: number;
  /** Further sections of this file NOT returned by this fetch. Set by a
   *  path-only `getChunk` so it can never silently truncate a multi-chunk file
   *  (design D7). Absent/0 = this is the whole story. */
  suppressedSections?: number;
}

type GraphNodeType = "file" | "heading" | "tag" | "entity";
export interface GraphNode {
  type: GraphNodeType;
  name: string; // canonical label (headingPath for headings, path for files)
  path: string | null;
}
/** Built-in (Tier-1) relations; kb-plane relations are CURIE strings (`kb:dependsOn`, `skos:broader`, …). */
type BuiltinRel = "child_of" | "links_to" | "references" | "has_tag";
export interface GraphEdge {
  src: string; // node name
  dst: string; // node name
  /** Endpoint kinds. Every edge write resolves `(type, name)`; omitted = legacy name-only lookup. */
  srcType?: GraphNodeType;
  dstType?: GraphNodeType;
  rel: BuiltinRel | (string & {});
  weight?: number;
}

/** One kb-plane edge a file declares (typed keys, never rowids). See change: add-kb-semantic-annotation-plane (D3). */
export interface KbEdgeDecl {
  srcType: GraphNodeType;
  srcName: string;
  dstType: GraphNodeType;
  dstName: string;
  rel: string;
}

// ── kb: annotation block (design §3, §10 D1) ─────────────────────────────────
export type KbStatus = "proposed" | "approved" | "rejected";
export type KbSource = "llm" | "human" | "deterministic";
export type KbBlockErrorCode =
  | "inline-value"
  | "duplicate-kb-key"
  | "flow-collection"
  | "tab-indentation"
  | "depth"
  | "list-size"
  | "byte-size"
  | "duplicate-key"
  | "syntax"
  | "schema";
/** Where a parsed `kb:` item came from, so writers can keep it byte-for-byte (design §4 "preserved verbatim"). */
export interface KbItemSource {
  /** 1-based FILE lines of the item's dash line and its last content line (inclusive). */
  first: number;
  last: number;
  /** Column of the item's `-` and of its keys. */
  dashIndent: number;
  keyIndent: number;
  /** The item's raw (LF-split) lines `first..last`, comments and quoting included. */
  raw: string[];
}
export interface KbEntity {
  id: string;
  type: string;
  label?: string;
  status: KbStatus;
  confidence?: number;
  source: KbSource;
  pinned?: boolean;
  primary?: boolean;
  /** 1-based FILE line of the item's first line (diagnostics only). */
  line: number;
  /** 1-based FILE line of the item's `status:` key (review edits rewrite exactly that line). */
  statusLine?: number;
  /** Source slice; set by the parser, absent on writer-built items. */
  src?: KbItemSource;
}
export interface KbRelation {
  subject?: string;
  predicate: string;
  object: string;
  status: KbStatus;
  confidence?: number;
  source: KbSource;
  pinned?: boolean;
  line: number;
  statusLine?: number;
  src?: KbItemSource;
}
interface KbAnnotator {
  model?: string;
  ontologyVersion?: string;
  contentHash?: string;
  annotatedAt?: string;
  [extra: string]: unknown;
}
export interface KbAnnotationBlock {
  annotator?: KbAnnotator;
  entities: KbEntity[];
  relations: KbRelation[];
}
export type KbBlockResult = { ok: true; block: KbAnnotationBlock } | { ok: false; code: KbBlockErrorCode; reason: string; line: number };

/** Trust label over a hit's DOX-row subject set (verdict.ts, arm A of
 *  add-kb-trust-verdicts-and-search-guard). A trust LABEL, never a relevance
 *  signal — verdicts SHALL NOT reorder results. */
export type VerdictLabel = "FRESH" | "STALE" | "MOVED" | "GONE" | "UNVERIFIED";

/** Per-label subject counts over the CHECKED set, plus the total number of
 *  resolvable subjects the section documents — a capped check (SUBJECT_CAP 8)
 *  is never indistinguishable from a full one. */
export interface VerdictCounts {
  fresh: number;
  stale: number;
  moved: number;
  gone: number;
  unverified: number;
  checked: number;
  total: number;
}

export interface HitVerdict {
  label: VerdictLabel; // worst-of the checked subjects
  counts: VerdictCounts;
  /** Successor paths (cwd-relative) for MOVED subjects, when any. */
  movedTo?: string[];
}

export interface KbHit {
  root: string;
  path: string;
  headingPath: string;
  chunkId: string;
  docType: DocType;
  score: number; // lower = more relevant (BM25 convention)
  snippet: string;
  akaPaths?: string[]; // duplicate copies collapsed by dedup
  /** Further matching sections of this same source collapsed by source-level
   *  dedup (design D1). 0 = this source matched exactly once. */
  suppressedSections?: number;
  parent?: { headingPath: string } | null; // small-to-big parent context (expand.parent); display-only, NOT a refetch key; non-recursive
  /** Trust verdict over the hit's resolvable DOX-row subjects (verdict.ts).
   *  null = the hit documents no resolvable subject; absent = enrichment
   *  disabled. Label-only — ordering is byte-identical with it on or off. */
  verdict?: HitVerdict | null;
  /** Opt-in content-coverage score (0..1): share of query terms present in the
   *  subject files. Default OFF (uncalibrated); separate from the verdict. */
  coverage?: number;
}

/** A pluggable reranker: rescoring BM25 top-k. Default = none (no-op). */
export type Reranker = (query: string, candidates: KbHit[]) => Promise<KbHit[]> | KbHit[];

/** Structured frontmatter facet filter (add-kb-frontmatter-structural-indexing).
 *  Values are always parameter-bound. `type` selects the range column for
 *  gte/lte: number → value_num, date → value_date, string/omitted → value. */
export interface Filter {
  key: string;
  op: "eq" | "in" | "gte" | "lte";
  value?: string | number;
  values?: Array<string | number>;
  type?: "string" | "number" | "date";
}

/** A property row persisted for a file's facet frontmatter. */
export interface StorePropertyRow {
  root: string;
  path: string;
  key: string;
  value: string; // normalized (lowercased/trimmed)
  valueNum: number | null;
  valueDate: string | null;
  valueRaw: string;
}

/** A precomputed dense-retrieval candidate handed to `store.search` via
 *  `SearchOpts.dense`. `rank` is 1-based within the dense list. Plain data so it
 *  structured-clones into the query worker. See change: add-omni-embedding-retrieval. */
export interface DenseCandidate {
  root: string;
  chunkId: string;
  rank: number;
}

/** The `omni` slice of the config that a search needs (see `searchOptsFromConfig`).
 *  `fusion` is read by the store's RRF; the rest by `hybridSearch`. */
export interface OmniSearchOpts {
  enabled: boolean;
  model: string;
  unit: "chunk" | "file" | "row" | "fused";
  candidateK: number;
  queryTimeoutMs: number;
  fusion: { k: number; denseWeight: number };
}

export interface SearchOpts {
  limit?: number;
  root?: string;
  docType?: DocType;
  dedup?: boolean; // exact-content collapse (default true)
  sourceDedup?: boolean; // collapse to one hit per (root, path) (default true; design D1)
  /** Share of the result page reserved for `doc_type='agents'` (0..1). 0 disables
   *  the lane quota. Ignored when the caller passes an explicit `docType`. */
  laneQuota?: number;
  /** Relative score margin (0..1) letting the reserved `agents` lane take slot 1
   *  when `r0 - m0 <= margin * |m0|` on raw BM25(+proximity) scores. `0` = off
   *  and byte-identical to the pre-change interleave. Inert without a reserved
   *  lane (explicit `docType`, or `laneQuota: 0`).
   *  See change: fix-kb-search-lane-composition. */
  laneLeadMargin?: number;
  /** IDF-weighted coverage rerank (design D4). Opt-IN: default OFF, because it
   *  measured a net regression on the bundled fixtures. Gates PRF expansion. */
  coverageRerank?: boolean;
  prf?: { terms?: number; topK?: number; dfCeiling?: number }; // PRF tuning (design D4)
  fieldWeights?: { headingPath: number; heading: number; body: number };
  rootPriority?: Record<string, number>; // root id → priority (higher = preferred on dedup)
  proximityBoost?: boolean; // Tier A: in-order/proximity aux ranker
  /** Wall-time budget (ms) for the proximity stage of ONE search, shared by both
   *  lanes; rows past it score plain BM25. Store-internal guard + test seam, not a
   *  config option. Default `PROXIMITY_BUDGET_MS`, clamped to [0, 60000].
   *  See change: bound-kb-proximity-search (design D2). */
  proximityBudgetMs?: number;
  diversity?: { enabled: boolean; lambda: number }; // Tier A: lexical MMR
  expandParent?: boolean; // Tier B: attach parent section/file context
  expandGraph?: boolean; // Tier B: pull neighbors/backlinks (opt-in)
  rerank?: boolean; // Tier C: cross-encoder rerank (off by default; no-op without model)
  reranker?: Reranker; // injected reranker; if absent, --rerank is a clean no-op
  queryExpansion?: "off" | "prf" | "synonym" | "agent";
  synonyms?: Record<string, string[]>; // curated glossary for synonym expansion
  filters?: Filter[]; // structured frontmatter facet filters (opt-in; no-op when absent)
  /** Restrict hits to paths starting with any of these prefixes, pushed into the
   *  SQL WHERE so the page fills from SQL, not by post-filtering a LIMITed pool.
   *  Git scope only (`kind` filter). See change: add-kb-git-forge-scope (G1). */
  pathPrefix?: string[];
  /** Drop rows whose `root` is `root` AND whose path starts with `pathPrefix`, in the SQL WHERE
   *  of every BM25 pass (before ranking and before the page is cut). Absent or empty = no clause,
   *  byte-identical SQL. See change: context-manager-kernel (K4). */
  excludePaths?: { root: string; pathPrefix: string }[];
  /** Precomputed dense candidates (rank-ordered). When present and non-empty the
   *  store hydrates them (dropping stale ids), RRF-fuses them with the BM25 pool
   *  and runs its unchanged page steps. Absent/empty → the lexical path, byte-identical.
   *  The store never computes embeddings. See change: add-omni-embedding-retrieval (D5). */
  dense?: DenseCandidate[];
  /** Hybrid settings (config `omni`). Ignored by `store.search` apart from
   *  `omni.fusion`, and only when `dense` is passed — so `kb_search` stays lexical. */
  omni?: OmniSearchOpts;
}

/** Minimal raw-connection surface handed to `KbStore.immediate` callbacks. Lets
 *  the git scope keep its own tables (`git_meta`, `git_lease`, `git_comments`) in
 *  the same transaction as the kb chunk writers. */
interface RawStmt {
  run(...params: any[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  get(...params: any[]): any;
  all(...params: any[]): any[];
}
export interface RawDb {
  prepare(sql: string): RawStmt;
  exec(sql: string): void;
}

export interface FileState {
  mtimeMs: number;
  sha256: string;
}

/** The storage seam. Default impl = SqliteFtsStore over node:sqlite. */
export interface KbStore {
  // schema lifecycle
  init(): void;
  begin(): void;
  commit(): void;
  rollback(): void;
  close(): void;

  // change detection
  getFileState(root: string, path: string): FileState | null;
  setFileState(root: string, path: string, state: FileState): void;
  listPaths(root: string): string[];
  /** Delete exactly the rows owned by `path` (chunks, heading nodes, outbound edges, properties,
   *  file state); the FILE node is kept so inbound edges survive a re-chunk. */
  deleteByPath(root: string, path: string): void;
  /** A deleted file's node becomes a placeholder (path NULL). */
  demoteNode?(path: string): void;
  /** `path` vanished from `root`: delete its rows there, but keep the path-keyed graph rows a surviving root's
   *  file at the same relative path still needs (that root is re-extracted on its next walk); else demote. */
  dropGonePath?(root: string, path: string): void;
  /** Remove path-less nodes (placeholders, tags) that no edge references. */
  sweepPlaceholders?(): number;
  /** Rebuild the per-file chunk-rowid record when stale (start of a pass). */
  reconcileChunkMap?(): void;

  // indexing
  insertChunk(c: Chunk): void;
  addNode(n: GraphNode): void;
  addEdge(e: GraphEdge): void;
  /** Record + write one kb-plane edge declared by `(root, path)` (ensures both endpoints). Optional capability. */
  addKbEdge?(root: string, path: string, d: KbEdgeDecl): void;
  // frontmatter structural indexing (optional — additive backend capability)
  insertProperty?(row: StorePropertyRow): void;
  deletePropertiesByPath?(root: string, path: string): void;
  facets?(keys: string[], opts?: { root?: string; filters?: Filter[] }): Record<string, Record<string, number>>;
  getUserVersion?(): number;
  setUserVersion?(v: number): void;
  getMeta?(k: string): string | null;
  setMeta?(k: string, v: string): void;
  deleteMeta?(k: string): void;

  // git-scope capabilities (optional — additive backend capabilities; the git
  // scope reports `unavailable: store backend lacks git support` without them).
  // See change: add-kb-git-forge-scope (G1).
  /** Run `fn` inside BEGIN IMMEDIATE … COMMIT on the store's own connection
   *  (ROLLBACK on throw). `fn` MUST be synchronous. */
  immediate?<T>(fn: (db: RawDb) => T): T;
  /** Replace the chunks and OUTBOUND edges of `path`; keep its node and every
   *  inbound edge (unlike `deleteByPath`). */
  replaceItem?(root: string, path: string, chunks: Chunk[], outboundEdges: GraphEdge[]): void;
  /** Create a placeholder node so an edge to a not-yet-indexed target survives. */
  ensureNode?(id: string): void;
  /** Indexed item paths of `root` starting with `prefix`, at most `max`. */
  findPathsByPrefix?(root: string, prefix: string, max: number): string[];
  /** Run a read-only `fn` against the raw connection (no transaction, no write lock). */
  read?<T>(fn: (db: RawDb) => T): T;

  // query
  search(query: string, opts?: SearchOpts): KbHit[];
  neighbors(node: string, depth: number, rel?: string): GraphNode[];
  backlinks(node: string, rel?: string): GraphNode[];
  getChunk(root: string, path: string, headingPath?: string): Chunk | null;
  /** Distinct chunk roots (source ids), remote roots included. */
  listRoots?(): string[];
  /** Exact heading path, else unique-last-heading candidates (see SqliteFtsStore). */
  getChunkBySection?(root: string, path: string, section: string): Chunk[];
  getChunkById(root: string, chunkId: string): Chunk | null;

  // stats
  counts(): { files: number; chunks: number; nodes: number; edges: number };
}
