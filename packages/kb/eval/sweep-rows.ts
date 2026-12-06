// Paired-fixture reporting for the lane-composition sweep (design D6,
// change fix-kb-search-lane-composition).
//
// The two lanes trade off against each other, so a row reporting ONE fixture is
// not evidence for a default — it is the exact shape that hides a regression.
// This module builds a row that carries both metric groups side by side and
// refuses to build one that does not. Extracted from `run-fixtures.ts` so the
// invariant is assertable in-process (the script indexes the whole repo on
// import and can never be unit-tested).
import type { EvalMetrics, EvalRun } from "../src/eval.js";

/** The fixtures every sweep row must carry. */
export const PAIRED_SETS = ["source-intent", "markdown-intent"] as const;
export type PairedSet = (typeof PAIRED_SETS)[number];

/** Metrics projected into a row, per fixture. */
const REPORTED = ["n", "P@1", "P@5", "Recall@K", "MRR", "nDCG@K", "avgLatencyMs"] as const;

/** Build one sweep row carrying BOTH fixtures' metric groups.
 *  Throws when a fixture is absent or scored zero items — a missing or empty
 *  group is a harness error, never a silent cell. */
export function buildPairedRow(variant: string, bySet: Map<string, EvalMetrics>): Record<string, unknown> {
  const row: Record<string, unknown> = { variant };
  for (const set of PAIRED_SETS) {
    const m = bySet.get(set);
    if (!m) throw new Error(`sweep row "${variant}": the ${set} fixture is missing — a row must report BOTH golden sets (design D6)`);
    if (m.n === 0) throw new Error(`sweep row "${variant}": the ${set} fixture scored 0 items — harness misconfiguration, not a measurement`);
    for (const k of REPORTED) row[`${set} ${k === "Recall@K" ? "R@10" : k}`] = m[k];
  }
  return row;
}

// ---------------------------------------------------------------------------------------------
// Dense/hybrid variant rows, paired statistics, adoption rules
// (change add-omni-embedding-retrieval, design D8, spec kb-retrieval-eval).
// Pure functions over `EvalRun`s / rows, so the rules are assertable with synthetic rows.
// ---------------------------------------------------------------------------------------------
/** One paired comparison of a variant against a comparator over the SAME items. */
export interface Paired {
  /** Mean per-item difference (variant − comparator). */
  delta: number;
  /** 95% percentile-bootstrap CI of the mean difference. */
  lo: number;
  hi: number;
  wins: number;
  losses: number;
  ties: number;
}

/** Deterministic PRNG (mulberry32) so a report is reproducible run to run. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const EPS = 1e-9;

/** Paired bootstrap of `variant − base` over aligned per-item scores. */
export function pairedBootstrap(variant: number[], base: number[], opts: { iters?: number; seed?: number } = {}): Paired {
  if (variant.length !== base.length) throw new Error(`paired scores must be aligned: ${variant.length} vs ${base.length} items`);
  const n = variant.length;
  const diffs = variant.map((v, i) => v - base[i]);
  let wins = 0, losses = 0, ties = 0;
  for (const d of diffs) d > EPS ? wins++ : d < -EPS ? losses++ : ties++;
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / (xs.length || 1);
  const delta = mean(diffs);
  if (n === 0 || (wins === 0 && losses === 0)) return { delta, lo: delta, hi: delta, wins, losses, ties };
  const iters = opts.iters ?? 2000;
  const rnd = prng(opts.seed ?? 20260927);
  const means: number[] = [];
  for (let b = 0; b < iters; b++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += diffs[Math.floor(rnd() * n)];
    means.push(s / n);
  }
  means.sort((x, y) => x - y);
  return { delta, lo: means[Math.floor(0.025 * (iters - 1))], hi: means[Math.ceil(0.975 * (iters - 1))], wins, losses, ties };
}

/** Nearest-rank percentile of a copy of `xs` (0 for an empty list). */
export function percentile(xs: number[], p: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}

/** A variant's report row for one golden set: the usual metrics plus paired deltas per comparator. */
export interface VariantRow {
  set: string;
  variant: string;
  n: number;
  "P@1": number;
  "P@5": number;
  "R@10": number;
  MRR: number;
  dupShare: number;
  ms: number;
  /** comparator variant name → paired ΔMRR / ΔR@10 / Δduplicate-slot-share (empty for a baseline). */
  vs: Record<string, { mrr: Paired; r10: Paired; dup: Paired }>;
}

export function buildVariantRow(set: string, variant: string, run: EvalRun, bases: Record<string, EvalRun> = {}): VariantRow {
  const vs: VariantRow["vs"] = {};
  for (const [name, b] of Object.entries(bases)) {
    if (b.items.length !== run.items.length) throw new Error(`${set}: ${variant} vs ${name}: item scores are not aligned (${run.items.length} vs ${b.items.length})`);
    const col = (r: EvalRun, f: "rr" | "hit" | "dupShare") => r.items.map((i) => i[f]);
    vs[name] = {
      mrr: pairedBootstrap(col(run, "rr"), col(b, "rr")),
      r10: pairedBootstrap(col(run, "hit"), col(b, "hit")),
      dup: pairedBootstrap(col(run, "dupShare"), col(b, "dupShare")),
    };
  }
  return { set, variant, n: run.n, "P@1": run["P@1"], "P@5": run["P@5"], "R@10": run["Recall@K"], MRR: run.MRR, dupShare: run.duplicateSlotShare, ms: run.avgLatencyMs, vs };
}

const f3 = (x: number) => (x >= 0 ? "+" : "") + x.toFixed(3);
const ci = (p: Paired) => `[${f3(p.lo)}, ${f3(p.hi)}]`;

/** Flat `console.table` row; paired columns are against the first comparator (`bm25` when present). */
export function variantTableRow(row: VariantRow): Record<string, unknown> {
  const out: Record<string, unknown> = { set: row.set, variant: row.variant, n: row.n, "P@1": row["P@1"], "P@5": row["P@5"], "R@10": row["R@10"], MRR: row.MRR, dupShare: row.dupShare, ms: row.ms };
  const name = row.vs.bm25 ? "bm25" : Object.keys(row.vs)[0];
  if (name) {
    const p = row.vs[name];
    Object.assign(out, { vs: name, ΔMRR: f3(p.mrr.delta), "ΔMRR CI": ci(p.mrr), "ΔR@10": f3(p.r10.delta), "ΔR@10 CI": ci(p.r10), "W/L/T": `${p.mrr.wins}/${p.mrr.losses}/${p.mrr.ties}` });
  }
  return out;
}

/** What a golden set is, for the adoption rules. */
export interface SetInfo {
  name: string;
  /** `media` sets are scored by the omni model on raw media; baselines use transcript/alt text. */
  kind: "text" | "media";
  /** The non-click-mined paraphrase set (adoption rule 1's gain evidence). */
  paraphrase?: boolean;
  /** A bundled click-mined set (adoption rule 1's no-regression evidence). */
  clickMined?: boolean;
}

/** Variants planned per set kind. The small text embedder NEVER sees raw media (spec: it is only
 *  a baseline over transcript/alt text, hence the `-alt` variants). */
export function variantsForSet(kind: SetInfo["kind"]): string[] {
  return kind === "text" ? ["bm25", "dense", "hybrid", "hybrid-small"] : ["omni", "bm25-alt", "small-alt"];
}

/** Which comparators each variant is paired against (when present in the set). */
export const COMPARATORS: Record<string, string[]> = {
  dense: ["bm25"],
  hybrid: ["bm25", "hybrid-small"],
  "hybrid-small": ["bm25"],
  omni: ["bm25-alt", "small-alt"],
};

export interface Recommendation {
  rule: 1 | 2 | 3;
  recommended: boolean;
  /** `hybrid: recommended` | `hybrid: not recommended — <failing conditions>` (rule-specific subject). */
  statement: string;
  reasons: string[];
  /** Sets the rule actually used. */
  sets: string[];
}

const SMALL_ON_RAW_MEDIA = new Set(["dense-small", "hybrid-small"]);
const gain = (p?: Paired) => !!p && p.lo > 0;
const loss = (p?: Paired) => !!p && p.hi < 0;

function verdict(rule: 1 | 2 | 3, subject: string, reasons: string[], sets: string[]): Recommendation {
  const recommended = reasons.length === 0;
  return { rule, recommended, reasons, sets, statement: recommended ? `${subject}: recommended` : `${subject}: not recommended — ${reasons.join("; ")}` };
}

/** Adoption rules of spec kb-retrieval-eval, computed over report rows. Recommendations never
 *  change a default — this is a pure report function. */
export function recommend(rows: VariantRow[], sets: SetInfo[]): Recommendation[] {
  const kindOf = new Map(sets.map((s) => [s.name, s.kind]));
  for (const r of rows) {
    if (kindOf.get(r.set) === "media" && SMALL_ON_RAW_MEDIA.has(r.variant)) {
      throw new Error(`${r.set}: the small text embedder is never scored against raw media (variant ${r.variant}); use the transcript/alt-text baselines`);
    }
  }
  const get = (set: string, variant: string) => rows.find((r) => r.set === set && r.variant === variant);

  // Rule 1 — hybrid.
  const r1: string[] = [];
  const para = sets.find((s) => s.paraphrase);
  const paraRow = para && get(para.name, "hybrid")?.vs.bm25;
  if (!para || !paraRow) r1.push(`paraphrase set ${para?.name ?? "(none)"} not scored`);
  else if (!gain(paraRow.mrr)) r1.push(`${para.name} ΔMRR CI ${ci(paraRow.mrr)} does not exclude zero in favour of hybrid`);
  const r1sets: string[] = [];
  for (const s of sets) {
    const p = get(s.name, "hybrid")?.vs.bm25;
    if (!p) continue;
    r1sets.push(s.name);
    if (s.clickMined && loss(p.mrr)) r1.push(`MRR dropped significantly on ${s.name} (ΔMRR CI ${ci(p.mrr)})`);
    if (s.clickMined && loss(p.r10)) r1.push(`R@10 dropped significantly on ${s.name} (ΔR@10 CI ${ci(p.r10)})`);
    if (p.dup.lo > 0) r1.push(`duplicate-slot share rose significantly on ${s.name} (CI ${ci(p.dup)})`);
  }

  // Rule 2 — omni vs the small text embedder, text sets only.
  const r2: string[] = [];
  const r2sets: string[] = [];
  for (const s of sets.filter((x) => x.kind === "text")) {
    const p = get(s.name, "hybrid")?.vs["hybrid-small"];
    if (!p) continue;
    r2sets.push(s.name);
    if (!gain(p.mrr)) r2.push(`hybrid ΔMRR over hybrid-small on ${s.name} has CI ${ci(p.mrr)} (does not exclude zero in favour of omni)`);
  }
  if (!r2sets.length) r2.push("no text set scored against hybrid-small");

  // Rule 3 — media indexing, omni vs transcript/alt-text baselines on ≥1 media set.
  const r3: string[] = [];
  const r3sets: string[] = [];
  let beat = false;
  for (const s of sets.filter((x) => x.kind === "media")) {
    const vs = get(s.name, "omni")?.vs;
    if (!vs) continue;
    r3sets.push(s.name);
    const missing = ["bm25-alt", "small-alt"].filter((b) => !gain(vs[b]?.mrr));
    if (!missing.length) beat = true;
    else r3.push(`omni does not beat ${missing.join(" and ")} on ${s.name}`);
  }
  if (!r3sets.length) r3.push("no media set scored (a text-only model cannot embed raw media)");
  else if (beat) r3.length = 0;

  return [verdict(1, "hybrid", r1, r1sets), verdict(2, "omni over small embedder", r2, r2sets), verdict(3, "media indexing", r3, r3sets)];
}
