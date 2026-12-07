// Dense / hybrid variant sweep, embedding-unit ablation and cost metrics for the fixture harness
// (change add-omni-embedding-retrieval, design D8, spec kb-retrieval-eval). Everything here is
// importable (the harness script indexes the whole repo on import and cannot be unit-tested), takes
// its store / vector plane / embedder as arguments, and never opens the user's sidecar itself.
//
// The `hybrid` variant runs EXACTLY the routine `kb search --hybrid` runs: `hybridSearch` from
// src/hybrid.ts, with options from the one shared `searchOptsFromConfig` mapping (`evalHybridOpts`).
import { embedUnits, type EmbedReport } from "../src/embed.js";
import type { KbConfig, ResolvedSource } from "../src/config.js";
import type { EmbedItem, Embedder } from "../src/embedder.js";
import { evaluateAsync, type EvalRun, type EvalSearchFn, type GoldenItem, type RootRef } from "../src/eval.js";
import { hybridSearch } from "../src/hybrid.js";
import { searchOptsFromConfig } from "../src/search-opts.js";
import type { SqliteFtsStore } from "../src/sqlite-store.js";
import type { DocType, SearchOpts } from "../src/types.js";
import type { VectorFilter, VectorStore, VectorUnit } from "../src/vector-store.js";
import { buildVariantRow, COMPARATORS, percentile, variantsForSet, type SetInfo, type VariantRow } from "./sweep-rows.js";

/** A golden set to score (`SetInfo` says how the adoption rules treat it). */
export interface SweepSet extends SetInfo {
  items: GoldenItem[];
}

/** Options the hybrid variant passes to `hybridSearch` — identical to the ones `kb search --hybrid`
 *  builds (same helper, `hybrid: true`), with the eval tool path's `expandGraph`/`rerank` pinned off
 *  exactly as `kb eval` pins them. Test-plan #E37 compares this against the CLI's call. */
export function evalHybridOpts(cfg: KbConfig, sources: ResolvedSource[], k: number, extra: { docType?: DocType; root?: string } = {}): SearchOpts {
  return {
    limit: k,
    root: extra.root,
    docType: extra.docType,
    ...searchOptsFromConfig(cfg, { sources, overrides: { expandGraph: false, rerank: false, hybrid: true } }),
  };
}

/** The lexical twin of `evalHybridOpts` (hybrid forced OFF whatever the config says). */
export function evalLexicalOpts(cfg: KbConfig, sources: ResolvedSource[], k: number, extra: { docType?: DocType; root?: string } = {}): SearchOpts {
  return {
    limit: k,
    root: extra.root,
    docType: extra.docType,
    ...searchOptsFromConfig(cfg, { sources, overrides: { expandGraph: false, rerank: false, hybrid: false } }),
  };
}

/** Dense-only retrieval: embed the query, brute-force kNN, one slot per source (best vector wins,
 *  as the page's source dedup would). Row-unit hits resolve to their AGENTS file (the vector's
 *  path). Errors propagate — a dense-only run that cannot embed is a harness failure, not a score. */
export function denseSearchFn(embedder: Embedder, vs: VectorStore, o: { unit: VectorUnit | VectorUnit[]; filter?: VectorFilter; candidateK?: number }): EvalSearchFn {
  return async (q, limit) => {
    const res = await embedder.embed({ kind: "query", items: [{ text: q }] });
    const hits = vs.knn(embedder.model, o.unit, res.vectors[0], o.candidateK ?? Math.max(limit * 5, 50), o.filter);
    const seen = new Set<string>();
    const out: Array<{ root: string; path: string }> = [];
    for (const h of hits) {
      const key = `${h.root}\u001f${h.path}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ root: h.root, path: h.path });
      if (out.length >= limit) break;
    }
    return out;
  };
}

/** `null` when the model may be used for text, else the reason it must be omitted. */
async function textGate(e: Embedder): Promise<string | null> {
  try {
    const h = await e.health();
    return h.validated.text === true ? null : `model ${e.model} is not validated for text`;
  } catch (err) {
    return `embedding service unavailable for ${e.model}: ${(err as Error).message}`;
  }
}

/** Score `fns` (variant name → search routine) over one set, pairing every variant against its
 *  comparators. A baseline that scores 0 items is a harness failure, never a result. */
export async function scoreSet(
  set: SweepSet,
  fns: Record<string, EvalSearchFn>,
  o: { k: number; roots?: RootRef[]; media?: boolean },
): Promise<VariantRow[]> {
  const runs = new Map<string, EvalRun>();
  for (const name of variantsForSet(set.kind)) {
    const fn = fns[name];
    if (!fn) continue;
    const run = await evaluateAsync(fn, set.items, { k: o.k, roots: o.roots, media: o.media });
    if (run.n === 0) throw new Error(`[kb eval] ${set.name} / ${name}: 0 of ${run.unreachable} golden items reachable — harness misconfiguration, not a measurement`);
    runs.set(name, run);
  }
  const rows: VariantRow[] = [];
  for (const [name, run] of runs) {
    const bases: Record<string, EvalRun> = {};
    for (const c of COMPARATORS[name] ?? []) if (runs.has(c)) bases[c] = runs.get(c)!;
    rows.push(buildVariantRow(set.name, name, run, bases));
  }
  return rows;
}

export interface SweepInput {
  store: SqliteFtsStore;
  vec: VectorStore;
  embedder: Embedder;
  /** The small text-only embedder for `hybrid-small` (omitted → that variant is not run). */
  small?: Embedder;
  cfg: KbConfig;
  sources: ResolvedSource[];
  sets: SweepSet[];
  k?: number;
  roots?: RootRef[];
  /** MEDIA HOOK (wired by the harness script for the md→image / private text→audio sets): returns
   *  the search routines of a `media` set, keyed by `variantsForSet("media")` names. */
  mediaVariants?: (set: SweepSet) => Record<string, EvalSearchFn> | undefined;
}

export interface SweepOutput {
  rows: VariantRow[];
  /** Human-readable report lines: omitted rows, skipped sets, fallbacks. */
  notes: string[];
  /** Hybrid queries per variant whose dense leg did not contribute (fell back to lexical). */
  fallbacks: Record<string, number>;
}

/** The four text variants (`bm25`, `dense`, `hybrid`, `hybrid-small`) over every set. */
export async function runVariantSweep(inp: SweepInput): Promise<SweepOutput> {
  const k = inp.k ?? 10;
  const notes: string[] = [];
  const fallbacks: Record<string, number> = {};
  const rows: VariantRow[] = [];

  const gate = await textGate(inp.embedder);
  const smallGate = inp.small && !gate ? await textGate(inp.small) : null;
  if (gate) notes.push(`dense/hybrid rows omitted: ${gate}`);
  else if (smallGate) notes.push(`hybrid-small row omitted: ${smallGate}`);

  const hybridFn = (name: string, embedder: Embedder, cfg: KbConfig): EvalSearchFn => {
    const opts = evalHybridOpts(cfg, inp.sources, k);
    return async (q) => {
      const r = await hybridSearch(inp.store, embedder, inp.vec, q, opts);
      // `ok` with 0 candidates = nothing embedded for this model: the page is lexical, say so.
      if (r.dense.status !== "ok" || r.dense.candidates === 0) fallbacks[name] = (fallbacks[name] ?? 0) + 1;
      return r.hits;
    };
  };

  const lexOpts = evalLexicalOpts(inp.cfg, inp.sources, k);
  const text: Record<string, EvalSearchFn> = { bm25: (q, limit) => inp.store.search(q, { ...lexOpts, limit }) };
  if (!gate) {
    text.dense = denseSearchFn(inp.embedder, inp.vec, { unit: inp.cfg.omni.unit });
    text.hybrid = hybridFn("hybrid", inp.embedder, inp.cfg);
    if (inp.small && !smallGate) text["hybrid-small"] = hybridFn("hybrid-small", inp.small, { ...inp.cfg, omni: { ...inp.cfg.omni, model: inp.small.model } });
  }

  for (const set of inp.sets) {
    if (set.kind === "text") {
      rows.push(...(await scoreSet(set, text, { k, roots: inp.roots })));
      continue;
    }
    const fns = inp.mediaVariants?.(set);
    if (!fns) {
      notes.push(`media set ${set.name} skipped: no media variants wired (embed the set's media first)`);
      continue;
    }
    rows.push(...(await scoreSet(set, fns, { k, media: true })));
  }
  for (const [name, n] of Object.entries(fallbacks)) notes.push(`${name}: ${n} queries had no dense contribution (fell back to the lexical page)`);
  return { rows, notes, fallbacks };
}

export interface UnitAblationInput {
  store: SqliteFtsStore;
  vec: VectorStore;
  embedder: Embedder;
  sets: SweepSet[];
  k?: number;
  roots?: RootRef[];
  units?: Array<"file" | "chunk" | "row" | "fused">;
}

/** Dense retrieval per embedding unit (`file`, `chunk`, `row`, `fused`) over every text set. Builds
 *  each unit's vectors first (incremental, same writer as `kb embed`). */
export async function runUnitAblation(inp: UnitAblationInput): Promise<{ rows: VariantRow[]; notes: string[]; embedReports: EmbedReport[] }> {
  const k = inp.k ?? 10;
  const notes: string[] = [];
  const embedReports: EmbedReport[] = [];
  const rows: VariantRow[] = [];
  const gate = await textGate(inp.embedder);
  if (gate) return { rows, notes: [`unit ablation omitted: ${gate}`], embedReports };
  for (const unit of inp.units ?? ["file", "chunk", "row", "fused"]) {
    embedReports.push(await embedUnits(inp.store, inp.vec, inp.embedder, { unit }));
    const fn = denseSearchFn(inp.embedder, inp.vec, { unit });
    for (const set of inp.sets.filter((s) => s.kind === "text")) {
      const run = await evaluateAsync(fn, set.items, { k, roots: inp.roots });
      if (run.n === 0) throw new Error(`[kb eval] ${set.name} / dense:${unit}: 0 of ${run.unreachable} golden items reachable — harness misconfiguration, not a measurement`);
      rows.push(buildVariantRow(set.name, `dense:${unit}`, run));
    }
  }
  return { rows, notes, embedReports };
}

export interface LatencyStats {
  n: number;
  p50: number;
  p95: number;
}
const stats = (xs: number[]): LatencyStats => ({ n: xs.length, p50: +percentile(xs, 50).toFixed(2), p95: +percentile(xs, 95).toFixed(2) });

export interface CostReport {
  /** Items embedded per second, per modality (`text` always; others when `probes` are given). */
  throughputPerSec: Record<string, number>;
  vecCount: number;
  /** Payload bytes of this model's vectors (count × dim × 4). */
  vecBytes: number;
  embedQueryMs: LatencyStats;
  knnMs: LatencyStats;
  /** Hybrid end-to-end (embed + kNN + fusion + page). */
  hybridMs: LatencyStats;
}

export interface CostInput {
  store: SqliteFtsStore;
  vec: VectorStore;
  embedder: Embedder;
  cfg: KbConfig;
  sources: ResolvedSource[];
  queries: string[];
  /** Repeat each query this many times for the latency samples (default 3). */
  reps?: number;
  /** Non-text throughput probes (real-model runs): items of one modality per entry. */
  probes?: Array<{ modality: string; items: EmbedItem[] }>;
}

async function throughput(embedder: Embedder, items: EmbedItem[]): Promise<number> {
  const t = performance.now();
  await embedder.embed({ kind: "document", items });
  return +(items.length / Math.max((performance.now() - t) / 1000, 1e-6)).toFixed(1);
}

/** Cost columns of the report: embedding throughput, vector-plane size, kNN and hybrid latency. */
export async function measureCost(inp: CostInput): Promise<CostReport> {
  const reps = inp.reps ?? 3;
  const model = inp.embedder.model;
  const texts: EmbedItem[] = [];
  for (const root of inp.store.listRoots()) {
    for (const c of inp.store.listChunks(root)) if (texts.length < 32) texts.push({ text: `${c.headingPath}\n\n${c.body}`.slice(0, 2000) });
  }
  const throughputPerSec: Record<string, number> = { text: await throughput(inp.embedder, texts.length ? texts : inp.queries.map((text) => ({ text }))) };
  for (const p of inp.probes ?? []) throughputPerSec[p.modality] = await throughput(inp.embedder, p.items);

  const metas = inp.vec.list(model);
  const vecBytes = metas.reduce((s, m) => s + m.dim * 4, 0);

  const embedQ: number[] = [];
  const qvecs: Float32Array[] = [];
  for (const q of inp.queries) {
    const t = performance.now();
    const r = await inp.embedder.embed({ kind: "query", items: [{ text: q }] });
    embedQ.push(performance.now() - t);
    qvecs.push(r.vectors[0]);
  }
  const knn: number[] = [];
  for (let r = 0; r < reps; r++) {
    for (const v of qvecs) {
      const t = performance.now();
      inp.vec.knn(model, inp.cfg.omni.unit, v, inp.cfg.omni.candidateK);
      knn.push(performance.now() - t);
    }
  }
  const opts = evalHybridOpts({ ...inp.cfg, omni: { ...inp.cfg.omni, model } }, inp.sources, 10);
  const hyb: number[] = [];
  for (let r = 0; r < reps; r++) {
    for (const q of inp.queries) {
      const t = performance.now();
      await hybridSearch(inp.store, inp.embedder, inp.vec, q, opts);
      hyb.push(performance.now() - t);
    }
  }
  return { throughputPerSec, vecCount: metas.length, vecBytes, embedQueryMs: stats(embedQ), knnMs: stats(knn), hybridMs: stats(hyb) };
}
