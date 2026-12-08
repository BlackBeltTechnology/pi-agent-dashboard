// Root-correct graph read for a relative path indexed under several roots. The graph tables (nodes/edges) are keyed by
// relative path, not by root, so the stored graph of a shared path is whichever root wrote it last. The index schema is
// not changed (it would invalidate every user's index): the resolved root's copy is extracted on demand from its own
// file with the indexer's extractor, into a scratch in-memory store.
// One BFS (visited set, stops when the frontier is empty or the depth is reached). A node whose path several roots
// index is expanded from the SELECTED root's own copy at every hop, never from the stored (last-writer) graph; a
// selected copy that cannot be read is `null` (the caller reports it unresolved), never another root's graph.
// See change: context-manager-kernel (review r4 B4, r5 B2/B3).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ingestFile } from "./indexer.js";
import { SqliteFtsStore } from "./sqlite-store.js";
import type { GraphNode } from "./types.js";

const key = (n: GraphNode): string => `${n.type}\0${n.name}`;

/** A path several roots index, or whose only owner's stored graph is untrusted. `dropGonePath` invalidates (mtime -1,
 *  empty sha) a survivor whose stored graph is another root's; that state is persisted, so such an owner keeps the
 *  path untrusted until its next walk rebuilds it — even when it is now owned by one root only (a pass that deleted
 *  the last writer's copy on a connection that never walked the survivor). See change: context-manager-kernel
 *  (review r6 B2). */
function isSharedPath(store: SqliteFtsStore, roots: string[], p: string): boolean {
  const states = roots.map((r) => store.getFileState(r, p)).filter((s) => s !== null);
  return states.length > 1 || states.some((s) => s.mtimeMs === -1 && s.sha256 === "");
}

/** The selected root's copy of `p` ingested into a scratch in-memory store, or null when it cannot be read. */
function loadScratch(root: string, dir: string | undefined, p: string): SqliteFtsStore | null {
  let scratch: SqliteFtsStore | null = null;
  try {
    const buf = dir ? readFileSync(join(dir, p)) : null;
    if (buf) {
      scratch = new SqliteFtsStore(":memory:");
      scratch.init();
      ingestFile(scratch, root, p, buf, { mtimeMs: 0, sha256: "" }, true, undefined, { scanned: 0, changed: 0, deleted: 0, chunks: 0 });
    }
  } catch {
    scratch?.close();
    scratch = null;
  }
  return scratch;
}

/** The BFS from `start` over `hop` (visited set, stops when the frontier is empty or `depth` is reached): the reached rows (the
 *  stored row carries the node's path) and the distance of the farthest reachable node (≤ depth). */
function expandLevels(store: SqliteFtsStore, start: GraphNode, depth: number, hop: (name: string, p: string | null) => GraphNode[]): { seen: Map<string, GraphNode>; levels: number } {
  const seen = new Map<string, GraphNode>();
  const visited = new Set<string>([key(start)]);
  let frontier: GraphNode[] = [start];
  let levels = 0;
  for (let d = 0; d < depth && frontier.length; d++) {
    const next: GraphNode[] = [];
    for (const f of frontier) {
      for (const m of hop(f.name, f.path)) {
        if (visited.has(key(m))) continue;
        visited.add(key(m));
        const row = store.getNode(m.type, m.name) ?? m; // the stored row carries the node's path
        seen.set(key(row), row);
        next.push(row);
      }
    }
    frontier = next;
    if (next.length) levels = d + 1;
  }
  return { seen, levels };
}

/** The selected root's graph neighbours of `node` (`type`, living in file `path` of `root`, whose copy is in `dir`) up to
 *  `depth`. The caller holds ONE read snapshot (`SqliteFtsStore.snapshot`) across the call. Null when `path` is indexed under several roots and the selected root's copy cannot be read. */
export function rootNeighbors(store: SqliteFtsStore, root: string, path: string, dir: string | undefined, node: string, type: GraphNode["type"], depth: number, afterClassify?: () => void): GraphNode[] | null {
  const roots = store.listRoots();
  const sharedCache = new Map<string, boolean>();
  const indexedIn = (r: string, p: string): boolean => store.getFileState(r, p) !== null;
  const shared = (p: string): boolean => {
    let v = sharedCache.get(p);
    if (v === undefined) sharedCache.set(p, (v = isSharedPath(store, roots, p)));
    return v;
  };
  const scratches = new Map<string, SqliteFtsStore | null>(); // the selected root's copy of one shared path (null = unreadable)
  const scratchFor = (p: string): SqliteFtsStore | null => {
    if (scratches.has(p)) return scratches.get(p) ?? null;
    const scratch = loadScratch(root, dir, p);
    scratches.set(p, scratch);
    return scratch;
  };
  let touchedShared = false;
  /** One hop out of a node. */
  const hop = (name: string, p: string | null): GraphNode[] => {
    if (!p || !shared(p)) return store.neighbors(name, 1);
    touchedShared = true;
    if (!indexedIn(root, p)) return []; // the selected root has no such file: another root's edges are not its edges
    return scratchFor(p)?.neighbors(name, 1) ?? [];
  };
  try {
    const selectedShared = shared(path);
    afterClassify?.(); // test seam: an index writer commits here, between the classification and the graph reads
    if (selectedShared && scratchFor(path) === null) return null;
    const { seen, levels } = expandLevels(store, { type, name: node, path }, depth, hop);
    // nothing shared on the way: the stored graph IS the selected root's, in `store.neighbors`' order, over the levels
    // that exist (never the requested depth: a huge depth over a cycle would make the recursive query run that long)
    if (!touchedShared) return store.neighbors(node, levels);
    return [...seen.values()];
  } finally {
    for (const sc of scratches.values()) sc?.close();
  }
}
