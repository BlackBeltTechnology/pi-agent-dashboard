// Root-correct graph read for a relative path indexed under several roots. The graph tables (nodes/edges) are keyed by
// relative path, not by root, so the stored graph of a shared path is whichever root wrote it last. The index schema is
// not changed (it would invalidate every user's index): the resolved root's copy is extracted on demand from its own
// file with the indexer's extractor, into a scratch in-memory store, and walked like `store.neighbors`.
// See change: context-manager-kernel (review r4 B4).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ingestFile } from "./indexer.js";
import { SqliteFtsStore } from "./sqlite-store.js";
import type { GraphNode } from "./types.js";

/** Does another root than `root` also index `path`? */
export function isSharedPath(store: SqliteFtsStore, root: string, path: string): boolean {
  return store.listRoots().some((r) => r !== root && store.getChunk(r, path) !== null);
}

const key = (n: GraphNode): string => `${n.type}\0${n.name}`;

/** Layers of the scratch graph (the file's own nodes) up to `depth`, plus the nodes that leave the file and their remaining depth. */
function layers(scratch: SqliteFtsStore, path: string, node: string, depth: number): { seen: Map<string, GraphNode>; leaving: Array<{ name: string; left: number }> } {
  const seen = new Map<string, GraphNode>();
  const leaving: Array<{ name: string; left: number }> = [];
  for (let k = 1; k <= depth; k++) {
    for (const n of scratch.neighbors(node, k)) {
      if (seen.has(key(n))) continue;
      seen.set(key(n), n);
      if (k < depth && n.path !== path) leaving.push({ name: n.name, left: depth - k });
    }
  }
  return { seen, leaving };
}

/** The file's own nodes come from the scratch graph; a node that leaves the file continues in the stored graph. */
function walk(store: SqliteFtsStore, scratch: SqliteFtsStore, path: string, node: string, depth: number): GraphNode[] {
  const { seen, leaving } = layers(scratch, path, node, depth);
  for (const { name, left } of leaving) {
    for (const m of store.neighbors(name, left)) if (m.name !== node && m.path !== path && !seen.has(key(m))) seen.set(key(m), m);
  }
  return [...seen.values()].map((n) => store.getNode(n.type, n.name) ?? n);
}

/** `store.neighbors(node, depth)` for `node` = the file `path` (or one of its heading nodes) of `root`, whose copy lives
 *  in `dir`. Nodes of the file itself come from that copy; hops that leave the file continue in the stored graph.
 *  Null when the copy cannot be read (the caller falls back to the stored graph). */
export function rootNeighbors(store: SqliteFtsStore, root: string, path: string, dir: string, node: string, depth: number): GraphNode[] | null {
  let buf: Buffer;
  try {
    buf = readFileSync(join(dir, path));
  } catch {
    return null;
  }
  const scratch = new SqliteFtsStore(":memory:");
  try {
    scratch.init();
    ingestFile(scratch, root, path, buf, { mtimeMs: 0, sha256: "" }, true, undefined, { scanned: 0, changed: 0, deleted: 0, chunks: 0 });
    return walk(store, scratch, path, node, depth);
  } finally {
    scratch.close();
  }
}
