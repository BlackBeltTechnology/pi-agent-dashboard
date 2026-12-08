// Indexer: walk a filesystem source, layered mtime→sha256 change detection,
// structural chunking, Tier-1 graph extraction, transactional upsert (design §5).
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { chunkAsciiDoc } from "./adoc-chunker.js";
import { chunkMarkdown } from "./chunker.js";
import { buildMeta, buildProperties, DEFAULT_FACET_KEYS, DEFAULT_SEARCHABLE_KEYS, type FacetKeyConfig } from "./frontmatter.js";
import { type GitignoreMatcher, loadGitignoreMatcherYielding } from "./gitignore.js";
import type { DocType, KbStore } from "./types.js";

export interface IndexSource {
  root: string; // label/id stored on chunks
  dir: string; // absolute directory to walk
  include?: (rel: string) => boolean;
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
      store.addEdge({ src: hName, dst: parentHeading ? headingNodeName(rel, parentHeading) : rel, rel: "child_of" });
    }
  }
}

/** The tier-1 link graph of a file: wikilinks, markdown links and frontmatter tags. */
function addLinkGraph(store: KbStore, rel: string, wikilinks: Chunked["wikilinks"], mdLinks: Chunked["mdLinks"], tags: unknown): void {
  for (const w of wikilinks) {
    store.addNode({ type: "file", name: normalizeLink(w), path: null });
    store.addEdge({ src: rel, dst: normalizeLink(w), rel: "links_to" });
  }
  for (const l of mdLinks) {
    const target = normalizeRel(rel, l);
    store.addNode({ type: "file", name: target, path: null });
    store.addEdge({ src: rel, dst: target, rel: "references" });
  }
  if (Array.isArray(tags)) for (const tag of tags) {
    store.addNode({ type: "tag", name: `tag:${tag}`, path: null });
    store.addEdge({ src: rel, dst: `tag:${tag}`, rel: "has_tag" });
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

/** Replace one file's rows under `root` from its content: chunks, tier-1 graph, frontmatter properties, file state.
 *  Shared by the walk loop, the survivor refresh of the deletion sweep and the worker's on-demand shared-path graph
 *  (`shared-path-graph.ts`). See change: context-manager-kernel. */
export function ingestFile(
  store: KbStore,
  root: string,
  rel: string,
  buf: Buffer,
  state: { mtimeMs: number; sha256: string },
  includeSourceMd: boolean,
  frontmatterCfg: IndexOptions["frontmatter"],
  stats: IndexStats,
): void {
  store.deleteByPath(root, rel);
  const dt = docTypeOf(rel, includeSourceMd);
  // per-extension chunker dispatch (design D4)
  const chunkFile = ADOC_RE.test(rel) ? chunkAsciiDoc : chunkMarkdown;
  const { chunks, wikilinks, mdLinks, frontmatter, parseFailed } = chunkFile({ root, path: rel, text: buf.toString("utf8"), docType: dt });
  // file node
  store.addNode({ type: "file", name: rel, path: rel });
  addChunkGraph(store, rel, chunks);
  // tier-1 graph: wikilinks + md links + frontmatter tags
  addLinkGraph(store, rel, wikilinks, mdLinks, frontmatter?.tags);
  // frontmatter structural indexing: synthetic meta chunk + property rows
  if (frontmatter) indexFrontmatter(store, root, rel, dt, frontmatter, frontmatterCfg, stats);
  // Mirror docType for EVERY file (facetable regardless of frontmatter presence).
  store.insertProperty?.({ root, path: rel, key: "docType", value: dt, valueNum: null, valueDate: null, valueRaw: dt });
  if (parseFailed) stats.parseFailures = (stats.parseFailures ?? 0) + 1;
  store.setFileState(root, rel, state); // persist for incremental
  stats.changed++;
  stats.chunks += chunks.length;
}

/** How each source root of a store was last walked in this process: the sweep re-extracts a surviving root's
 *  copy of a deleted shared path from its own dir. See change: context-manager-kernel. */
interface WalkedRoot { dir: string; includeSourceMd: boolean; frontmatter: IndexOptions["frontmatter"] }
const walkedRoots = new WeakMap<KbStore, Map<string, WalkedRoot>>();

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
    try {
      const { buf, mtimeMs } = readVersioned(join(w.dir, rel));
      ingestFile(store, root, rel, buf, { mtimeMs, sha256: sha(buf) }, w.includeSourceMd, w.frontmatter, { scanned: 0, changed: 0, deleted: 0, chunks: 0 });
    } catch (e) {
      if ((e as NodeJS.ErrnoException)?.code !== "ENOENT") throw e; // gone too: that root's own sweep removes it
    }
  }
}

/** The walked files that pass the source filter, the include/exclude globs and the agents-file gate. */
function filterFiles(files: string[], src: IndexSource, opts: IndexOptions, includeSourceMd: boolean): string[] {
  const inc = opts.include?.map(globToRe);
  const exc = opts.exclude?.map(globToRe);
  return files.filter((abs) => {
    const rel = relative(src.dir, abs);
    if (src.include && !src.include(rel)) return false;
    if (inc && !matchAny(inc, rel)) return false;
    if (exc && matchAny(exc, rel)) return false;
    if (docTypeOf(rel, includeSourceMd) === "agents" && opts.indexAgentsFiles === false) return false;
    return true;
  });
}

/** One walked file: stat, mtime and content-hash cheap-checks, then replace its rows. A file that vanishes between the
 *  walk and its read is a deleted file, not a pass-aborting error: it stays out of `live` so the deletion sweep removes its
 *  rows. Other errors still throw. */
function indexFile(store: KbStore, src: IndexSource, opts: IndexOptions, abs: string, live: Set<string>, includeSourceMd: boolean, stats: IndexStats): void {
  const rel = relative(src.dir, abs);
  let st: ReturnType<typeof statSync>;
  try {
    st = statSync(abs);
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === "ENOENT") return;
    throw e;
  }
  live.add(rel);
  const prev = store.getFileState(src.root, rel);
  if (!opts.force && prev && prev.mtimeMs === st.mtimeMs) return; // mtime cheap-check
  let buf: Buffer;
  try {
    buf = readFileSync(abs);
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === "ENOENT") {
      live.delete(rel);
      return;
    }
    throw e;
  }
  const hash = sha(buf);
  if (!opts.force && prev && prev.sha256 === hash) {
    store.setFileState(src.root, rel, { mtimeMs: st.mtimeMs, sha256: hash });
    return; // content unchanged
  }
  // changed → replace
  ingestFile(store, src.root, rel, buf, { mtimeMs: st.mtimeMs, sha256: hash }, includeSourceMd, opts.frontmatter, stats);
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
  let walked = walkedRoots.get(store);
  if (!walked) walkedRoots.set(store, (walked = new Map()));
  walked.set(src.root, { dir: src.dir, includeSourceMd, frontmatter: opts.frontmatter });
  const gi =
    opts.respectGitignore === false
      ? undefined
      : await loadGitignoreMatcherYielding(src.dir, { cwd: opts.cwd, prune: (rel) => DEFAULT_EXCLUDE.test(rel), yieldEvery: WALK_YIELD_EVERY, yieldMaxMs: WALK_YIELD_MAX_MS, yieldFn: yieldToEventLoop });
  const files = filterFiles(await walk(src.dir, src.dir, [], gi), src, opts, includeSourceMd);

  // The walk awaits: a cancel that landed during it must stop the pass here — an empty file list never
  // reaches the per-file check, so the deletion sweep below would otherwise run and report success.
  if (opts.signal?.aborted) throw new KbIndexAborted();

  const stats: IndexStats = { scanned: files.length, changed: 0, deleted: 0, chunks: 0 };
  const live = new Set<string>();

  // Batched transaction: commit + yield every YIELD_EVERY files so the walk does
  // not block the event loop and a concurrent `/stats` read sees live progress.
  // NOTE: this trades whole-walk atomicity for responsiveness — a mid-walk throw
  // leaves earlier batches committed; a reindex is idempotent so a re-run
  // completes it. See change: fix-kb-index-feedback.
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
    // Runs inside the first batch's transaction: a kill before that batch commits leaves the
    // prior (consistent) state, a kill after leaves the hook's effect. See change: add-kb-worktree-seed (D6).
    opts.onFirstBatch?.();
    for (const abs of files) {
      if (sinceYield >= YIELD_EVERY || performance.now() - lastYield >= INDEX_BATCH_MAX_MS) {
        store.commit();
        report();
        await yieldToEventLoop();
        store.begin();
        sinceYield = 0;
        lastYield = performance.now();
      }
      sinceYield++;
      done++;
      opts.heartbeat?.();
      if (opts.signal?.aborted) throw new KbIndexAborted();
      indexFile(store, src, opts, abs, live, includeSourceMd, stats);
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

// [[name]] → basename match (design §9.6 simplified): resolve to "<name>.md" leaf
function normalizeLink(w: string): string {
  const name = w.split("|")[0].split("#")[0].trim();
  return name.endsWith(".md") ? name : `${name}.md`;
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
