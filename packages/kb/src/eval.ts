// Retrieval-quality evaluation (design §6c Tier E, research §2.5).
// Scores search against a golden `query -> expected path-substring` set.
// Gate ranking changes on these metrics; track normal + paraphrase sets.
//
// change fix-kb-eval-measurement-integrity: loadGolden fixture contract (D3),
// two-tier expect normalization + filesystem-anchored reachability (D4).
import { existsSync, readdirSync } from "node:fs";
import type { KbStore, SearchOpts } from "./types.js";

export interface GoldenItem {
  q: string;
  expect: string; // path substring the correct result should match (root-agnostic)
}

/** A configured root, for expect normalization + reachability (design D4).
 *  `relPrefix` is the source dir relative to cwd; `dir` (absolute) is used only
 *  to resolve the root's top-level entries for the reachability rule (b). */
export interface RootRef {
  id: string;
  relPrefix: string;
  dir?: string;
}

export interface EvalMetrics {
  n: number;
  "P@1": number;
  "P@5": number;
  "Recall@K": number;
  MRR: number;
  "nDCG@K": number;
  /** Mean count of distinct `(root, path)` sources per top-K page (D8). */
  distinctSourcesAtK: number;
  /** Mean fraction of slots whose source already appeared earlier on the page. */
  duplicateSlotShare: number;
  /** Fraction of queries whose whole top-K page comes from one source. */
  singleSourcePageRate: number;
  avgLatencyMs: number;
  /** Items whose `expect` sits outside every configured root — reported, never
   *  searched, excluded from every metric above (design D4). `n + unreachable`
   *  always sums to the fixture size. */
  unreachable: number;
  /** The unreachable expect paths, only when the caller passes `verbose`. */
  unreachablePaths?: string[];
}

const MSG_SHAPES = `a bare array of {q, expect} items or an object with an "items" array`;

/** Load + validate a golden fixture (design D3). Accepts a bare array or an
 *  object with an `items` array (the mined sets' bundled shape); anything else
 *  throws naming BOTH accepted shapes + the file. Every item must carry a
 *  string `q` and a string `expect` — today a non-string expect is a SILENT
 *  zero (`includes(undefined)`); rejected items name file + array index.
 *  Provenance (`intent`/`minedAt` on the object shape) prints a stderr header
 *  and never affects scoring; stdout stays byte-clean for `--json` pipes. */
export function loadGolden(raw: unknown, file: string): GoldenItem[] {
  const isObj = raw !== null && typeof raw === "object" && !Array.isArray(raw);
  const items = Array.isArray(raw) ? raw : isObj && Array.isArray((raw as { items?: unknown }).items) ? ((raw as { items: unknown[] }).items) : undefined;
  if (!items) throw new Error(`golden fixture must be ${MSG_SHAPES} — got neither in ${file}`);
  const out = items.map((it, i) => {
    if (it === null || typeof it !== "object" || typeof (it as GoldenItem).q !== "string" || typeof (it as GoldenItem).expect !== "string") {
      throw new Error(`${file}: golden item [${i}] must be an object with string "q" and string "expect"`);
    }
    return { q: (it as GoldenItem).q, expect: (it as GoldenItem).expect };
  });
  const p = isObj ? (raw as { intent?: unknown; minedAt?: unknown }) : undefined;
  if (p && (p.intent !== undefined || p.minedAt !== undefined)) {
    console.error(`[kb eval] golden set ${file}: intent=${JSON.stringify(p.intent ?? null)} minedAt=${JSON.stringify(p.minedAt ?? null)} n=${out.length}`);
  }
  return out;
}

/** Normalize a relPrefix: forward slashes, no trailing separator, no "./". */
function normPrefix(p: string): string {
  return (p ?? "").replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
}

function hasSep(expect: string): boolean {
  return expect.includes("/") || expect.includes("\\");
}
function firstSeg(expect: string): string {
  return normPrefix(expect).split("/")[0];
}

/** Per-item result, kept so variants can be compared PAIRED (same item, same set). */
interface ItemScore {
  q: string;
  expect: string;
  /** 1-based rank of the first matching hit; 0 = not in the top-K page. */
  rank: number;
  /** Reciprocal rank (0 on a miss). */
  rr: number;
  /** 1 when the target is anywhere in the top-K page (Recall@K), else 0. */
  hit: number;
  /** Fraction of the page's slots whose source already appeared earlier (0 on an empty page). */
  dupShare: number;
}

/** `evaluateAsync` result: the usual metrics plus the per-item scores (aligned across variants
 *  of one set — reachability depends only on `expect`). */
export type EvalRun = EvalMetrics & { items: ItemScore[] };

/** Minimal hit shape scoring reads. */
type EvalHit = { root: string; path: string };

/** An async search routine for `evaluateAsync`: `(query, limit) => ranked hits`. */
export type EvalSearchFn = (q: string, limit: number) => Promise<EvalHit[]> | EvalHit[];

/** Scoring core shared by `evaluate` (sync store) and `evaluateAsync` (any async routine,
 *  e.g. the dense/hybrid CLI routine): reachability, expect normalization, accumulators. The
 *  two entry points differ ONLY in how a result page is obtained. */
function makeScorer(roots: RootRef[] | undefined, media = false) {
  // --- Reachability scaffolding (design D4, filesystem-anchored). ---
  const firstSegs = new Set<string>(); // (a) first segments of configured root prefixes
  const topSegs = new Set<string>(); // (b) top-level entries of the configured root dirs
  for (const r of roots ?? []) {
    // An empty-relPrefix root (root === cwd) has NO first segment to contribute
    // to rule (a); it still contributes its top-level entries to rule (b). Only
    // named roots can satisfy rule (a) — an item under a named root is inside
    // the configured roots and must never be marked unreachable (spec R3).
    if (r.dir && existsSync(r.dir)) {
      try {
        for (const e of readdirSync(r.dir)) topSegs.add(e);
      } catch {
        // unreadable root dir → rule (b) contributes nothing for it
      }
    }
    const rel = normPrefix(r.relPrefix);
    if (rel) firstSegs.add(rel.split("/")[0]);
  }
  const isUnreachable = (expect: string): boolean => {
    if (media) return false; // media sets: `expect` is a media file path, matched by the media matcher
    if (!hasSep(expect)) return false; // bare basename → reachable attempt
    const seg = firstSeg(expect);
    if (firstSegs.has(seg)) return false; // rule (a)
    return !topSegs.has(seg); // rule (b): first segment is a top-level entry of some root dir
  };
  // --- Candidate generation: longest separator-checked prefix strip. ---
  const prefixes = (roots ?? []).map((r) => normPrefix(r.relPrefix)).filter((p) => p.length > 0).sort((a, b) => b.length - a.length);
  const candidates = (expect: string): string[] => {
    if (media) {
      const base = expect.replace(/\\/g, "/").split("/").pop() ?? expect;
      return base === expect ? [expect] : [expect, base]; // full path, else the file name
    }
    for (const p of prefixes) {
      if (expect.startsWith(p + "/") || expect.startsWith(p + "\\")) return [expect.slice(p.length + 1), expect];
    }
    return [expect]; // raw expect always kept as a second candidate
  };

  let p1 = 0, p5 = 0, recall = 0, mrr = 0, ndcg = 0, lat = 0, searched = 0;
  // Redundancy accumulators (D8). Precision/recall are blind to page composition
  // by construction, so redundancy is tracked as its own first-class metric.
  let distinct = 0, dupShare = 0, singleSource = 0, pages = 0;
  const unreachablePaths: string[] = [];
  const items: ItemScore[] = [];
  return {
    /** Unreachable items are decided BEFORE retrieval: no search call, no
     *  latency, no contribution to any rank/redundancy/latency metric (D4). */
    skip(g: GoldenItem): boolean {
      if (!isUnreachable(g.expect)) return false;
      unreachablePaths.push(g.expect);
      return true;
    },
    record(g: GoldenItem, res: EvalHit[], ms: number): void {
      const cands = candidates(g.expect);
      lat += ms;
      searched++;
      let first = 0;
      res.forEach((r, i) => {
        if (!first && cands.some((c) => r.path.includes(c))) first = i + 1;
      });
      if (first === 1) p1++;
      if (first >= 1 && first <= 5) p5++;
      if (first >= 1) {
        recall++;
        mrr += 1 / first;
        ndcg += 1 / Math.log2(first + 1); // IDCG=1 (single relevant target)
      }
      let itemDup = 0;
      if (res.length) {
        const sources = new Set(res.map((r) => `${r.root}\u001f${r.path}`));
        distinct += sources.size;
        itemDup = (res.length - sources.size) / res.length;
        dupShare += itemDup;
        if (sources.size === 1) singleSource++;
        pages++;
      }
      items.push({ q: g.q, expect: g.expect, rank: first, rr: first ? 1 / first : 0, hit: first ? 1 : 0, dupShare: itemDup });
    },
    finish(verbose?: boolean): EvalRun {
      const n = searched; // golden.length - unreachable; may be 0 → all metrics 0
      const m: EvalMetrics = {
        n,
        "P@1": +(p1 / (n || 1)).toFixed(3),
        "P@5": +(p5 / (n || 1)).toFixed(3),
        "Recall@K": +(recall / (n || 1)).toFixed(3),
        MRR: +(mrr / (n || 1)).toFixed(3),
        "nDCG@K": +(ndcg / (n || 1)).toFixed(3),
        distinctSourcesAtK: +(distinct / (pages || 1)).toFixed(3),
        duplicateSlotShare: +(dupShare / (pages || 1)).toFixed(3),
        singleSourcePageRate: +(singleSource / (pages || 1)).toFixed(3),
        avgLatencyMs: +(lat / (n || 1)).toFixed(2),
        unreachable: unreachablePaths.length,
      };
      if (verbose) m.unreachablePaths = [...unreachablePaths];
      return { ...m, items };
    },
  };
}

export function evaluate(store: KbStore, golden: GoldenItem[], opts: SearchOpts & { k?: number; roots?: RootRef[]; verbose?: boolean } = {}): EvalMetrics {
  const { k = 10, roots, verbose, ...search } = opts;
  const sc = makeScorer(roots);
  for (const g of golden) {
    if (sc.skip(g)) continue;
    const t = performance.now();
    const res = store.search(g.q, { ...search, limit: k });
    sc.record(g, res, performance.now() - t);
  }
  const { items: _items, ...metrics } = sc.finish(verbose);
  return metrics;
}

/** Async twin of `evaluate` for routines that cannot be a sync `store.search` (dense/hybrid:
 *  the query must be embedded first). Same scoring core, so the numbers are comparable with
 *  `evaluate`'s; adds the per-item scores for paired comparison. `media: true` scores a media set
 *  (`expect` = media file path, matched by full path or file name, not subject to kb-root
 *  reachability). See change: add-omni-embedding-retrieval, design D5/D8. */
export async function evaluateAsync(
  searchFn: EvalSearchFn,
  golden: GoldenItem[],
  opts: { k?: number; roots?: RootRef[]; verbose?: boolean; media?: boolean } = {},
): Promise<EvalRun> {
  const { k = 10, roots, verbose, media } = opts;
  const sc = makeScorer(roots, media);
  for (const g of golden) {
    if (sc.skip(g)) continue;
    const t = performance.now();
    const res = await searchFn(g.q, k);
    sc.record(g, res, performance.now() - t);
  }
  return sc.finish(verbose);
}
