// `kb omni-search "<q>"` — change: add-omni-embedding-retrieval, design D7. CLI-only cross-modal retrieval:
// ranks the configured model's markdown `chunk` vectors and `media` vectors together by cosine (one vector
// space per model). Not an agent tool: `kb_search` never returns media.
import type { Embedder } from "./embedder.js";
import type { KbStore } from "./types.js";
import type { VectorFilter, VectorStore } from "./vector-store.js";

export interface OmniHit {
  rank: number;
  kind: "chunk" | "media";
  root: string;
  path: string;
  /** `text` for markdown chunks, else `image` | `pdf-page` | `audio` | `video`. */
  modality: string;
  startS: number | null;
  endS: number | null;
  /** Heading path (chunks) or media label. */
  label: string;
  score: number;
}

export interface OmniSearchOpts {
  limit?: number;
  /** Only vectors of this modality (`text` = markdown chunks). */
  modality?: string;
  /** Only media of this set (excludes markdown). */
  set?: string;
}

/** Over-fetch so chunk vectors whose chunk left the lexical index can be dropped without short pages. */
const OVERFETCH = 3;

export async function omniSearch(store: KbStore, vec: VectorStore, embedder: Embedder, query: string, opts: OmniSearchOpts = {}): Promise<OmniHit[]> {
  const limit = Math.max(1, Math.trunc(opts.limit ?? 10));
  const health = await embedder.health();
  if (health.validated.text !== true) throw new Error(`model ${embedder.model} is not validated for text queries — run \`pi-omni-embed validate\``);
  const filter: VectorFilter = {};
  if (opts.modality) filter.modality = opts.modality;
  if (opts.set) filter.mediaSet = opts.set;
  const { vectors } = await embedder.embed({ kind: "query", items: [{ text: query }] });
  const raw = vec.knn(embedder.model, ["chunk", "media"], vectors[0], limit * OVERFETCH, filter);
  const hits: OmniHit[] = [];
  for (const h of raw) {
    let label = h.label ?? "";
    if (h.unit === "chunk") {
      const c = h.chunkId ? store.getChunkById(h.root, h.chunkId) : null;
      if (!c) continue; // vector outlived its chunk (kb index ran after kb embed)
      label = c.headingPath;
    }
    hits.push({ rank: hits.length + 1, kind: h.unit === "chunk" ? "chunk" : "media", root: h.root, path: h.path, modality: h.modality, startS: h.startS, endS: h.endS, label, score: h.score });
    if (hits.length === limit) break;
  }
  return hits;
}

const num = (n: number) => String(Math.round(n * 100) / 100);

/** One line per hit: `rank path[#t=start-end] :: modality/heading-or-label`. */
export function renderOmniHits(hits: OmniHit[]): string {
  return hits
    .map((h) => `${h.rank}\t${h.path}${h.startS !== null && h.endS !== null ? `#t=${num(h.startS)}-${num(h.endS)}` : ""} :: ${h.modality}/${h.label}`)
    .join("\n");
}
