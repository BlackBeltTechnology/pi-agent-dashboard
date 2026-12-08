// Op dispatcher of the kb query worker (change: bound-kb-proximity-search,
// design D6). Loaded by `query-worker.mjs` inside a worker thread; runs the
// synchronous docs retrieval (`store.search`, the `kb_get` fetch chain) so the
// session thread never blocks on it. Same exported kb functions and the same
// structured-cloned inputs as the in-process path in `extension.ts`.
import { statSync } from "node:fs";
import { buildFetchRoots, type RenderedFetch, renderFetch, resolveFetch } from "./fetch-resolve.js";
import { headingNodeName } from "./indexer.js";
import { rootNeighbors } from "./shared-path-graph.js";
import { SqliteFtsStore } from "./sqlite-store.js";
import type { SearchOpts } from "./types.js";

export type SearchRequest = { op: "search"; dbPath: string; query: string; opts: SearchOpts };
export type FetchRequest = {
  op: "fetch";
  dbPath: string;
  arg: string;
  section?: string;
  hint: string;
  fsSources: Array<{ id: string; dir: string }>;
  cwd: string;
};
/** The `fetch` op's graph variants (docs/lessons neighbours of the kernel's `context_get`):
 *  - `{ node, depth }`: `store.neighbors(node, depth)` on the exact graph node name; the result is the bare node array.
 *  - `{ ref, section?, depth, fsSources, cwd }`: `ref` (+ `section`) is resolved like a normal fetch BEFORE the graph is read
 *    (bare or source-qualified path, dir-qualified, unique last heading), then the resolved file node, or the section's
 *    heading node, is read. The result is `{ nodes }`; when the ref does not resolve to one file/section (ambiguous across
 *    roots, missing, section-missing) it is `{ nodes: [], unresolved }` with kb's rendered candidate list / marker.
 *  See change: context-manager-kernel (review r3 B6). */
export type NeighborsRequest = {
  op: "fetch";
  dbPath: string;
  neighbors: { node: string; depth: number } | { ref: string; section?: string; depth: number; fsSources: Array<{ id: string; dir: string }>; cwd: string };
};
/** Result of the `ref` neighbours variant. */
export type NeighborsRead = { nodes: unknown[]; unresolved?: RenderedFetch };
/** The `fetch` op's counts variant: `store.counts()` (the kernel's `/context status` chunk counts). */
export type CountsRequest = { op: "fetch"; dbPath: string; counts: true };
export type QueryRequest = SearchRequest | FetchRequest | NeighborsRequest | CountsRequest;

/** One read connection per database, opened once (SELECTs only), with the file identity (dev:ino) it was opened on. A
 *  database REPLACED at the same path (a rebuild publication renames a new file over it) leaves a cached handle on the
 *  displaced inode, so every request re-stats the path and drops a handle whose identity changed or whose file is gone.
 *  See change: context-manager-kernel (review r8 B2). */
const stores = new Map<string, { store: SqliteFtsStore; id: string }>();
/** Handles displaced by a replaced file whose close FAILED: still open, so still owed a close (`close(dbPath)` retries them). */
const unreleased: { dbPath: string; store: SqliteFtsStore }[] = [];
let empty: SqliteFtsStore | null = null;

const identity = (dbPath: string): string | null => {
  try {
    const st = statSync(dbPath);
    return `${st.dev}:${st.ino}`;
  } catch {
    return null;
  }
};

/** The cached handle (identity-validated), or an empty in-memory store when the database vanished
 *  between the session's existence check and this open (not cached, not an error). */
function storeFor(dbPath: string, seam?: { beforeOpen?: () => void }): SqliteFtsStore {
  const id = identity(dbPath);
  const hit = stores.get(dbPath);
  if (hit) {
    if (id !== null && hit.id === id) return hit.store;
    stores.delete(dbPath); // displaced (or removed) since it was opened
    try {
      hit.store.close();
    } catch (e) {
      // a failed close of a displaced file never fails this request, but the handle stays owed a close (never forgotten, never acknowledged)
      unreleased.push({ dbPath, store: hit.store });
      console.warn(`[kb query worker] closing a displaced handle of ${dbPath} failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const opened = id === null ? null : SqliteFtsStore.openExisting(dbPath, seam);
  if (opened) {
    stores.set(dbPath, { store: opened, id: id as string }); // identity read BEFORE the open: a replacement racing the open only costs one extra reopen
    return opened;
  }
  if (!empty) {
    empty = new SqliteFtsStore(":memory:");
    empty.init();
  }
  return empty;
}

/** The retrieval itself, shared verbatim by the worker and the in-process fallback. */
export function runQuery(store: SqliteFtsStore, req: QueryRequest, seam?: { afterClassify?: () => void }): unknown {
  if (req.op === "search") return store.search(req.query, req.opts);
  if ("neighbors" in req) {
    const n = req.neighbors;
    if ("node" in n) return store.neighbors(n.node, n.depth);
    // resolution, the shared-path classification and every stored-graph read run in ONE read snapshot: an index writer
    // committing between them cannot make the classification wrong (review r7 B2)
    return store.snapshot((): NeighborsRead => {
      const r = resolveFetch(store, buildFetchRoots(store.listRoots(), n.fsSources, n.cwd), n.ref, n.section);
      if (r.kind !== "hit") return { nodes: [], unresolved: renderFetch(r, n.ref, n.section, "pass `section`") };
      // graph rows are keyed by the relative path, not by root; a section's node carries the resolved full heading path
      const node = n.section ? headingNodeName(r.path, r.chunk.headingPath) : r.path;
      // one BFS from the resolved root: a path several roots index is expanded from THIS root's own copy at every hop
      // (never the stored last-writer graph); an unreadable copy is unresolved, never another root's graph
      const dir = n.fsSources.find((s) => s.id === r.root)?.dir;
      const nodes = rootNeighbors(store, r.root, r.path, dir, node, n.section ? "heading" : "file", n.depth, seam?.afterClassify);
      if (!nodes) return { nodes: [], unresolved: { text: `(unavailable: ${n.ref} is indexed in several sources and the copy in ${r.root} cannot be read)`, found: false, suppressedSections: 0 } };
      return { nodes };
    });
  }
  if ("counts" in req) return store.counts();
  const roots = buildFetchRoots(store.listRoots(), req.fsSources, req.cwd);
  return renderFetch(resolveFetch(store, roots, req.arg, req.section), req.arg, req.section, req.hint);
}

export function handle(req: QueryRequest, seam?: { beforeOpen?: () => void }): unknown {
  if (req.op !== "search" && req.op !== "fetch") throw new Error(`kb query worker: unknown op ${(req as { op?: unknown }).op}`);
  return runQuery(storeFor(req.dbPath, seam), req);
}

/** Release one database's connection(s) (worktree removal / shutdown): the cached handle and any displaced handle still owed a close.
 *  Unknown path → no-op. A handle that fails to close is KEPT (cache entry / `unreleased`) and the first error THROWS, so the worker's
 *  `close` reply reports it and a later close retries the real close (review r1 B3, r2 B2: never an acknowledged close). */
export function close(dbPath: string): void {
  let failure: unknown;
  const attempt = (store: SqliteFtsStore, release: () => void): void => {
    try {
      store.close();
      release();
    } catch (e) {
      failure ??= e;
    }
  };
  const s = stores.get(dbPath);
  if (s) attempt(s.store, () => stores.delete(dbPath));
  for (const u of [...unreleased]) {
    if (u.dbPath === dbPath) attempt(u.store, () => unreleased.splice(unreleased.indexOf(u), 1));
  }
  if (failure !== undefined) throw failure;
}
