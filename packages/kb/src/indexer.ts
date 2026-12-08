// Indexer: walk a filesystem source, layered mtime→sha256 change detection,
// structural chunking, Tier-1 graph extraction, transactional upsert (design §5).
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { chunkAsciiDoc } from "./adoc-chunker.js";
import { chunkMarkdown } from "./chunker.js";
import { buildMeta, buildProperties, DEFAULT_FACET_KEYS, DEFAULT_SEARCHABLE_KEYS, type FacetKeyConfig, textOutsideKb } from "./frontmatter.js";
import { type GitignoreMatcher, loadGitignoreMatcherForTargets, loadGitignoreMatcherYielding } from "./gitignore.js";
import { emitKbPlane, normalizeLink } from "./kb-emit.js";
import { assertNoStalePromotion, assertSnapshotCurrent, KbPromotionInProgress, loadOntology, Ontology, type OntologySnapshot, type OntologySource, readCheckpoint } from "./ontology.js";
import type { DocType, KbStore } from "./types.js";

export interface IndexSource {
  root: string; // label/id stored on chunks
  dir: string; // absolute directory to walk
  include?: (rel: string) => boolean;
  /** Source kind. Absent = filesystem. Only filesystem sources may mint Tier-1a / lesson edges
   *  (design §10 D4). */
  kind?: "filesystem" | "npm" | "git" | "https";
}
export interface IndexOptions {
  force?: boolean;
  indexAgentsFiles?: boolean; // AGENTS.md / CLAUDE.md
  includeSourceMarkdown?: boolean; // *.md in source dirs → doc_type 'source-md'
  include?: string[]; // glob patterns to include
  exclude?: string[]; // glob patterns to exclude
  extensions?: string[]; // e.g. [".md"]
  frontmatter?: { searchableKeys: string[]; facetKeys: FacetKeyConfig[] }; // structural indexing routing
  /** Honour `.gitignore` in the walk (design D3, fix-dox-lint-blind-rows).
   *  Default true — makes the long-declared `respectGitignore` config real.
   *  A source dir absent from a fresh clone must not be indexed. */
  respectGitignore?: boolean;
  /** Project boundary for the gitignore up-walk (usually the resolved cwd).
   *  Omit to seed the pattern stack from the `.git` root discovered upward. */
  cwd?: string;
  /** Called once per walked file (before its work). The atomic first-index builder
   *  uses it to refresh its live-build marker on a clock (a timer cannot fire inside
   *  a synchronous batch). See change: fix-kb-index-integrity (D2). */
  heartbeat?: () => void;
  /** Called once inside the FIRST batch's transaction (after `begin`, before any file work).
   *  `beginForcedSource` uses it to clear the source's engine record atomically with the first
   *  rewritten rows. See change: add-kb-worktree-seed (D6). */
  onFirstBatch?: () => void;
  /** Stops the pass at the next file boundary by throwing `KbIndexAborted`; the open batch is
   *  rolled back, already-committed batches stay (a re-run is idempotent). Optional, additive.
   *  See change: throttle-kb-reindex (D3). */
  signal?: AbortSignal;
  /** Called once per committed batch (after the commit) with the source root and files done / walked
   *  total. Never fires for an empty source. Optional, additive. See change: throttle-kb-reindex (D3). */
  onProgress?: (p: { root: string; done: number; total: number }) => void;
  /** Frozen ontology snapshot for this pass (every kb-plane emission uses it; its hash is checked against
   *  the promote checkpoint at pass start and per batch). Absent → the shipped default ontology.
   *  See change: add-kb-semantic-annotation-plane (D2). */
  ontology?: OntologySnapshot;
  /** Where `ontology` was loaded from: each batch verifies the snapshot is still the on-disk ontology. */
  ontologySource?: OntologySource;
  /** Promotion workers only: every batch requires THIS checkpoint to still be pending (another writer finishing it
   *  first makes the rest of this pass a no-op). */
  expectCheckpoint?: { curie: string; next: string };
  /** Sink for `kb index: ignored/rejected kb: …` diagnostics (default: `console.warn` → stderr). */
  diagnostics?: (line: string) => void;
  /** Files per committed batch (default {@link YIELD_EVERY}). Test seam for abort/progress boundaries. */
  batchSize?: number;
}
/** Thrown by `indexSource` when `IndexOptions.signal` aborts the pass. Not a data error. */
export class KbIndexAborted extends Error {
  constructor() {
    super("kb index aborted");
    this.name = "KbIndexAborted";
  }
}
export interface IndexStats {
  scanned: number;
  changed: number;
  deleted: number;
  chunks: number;
  parseFailures?: number; // files whose frontmatter block was present but did not parse
  missing?: boolean; // source dir did not exist → skipped (degrade, not abort)
}

const sha = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");
const DEFAULT_EXCLUDE = /(^|\/)(node_modules|\.git|\.worktrees|dist|build|\.next|coverage|\.kb)(\/|$)/;
/** Selectable source extensions. Widened together with `config.ts` defaults and
 *  the per-extension chunker dispatch (design D4) — widening one gate alone
 *  indexes zero extra files. */
const SELECTABLE_RE = /\.(md|mdx|markdown|adoc|asciidoc)$/i;
const ADOC_RE = /\.(adoc|asciidoc)$/i;
/** Extension strip for the meta-chunk heading fallback. Reached only when a file
 *  HAS frontmatter/attributes but no title; an AsciiDoc header always carries a
 *  doctitle, so a headerless `.adoc` gets its `guide`-style heading from the
 *  chunker's own file-name fallback, not from here. */
const TITLE_EXT_RE = /\.(md|mdx|markdown|adoc|asciidoc)$/i;

/** Files processed between event-loop yields + batch commits. A long synchronous
 *  walk would otherwise pin the single Node thread for its whole duration, so a
 *  concurrent `/stats` reader could never observe `indexing:true` (no spinner)
 *  and would see no live progress. Committing per batch also releases the WAL
 *  write lock so the reader is served. See change: fix-kb-index-feedback. */
const YIELD_EVERY = 100;
/** Wall-clock bound on one batch: also commit + yield once this many ms passed since the last
 *  yield, whichever of the count / time bound hits first. Per-file cost varies by orders of
 *  magnitude (a 100-file batch of large files pinned the loop for seconds), so the count alone
 *  cannot bound a blocked turn. One file's chunk + write stays the minimum unit — the check runs
 *  between files, never inside one. Same idiom as `WALK_YIELD_MAX_MS`.
 *  See change: throttle-kb-reindex (D2). */
export const INDEX_BATCH_MAX_MS = 50;
const yieldToEventLoop = (): Promise<void> => new Promise<void>((r) => setImmediate(r));
/** Directory entries (walk) / directories (gitignore pre-scan) processed between
 *  event-loop yields. One constant for both traversals. Bounds deep and broad
 *  trees, not a single huge directory (one `readdirSync` call).
 *  See change: bound-kb-search-freshness. */
export const WALK_YIELD_EVERY = 500;
/** Supplementary time bound: also yield once this many ms passed since the last
 *  yield, so a slow filesystem (few entries per directory, high per-call latency)
 *  cannot starve the loop between entry-count yields. */
const WALK_YIELD_MAX_MS = 50;

/** Escape every RegExp metacharacter in a literal. */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Minimal glob → RegExp (supports **, *, ?). Good enough for include/exclude. */
function globToRe(g: string): RegExp {
  const body = g
    .replace(/[.+^$(){}|\\]/g, "\\$&")
    .replace(/\*\*\//g, "«GS»")
    .replace(/\*\*/g, "«G»")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]")
    .replace(/«GS»/g, "(.*/)?")
    .replace(/«G»/g, ".*");
  return new RegExp("(^|/)" + body + "$");
}
function matchAny(pats: RegExp[], rel: string): boolean {
  return pats.some((re) => re.test(rel));
}

/** @internal exported for tests. Async + cooperative: yields every
 *  `WALK_YIELD_EVERY` directory entries processed (counter spans the recursion). */
export async function walk(
  dir: string,
  base: string,
  out: string[] = [],
  ignore?: GitignoreMatcher,
  yieldFn: () => Promise<void> = yieldToEventLoop,
  counter: { n: number; last: number } = { n: 0, last: performance.now() },
): Promise<string[]> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (++counter.n % WALK_YIELD_EVERY === 0 || performance.now() - counter.last >= WALK_YIELD_MAX_MS) {
      await yieldFn();
      counter.last = performance.now();
    }
    const abs = join(dir, e.name);
    const rel = relative(base, abs);
    if (DEFAULT_EXCLUDE.test(rel)) continue;
    if (e.isDirectory()) {
      // Excluded-parent rule: an ignored dir is never descended (git semantics).
      if (ignore?.isIgnoredDir(rel)) continue;
      await walk(abs, base, out, ignore, yieldFn, counter);
    } else if (SELECTABLE_RE.test(e.name) && !ignore?.isIgnored(rel)) out.push(abs);
  }
  return out;
}

/** Heading node identity: `<file path>#<heading path>`. */
export function headingNodeName(rel: string, headingPath: string): string {
  return `${rel}#${headingPath}`;
}

export function docTypeOf(rel: string, includeSourceMarkdown: boolean): DocType {
  const base = rel.split("/").pop() ?? "";
  // `<File>.AGENTS.md` = per-file index sidecar (large-row promotion). Classified
  // `agents` so it is searchable, but its name != "AGENTS.md" so pi's native
  // up-walk never auto-injects it (pull-only via kb search).
  if (base === "AGENTS.override.md" || base === "AGENTS.md" || base === "CLAUDE.md" || base.endsWith(".AGENTS.md")) return "agents";
  if (includeSourceMarkdown && /(^|\/)(src|lib|app|packages)\//.test(rel)) return "source-md";
  return "doc";
}

type Chunked = ReturnType<typeof chunkMarkdown>;

/** Per-pass constants shared by the walk and the selected re-index. */
interface PassCtx {
  store: KbStore;
  src: IndexSource;
  opts: IndexOptions;
  includeSourceMd: boolean;
  onto: Ontology;
  diag: (line: string) => void;
  stats: IndexStats;
}

let defaultSnapshot: OntologySnapshot | undefined;
/** The frozen ontology of a pass: the caller's snapshot, else the shipped default (memoized). */
function ontologyOf(opts: IndexOptions): Ontology {
  return new Ontology(opts.ontology ?? (defaultSnapshot ??= loadOntology()));
}

/** Source-relative inclusion test shared by the walk's filter and the selected re-index (everything
 *  except the walk-level exclude regex, extension regex and gitignore). */
function makeRelFilter(src: IndexSource, opts: IndexOptions): (rel: string) => boolean {
  const inc = opts.include?.map(globToRe);
  const exc = opts.exclude?.map(globToRe);
  const includeSourceMd = opts.includeSourceMarkdown !== false;
  return (rel) => {
    if (src.include && !src.include(rel)) return false;
    if (inc && !matchAny(inc, rel)) return false;
    if (exc && matchAny(exc, rel)) return false;
    if (docTypeOf(rel, includeSourceMd) === "agents" && opts.indexAgentsFiles === false) return false;
    return true;
  };
}

/** Insert a file's chunks; every heading chunk gets a `child_of` edge to its parent heading (or the file). */
function addChunkGraph(store: KbStore, rel: string, chunks: Chunked["chunks"]): void {
  for (const c of chunks) {
    store.insertChunk(c);
    if (c.level > 0) {
      // File-qualified identity: `nodes` is UNIQUE(type,name), so a bare heading
      // path would merge every file's `Purpose`/`Why` into one node.
      // See change: fix-kb-index-integrity (D4).
      const hName = headingNodeName(rel, c.headingPath);
      store.addNode({ type: "heading", name: hName, path: rel });
      const parentHeading = c.parentChunkId ? chunks.find((x) => x.chunkId === c.parentChunkId)?.headingPath : undefined;
      store.addEdge({ src: hName, srcType: "heading", dst: parentHeading ? headingNodeName(rel, parentHeading) : rel, dstType: parentHeading ? "heading" : "file", rel: "child_of" });
    }
  }
}

/** The tier-1 link graph of a file: wikilinks, markdown links and frontmatter tags. */
function addLinkGraph(store: KbStore, rel: string, wikilinks: Chunked["wikilinks"], mdLinks: Chunked["mdLinks"], tags: unknown): void {
  for (const w of wikilinks) {
    store.addNode({ type: "file", name: normalizeLink(w), path: null });
    store.addEdge({ src: rel, srcType: "file", dst: normalizeLink(w), dstType: "file", rel: "links_to" });
  }
  for (const l of mdLinks) {
    const target = normalizeRel(rel, l);
    store.addNode({ type: "file", name: target, path: null });
    store.addEdge({ src: rel, srcType: "file", dst: target, dstType: "file", rel: "references" });
  }
  if (Array.isArray(tags)) for (const tag of tags) {
    store.addNode({ type: "tag", name: `tag:${tag}`, path: null });
    store.addEdge({ src: rel, srcType: "file", dst: `tag:${tag}`, dstType: "tag", rel: "has_tag" });
  }
}

/** The synthetic meta chunk (searchable title/description) and the property rows of a file's frontmatter. */
function indexFrontmatter(store: KbStore, root: string, rel: string, dt: DocType, frontmatter: NonNullable<Chunked["frontmatter"]>, frontmatterCfg: IndexOptions["frontmatter"], stats: IndexStats): void {
  const fmCfg = frontmatterCfg ?? { searchableKeys: DEFAULT_SEARCHABLE_KEYS, facetKeys: DEFAULT_FACET_KEYS };
  const { title, body: metaBody } = buildMeta(frontmatter, fmCfg.searchableKeys);
  const metaText = [title ?? "", metaBody].join("\n").trim();
  if (metaText) {
    // Searchable meta needs only insertChunk (required); it must NOT be
    // gated on the optional insertProperty, or a chunk-capable store would
    // silently lose title/description search.
    const heading = title ?? (rel.split("/").pop() ?? rel).replace(TITLE_EXT_RE, "");
    store.insertChunk({ root, path: rel, chunkId: `${sha(rel).slice(0, 8)}:meta`, headingPath: heading, heading, level: 0, parentChunkId: null, docType: dt, body: metaBody, bodyHash: sha(metaText) });
    stats.chunks++;
  }
  if (store.insertProperty) for (const row of buildProperties(frontmatter, fmCfg.facetKeys)) store.insertProperty({ root, path: rel, ...row });
}

/** What a kb-plane emission needs beyond the file itself: the frozen ontology, the diagnostics sink and the provenance
 *  of the file (filesystem kind, cwd, absolute path). */
type PlaneArgs = Pick<Parameters<typeof emitKbPlane>[0], "onto" | "diag" | "prov">;

/** The pass's kb-plane arguments for the file at `abs`. */
function planeOf(ctx: PassCtx, abs: string): PlaneArgs {
  return { onto: ctx.onto, diag: ctx.diag, prov: { filesystem: (ctx.src.kind ?? "filesystem") === "filesystem", cwd: ctx.opts.cwd, abs } };
}

/** kb plane: typed entity/edge declarations (zero-LLM, a pure function of this file + the frozen ontology). Tier-1a
 *  scans the text OUTSIDE every `kb:` span: a block (valid or not) never yields a provenance edge. */
function addKbPlane(store: KbStore, root: string, rel: string, text: string, parsed: Chunked, plane: PlaneArgs): void {
  if (!store.addKbEdge) return;
  const kbBlock = "kbBlock" in parsed ? parsed.kbBlock : undefined;
  const kbSpans = "kbSpans" in parsed ? parsed.kbSpans : undefined;
  for (const d of emitKbPlane({ path: rel, text: textOutsideKb(text, kbSpans), fm: parsed.frontmatter, kbBlock, ...plane })) store.addKbEdge(root, rel, d);
}

/** Replace one file's rows under `root` from its content: chunks, tier-1 graph, frontmatter properties, kb plane (when
 *  `plane` is given), file state. Shared by the walk loop, the survivor refresh of the deletion sweep and the worker's
 *  on-demand shared-path graph (`shared-path-graph.ts`, no plane).
 *  See change: context-manager-kernel, add-kb-semantic-annotation-plane. */
export function ingestFile(
  store: KbStore,
  root: string,
  rel: string,
  buf: Buffer,
  state: { mtimeMs: number; sha256: string },
  includeSourceMd: boolean,
  frontmatterCfg: IndexOptions["frontmatter"],
  stats: IndexStats,
  plane?: PlaneArgs,
): void {
  store.deleteByPath(root, rel);
  const dt = docTypeOf(rel, includeSourceMd);
  // per-extension chunker dispatch (design D4)
  const chunkFile = ADOC_RE.test(rel) ? chunkAsciiDoc : chunkMarkdown;
  const text = buf.toString("utf8");
  const parsed = chunkFile({ root, path: rel, text, docType: dt });
  const { chunks, wikilinks, mdLinks, frontmatter, parseFailed } = parsed;
  // file node
  store.addNode({ type: "file", name: rel, path: rel });
  addChunkGraph(store, rel, chunks);
  // tier-1 graph: wikilinks + md links + frontmatter tags
  addLinkGraph(store, rel, wikilinks, mdLinks, frontmatter?.tags);
  // frontmatter structural indexing: synthetic meta chunk + property rows
  if (frontmatter) indexFrontmatter(store, root, rel, dt, frontmatter, frontmatterCfg, stats);
  // Mirror docType for EVERY file (facetable regardless of frontmatter presence).
  store.insertProperty?.({ root, path: rel, key: "docType", value: dt, valueNum: null, valueDate: null, valueRaw: dt });
  if (plane) addKbPlane(store, root, rel, text, parsed, plane);
  if (parseFailed) stats.parseFailures = (stats.parseFailures ?? 0) + 1;
  store.setFileState(root, rel, state); // persist for incremental
  stats.changed++;
  stats.chunks += chunks.length;
}

/** The latest pass of each source root of a store in this process: the sweep re-extracts a surviving root's copy of a
 *  deleted shared path from its own dir, with that pass's options and ontology. See change: context-manager-kernel. */
const walkedRoots = new WeakMap<KbStore, Map<string, PassCtx>>();

/** Record `ctx` as the latest pass of its source root (see {@link walkedRoots}). */
function rememberPass(ctx: PassCtx): void {
  let walked = walkedRoots.get(ctx.store);
  if (!walked) walkedRoots.set(ctx.store, (walked = new Map()));
  walked.set(ctx.src.root, ctx);
}

/** Bytes plus the mtime of the file version they came from: stat, read, stat again; a changed size/mtime/inode means the
 *  file was replaced mid-read, so retry (bounded). A file that never settles is returned with the mtime read BEFORE the
 *  bytes (never newer than them), so the next incremental walk re-reads it. ENOENT propagates.
 *  See change: context-manager-kernel (review r5 B5). */
function readVersioned(abs: string): { buf: Buffer; mtimeMs: number } {
  let before = statSync(abs);
  let buf = readFileSync(abs);
  for (let attempt = 0; attempt < 3; attempt++) {
    const after = statSync(abs);
    if (after.mtimeMs === before.mtimeMs && after.size === before.size && after.ino === before.ino) return { buf, mtimeMs: after.mtimeMs };
    before = after;
    buf = readFileSync(abs);
  }
  return { buf, mtimeMs: before.mtimeMs - 1 }; // unsettled: the bytes may be newer than this mtime, never older
}

/** A path vanished from `gone`: graph rows are keyed by relative path, so a surviving root's copy (walked earlier
 *  in the pass and skipped as unchanged) must be re-extracted before the pass reports done. A root never walked
 *  by this process keeps its invalidated file state: its next walk rebuilds it. */
function refreshSurvivors(store: KbStore, gone: string, rel: string): void {
  for (const [root, w] of walkedRoots.get(store) ?? []) {
    if (root === gone || !store.getFileState(root, rel)) continue;
    const abs = join(w.src.dir, rel);
    try {
      const { buf, mtimeMs } = readVersioned(abs);
      ingestFile(store, root, rel, buf, { mtimeMs, sha256: sha(buf) }, w.includeSourceMd, w.opts.frontmatter, { scanned: 0, changed: 0, deleted: 0, chunks: 0 }, planeOf(w, abs));
    } catch (e) {
      if ((e as NodeJS.ErrnoException)?.code !== "ENOENT") throw e; // gone too: that root's own sweep removes it
    }
  }
}

/** Replace ONE file's rows from its on-disk state (the per-file body of the walk). `force` bypasses the
 *  mtime/hash skip. A file that vanishes between the walk and its read is a deleted file, not a pass-aborting
 *  error: it is reported `vanished` so the caller keeps it out of the live set and the deletion sweep removes its
 *  rows. Other errors still throw. */
function indexOneFile(ctx: PassCtx, abs: string, rel: string, force: boolean): "skipped" | "changed" | "vanished" {
  const { store, src, opts, includeSourceMd, stats } = ctx;
  let st: ReturnType<typeof statSync>;
  try {
    st = statSync(abs);
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === "ENOENT") return "vanished";
    throw e;
  }
  const prev = store.getFileState(src.root, rel);
  if (!force && prev && prev.mtimeMs === st.mtimeMs) return "skipped"; // mtime cheap-check
  let buf: Buffer;
  try {
    buf = readFileSync(abs);
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === "ENOENT") return "vanished";
    throw e;
  }
  const hash = sha(buf);
  if (!force && prev && prev.sha256 === hash) {
    store.setFileState(src.root, rel, { mtimeMs: st.mtimeMs, sha256: hash });
    return "skipped"; // content unchanged
  }
  // changed → replace
  ingestFile(store, src.root, rel, buf, { mtimeMs: st.mtimeMs, sha256: hash }, includeSourceMd, opts.frontmatter, stats, planeOf(ctx, abs));
  return "changed";
}

/** Files per committed batch: the caller's `batchSize` when positive, else {@link YIELD_EVERY}. */
function batchSizeOf(opts: IndexOptions): number {
  return opts.batchSize && opts.batchSize > 0 ? opts.batchSize : YIELD_EVERY;
}

/** Throws when a durable promote checkpoint says this pass's ontology snapshot is stale (design §10 D2). */
function checkPromotion(ctx: PassCtx): void {
  if (!ctx.opts.ontology) return;
  // Runs inside the batch's IMMEDIATE transaction: the pass's snapshot must still be the on-disk ontology. A
  // promotion that started (and maybe finished) since the snapshot was loaded rewrote the file, so it aborts here
  // — before the checkpoint check, so a stale pass can never drop a live checkpoint.
  assertSnapshotCurrent(ctx.opts.ontologySource, ctx.opts.ontology.hash);
  assertNoStalePromotion(ctx.store, ctx.opts.ontology.hash, ctx.opts.ontologySource);
  const want = ctx.opts.expectCheckpoint;
  if (want) {
    const cp = readCheckpoint(ctx.store);
    if (!cp || cp.curie !== want.curie || cp.next !== want.next) throw new KbPromotionInProgress();
  }
}

/** Deletions: paths in the store (under `root`) but not on disk. */
function sweepDeleted(store: KbStore, root: string, live: ReadonlySet<string>, stats: IndexStats): void {
  for (const p of store.listPaths(root)) {
    if (live.has(p)) continue;
    if (store.dropGonePath) {
      store.dropGonePath(root, p); // keeps a surviving root's graph at the same relative path…
      refreshSurvivors(store, root, p); // …re-extracted now, even when that root was walked earlier in this pass
    } else {
      store.deleteByPath(root, p);
      store.demoteNode?.(p); // inbound links keep their target as a placeholder
    }
    stats.deleted++;
  }
}

export async function indexSource(store: KbStore, src: IndexSource, opts: IndexOptions = {}): Promise<IndexStats> {
  // A configured source whose dir is absent degrades to skip-with-warning rather
  // than throwing ENOENT mid-walk. A partial source set still indexes what exists.
  // See change: harden-kb-index-failure-atomicity.
  if (!existsSync(src.dir)) {
    console.warn(`kb index: source directory does not exist, skipping: ${src.dir}`);
    return { scanned: 0, changed: 0, deleted: 0, chunks: 0, missing: true };
  }
  // NOTE: `extRe` is dead (never applied to the file list) — kept as-is, only its
  // default widened alongside the live gates. See design D4.
  // Escape EVERY regex metacharacter, not just `.` — a caller-supplied extension
  // is untrusted input and a lone `\` escape leaves the pattern injectable
  // (`js/incomplete-sanitization`).
  const extRe = opts.extensions?.length ? new RegExp("(" + opts.extensions.map(escapeRegExp).join("|") + ")$", "i") : SELECTABLE_RE;
  const includeSourceMd = opts.includeSourceMarkdown !== false;
  const relOk = makeRelFilter(src, opts);
  const gi =
    opts.respectGitignore === false
      ? undefined
      : await loadGitignoreMatcherYielding(src.dir, { cwd: opts.cwd, prune: (rel) => DEFAULT_EXCLUDE.test(rel), yieldEvery: WALK_YIELD_EVERY, yieldMaxMs: WALK_YIELD_MAX_MS, yieldFn: yieldToEventLoop });
  const files = (await walk(src.dir, src.dir, [], gi)).filter((abs) => relOk(relative(src.dir, abs)));

  // The walk awaits: a cancel that landed during it must stop the pass here — an empty file list never
  // reaches the per-file check, so the deletion sweep below would otherwise run and report success.
  if (opts.signal?.aborted) throw new KbIndexAborted();

  const stats: IndexStats = { scanned: files.length, changed: 0, deleted: 0, chunks: 0 };
  const ctx: PassCtx = { store, src, opts, includeSourceMd, onto: ontologyOf(opts), diag: opts.diagnostics ?? ((l) => console.warn(l)), stats };
  rememberPass(ctx);
  const live = new Set<string>();

  // Batched transaction: commit + yield every YIELD_EVERY files so the walk does
  // not block the event loop and a concurrent `/stats` read sees live progress.
  // NOTE: this trades whole-walk atomicity for responsiveness — a mid-walk throw
  // leaves earlier batches committed; a reindex is idempotent so a re-run
  // completes it. See change: fix-kb-index-feedback.
  const batch = batchSizeOf(opts);
  let sinceYield = 0;
  let lastYield = performance.now();
  let done = 0; // files whose work started; reported to onProgress at each commit
  let reported = 0;
  const report = () => {
    if (done > reported) {
      reported = done;
      opts.onProgress?.({ root: src.root, done, total: files.length });
    }
  };
  // Rebuild the per-file chunk-rowid record when it may be stale (first pass of a
  // connection, or another connection committed since); throws BEFORE any per-file
  // delete. See change: fix-kb-index-integrity (D5).
  store.reconcileChunkMap?.();
  store.begin();
  try {
    checkPromotion(ctx);
    // Runs inside the first batch's transaction: a kill before that batch commits leaves the
    // prior (consistent) state, a kill after leaves the hook's effect. See change: add-kb-worktree-seed (D6).
    opts.onFirstBatch?.();
    for (const abs of files) {
      if (sinceYield >= batch || performance.now() - lastYield >= INDEX_BATCH_MAX_MS) {
        store.commit();
        report();
        await yieldToEventLoop();
        store.begin();
        checkPromotion(ctx);
        sinceYield = 0;
        lastYield = performance.now();
      }
      sinceYield++;
      done++;
      opts.heartbeat?.();
      if (opts.signal?.aborted) throw new KbIndexAborted();
      const rel = relative(src.dir, abs);
      if (indexOneFile(ctx, abs, rel, !!opts.force) !== "vanished") live.add(rel);
    }
    sweepDeleted(store, src.root, live, stats);
    // Path-less nodes (placeholders, tags) that no edge references any more.
    store.sweepPlaceholders?.();
    store.commit();
    report();
  } catch (err) {
    store.rollback();
    throw err;
  }
  return stats;
}

/** A target that is (or resolves to) a directory now is not a file the walk would index: remove it, never read it.
 *  Other stat errors (vanished file) fall through to the per-file routine's own handling. */
function isDirectory(abs: string): boolean {
  try {
    return statSync(abs).isDirectory();
  } catch {
    return false;
  }
}

/** Re-chunk exactly `rels` of `src` through the same per-file routine, trust-free of any enumeration:
 *  the skip is bypassed for the targets only; a target that is now missing, ignored or filtered out is
 *  removed exactly as the walk's deletion sweep would. Never enumerates the source and never prunes a
 *  non-target path. Honours `signal` / `onProgress` like `indexSource`. See change:
 *  add-kb-semantic-annotation-plane (design §10 D2). */
export async function reindexSelected(store: KbStore, src: IndexSource, rels: string[], opts: IndexOptions = {}): Promise<IndexStats> {
  const stats: IndexStats = { scanned: rels.length, changed: 0, deleted: 0, chunks: 0 };
  if (!existsSync(src.dir)) {
    console.warn(`kb index: source directory does not exist, skipping: ${src.dir}`);
    return { ...stats, missing: true };
  }
  const includeSourceMd = opts.includeSourceMarkdown !== false;
  const relOk = makeRelFilter(src, opts);
  // `rels` may come from a durable checkpoint: a traversal / absolute path is never read.
  const safe = (rel: string) => rel !== "" && !isAbsolute(rel) && !rel.split(/[\\/]/).includes("..");
  // The walk never descends a symlinked directory (Dirent.isDirectory() is false for it), so a target is reachable
  // only through REAL directories: checked with lstat, memoized per ancestor, before any rule or file is read.
  const realDir = new Map<string, boolean>();
  const chainOk = (rel: string): boolean => {
    const parts = rel.split("/");
    for (let i = 1; i < parts.length; i++) {
      const d = parts.slice(0, i).join("/");
      let ok = realDir.get(d);
      if (ok === undefined) {
        try {
          const st = lstatSync(join(src.dir, d));
          ok = st.isDirectory() && !st.isSymbolicLink();
        } catch {
          ok = false;
        }
        realDir.set(d, ok);
      }
      if (!ok) return false;
    }
    return true;
  };
  const reachable = rels.filter((r) => safe(r) && chainOk(r));
  // Only the ignore rules on the reachable targets' own ancestor chains are loaded: the source is never enumerated.
  const gi = opts.respectGitignore === false ? undefined : loadGitignoreMatcherForTargets(src.dir, reachable, { cwd: opts.cwd, prune: (rel) => DEFAULT_EXCLUDE.test(rel) });
  const isReachable = new Set(reachable);
  // The chain is re-checked AT USE (memo cleared at every batch boundary): a directory swapped for a symlink while
  // the pass yielded is never read through.
  /** Would the walk have visited `rel`? (exclude regex, extension, ignored ancestor dir / file, filters) */
  const walked = (rel: string): boolean => {
    if (DEFAULT_EXCLUDE.test(rel) || !SELECTABLE_RE.test(rel.split("/").pop() ?? "")) return false;
    if (gi) {
      const parts = rel.split("/");
      for (let i = 1; i < parts.length; i++) if (gi.isIgnoredDir(parts.slice(0, i).join("/"))) return false;
      if (gi.isIgnored(rel)) return false;
    }
    return relOk(rel);
  };
  if (opts.signal?.aborted) throw new KbIndexAborted();
  const ctx: PassCtx = { store, src, opts, includeSourceMd, onto: ontologyOf(opts), diag: opts.diagnostics ?? ((l) => console.warn(l)), stats };
  const batch = batchSizeOf(opts);
  let sinceYield = 0;
  let lastYield = performance.now();
  let done = 0;
  let reported = 0;
  const report = () => {
    if (done > reported) {
      reported = done;
      opts.onProgress?.({ root: src.root, done, total: rels.length });
    }
  };
  store.reconcileChunkMap?.();
  store.begin();
  try {
    checkPromotion(ctx);
    opts.onFirstBatch?.();
    for (const rel of rels) {
      if (sinceYield >= batch || performance.now() - lastYield >= INDEX_BATCH_MAX_MS) {
        store.commit();
        report();
        await yieldToEventLoop();
        realDir.clear();
        store.begin();
        checkPromotion(ctx);
        sinceYield = 0;
        lastYield = performance.now();
      }
      if (opts.signal?.aborted) throw new KbIndexAborted();
      sinceYield++;
      done++;
      opts.heartbeat?.();
      const abs = join(src.dir, rel);
      const r = isReachable.has(rel) && chainOk(rel) && walked(rel) && !isDirectory(abs) ? indexOneFile(ctx, abs, rel, true) : "vanished";
      if (r === "vanished") {
        store.deleteByPath(src.root, rel);
        store.demoteNode?.(rel);
        stats.deleted++;
      }
    }
    store.sweepPlaceholders?.();
    store.commit();
    report();
  } catch (err) {
    store.rollback();
    throw err;
  }
  return stats;
}

function normalizeRel(from: string, link: string): string {
  const dir = from.includes("/") ? from.slice(0, from.lastIndexOf("/")) : "";
  const parts = (dir ? dir + "/" : "") + link;
  const stack: string[] = [];
  for (const seg of parts.split("/")) {
    if (seg === "." || seg === "") continue;
    if (seg === "..") stack.pop();
    else stack.push(seg);
  }
  return stack.join("/");
}
