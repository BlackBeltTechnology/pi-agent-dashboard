// Hybrid (BM25 + dense) search — change: add-omni-embedding-retrieval, design D5.
// The ASYNC half of the split: embed the query and run the kNN lookup inside ONE timeout, hand
// the candidates to the SYNC `store.search(q, { ...opts, dense })` (which fuses them ahead of its
// unchanged page steps). Anything that goes wrong on the dense leg returns the lexical page,
// counted per process, with a reason the CLI prints on stderr. The store never embeds; this module
// never ranks pages.
import { EmbedderError, type Embedder } from "./embedder.js";
import type { DenseCandidate, KbHit, KbStore, SearchOpts } from "./types.js";
import { VectorPlaneError, type VectorHit, type VectorStore } from "./vector-store.js";

/** Why the dense leg was skipped (reported as `dense: fallback:<reason>`). */
export type DenseFallbackReason = "unreachable" | "timeout" | "error" | "unvalidated" | "vector-plane";

export type DenseStatus =
  | { status: "off" }
  | { status: "ok"; candidates: number }
  | { status: "fallback"; reason: DenseFallbackReason; detail?: string };

export interface HybridResult {
  hits: KbHit[];
  dense: DenseStatus;
}

/** One stderr line describing the dense leg; the result bodies keep their shapes. */
export function formatDenseStatus(d: DenseStatus): string {
  if (d.status === "off") return "dense: off";
  if (d.status === "ok") return `dense: ok (${d.candidates} candidates)`;
  return `dense: fallback:${d.reason}`;
}

// --- per-process fallback counter (observability: how often the dense leg was unavailable) ---
const counter: { total: number; byReason: Record<string, number> } = { total: 0, byReason: {} };
export function fallbackCounter(): { total: number; byReason: Record<string, number> } {
  return { total: counter.total, byReason: { ...counter.byReason } };
}
export function resetFallbackCounter(): void {
  counter.total = 0;
  counter.byReason = {};
}

/** kNN hits → the store's candidate list: one per (root, chunkId), best first, ranks 1..n.
 *  Media vectors (no chunk) are skipped; several vectors resolving to one chunk (e.g. rows of
 *  one AGENTS file) collapse to the best. */
export function toDenseCandidates(hits: VectorHit[], k: number): DenseCandidate[] {
  const seen = new Set<string>();
  const out: DenseCandidate[] = [];
  for (const h of hits) {
    if (h.chunkId === null) continue;
    const key = `${h.root}\u001f${h.chunkId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ root: h.root, chunkId: h.chunkId, rank: out.length + 1 });
    if (out.length >= k) break;
  }
  return out;
}

function classify(e: unknown): { reason: DenseFallbackReason; detail: string } {
  const detail = e instanceof Error ? e.message : String(e);
  if (e instanceof VectorPlaneError) return { reason: "vector-plane", detail };
  if (e instanceof EmbedderError) return { reason: e.kind, detail };
  return { reason: "error", detail };
}

/** The dense leg: open the plane → embed the query → kNN → candidates. */
async function denseLeg(embedder: Embedder, vec: VectorStore | (() => VectorStore), query: string, opts: SearchOpts, signal: AbortSignal): Promise<DenseCandidate[]> {
  const omni = opts.omni!;
  // Vector plane first: with no plane there is nothing to look up, so never wake the sidecar for it.
  let vs: VectorStore;
  let dim: number | null;
  try {
    vs = typeof vec === "function" ? vec() : vec;
    dim = vs.modelDim(embedder.model);
  } catch (e) {
    throw e instanceof VectorPlaneError ? e : new VectorPlaneError(`vector plane unusable: ${(e as Error).message}`, "", { cause: e });
  }
  if (dim === null) return []; // nothing embedded for this model yet (`kb embed`)
  const health = await embedder.health({ signal });
  if (health.validated.text !== true) throw new EmbedderError("unvalidated", `model ${embedder.model} is not validated for text`);
  const res = await embedder.embed({ kind: "query", items: [{ text: query }] }, { signal });
  if (res.dim !== dim || res.model !== embedder.model) throw new EmbedderError("error", `query vector is ${res.model}/${res.dim}-d, stored vectors are ${embedder.model}/${dim}-d`);
  try {
    const filter = { ...(opts.docType ? { docType: opts.docType } : {}), ...(opts.root ? { root: opts.root } : {}) };
    return toDenseCandidates(vs.knn(embedder.model, omni.unit, res.vectors[0], omni.candidateK, filter), omni.candidateK);
  } catch (e) {
    throw new VectorPlaneError(`vector lookup failed: ${(e as Error).message}`, "", { cause: e });
  }
}

/** Hybrid search. With `opts.omni.enabled` false this IS `store.search(query, opts)` — the
 *  embedder and the vector plane are never touched. Otherwise the dense leg runs under
 *  `omni.queryTimeoutMs` and any failure falls back to the lexical page (never an error). */
export async function hybridSearch(
  store: KbStore,
  embedder: Embedder,
  vec: VectorStore | (() => VectorStore),
  query: string,
  opts: SearchOpts,
): Promise<HybridResult> {
  const omni = opts.omni;
  if (!omni?.enabled) return { hits: store.search(query, opts), dense: { status: "off" } };
  const ac = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      ac.abort();
      reject(new EmbedderError("timeout", `dense leg exceeded ${omni.queryTimeoutMs} ms`));
    }, omni.queryTimeoutMs);
  });
  const leg = denseLeg(embedder, vec, query, opts, ac.signal);
  leg.catch(() => {}); // a leg that loses the race must not become an unhandled rejection
  try {
    const dense = await Promise.race([leg, timeout]);
    return { hits: store.search(query, dense.length ? { ...opts, dense } : opts), dense: { status: "ok", candidates: dense.length } };
  } catch (e) {
    const { reason, detail } = classify(e);
    counter.total++;
    counter.byReason[reason] = (counter.byReason[reason] ?? 0) + 1;
    return { hits: store.search(query, opts), dense: { status: "fallback", reason, detail } };
  } finally {
    clearTimeout(timer);
  }
}
