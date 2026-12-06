/**
 * Three-stage dedup (tasks 5.1-5.4): exact normalized hash -> MinHash/LSH
 * near-duplicates over prompt+target -> optional embedding cosine pass.
 * Streaming: only hashes/signatures are retained, never example bodies.
 */
import { createHash } from "node:crypto";

export type DedupVerdict = "kept" | "exact" | "near" | "embedding";

export interface DedupOptions {
  near?: boolean;
  /** Estimated Jaccard at/above which two examples are near-duplicates. */
  nearThreshold?: number;
  perms?: number;
  bands?: number;
  /** Optional embedder (flag-gated, off by default). Brute-force O(n^2) cosine. */
  embed?: (text: string) => Promise<number[]>;
  embedThreshold?: number;
}

const MAX_TEXT = 8000;

export function normalizeForHash(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

function fnv(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

function mix(h: number, seed: number): number {
  let x = Math.imul(h ^ seed, 0x9e3779b1) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x85ebca6b) >>> 0;
  x ^= x >>> 13;
  return x >>> 0;
}

function shingles(text: string): number[] {
  // Long text: first and last half, so a shared prefix cannot hide a different target suffix.
  const bounded = text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT / 2)} ${text.slice(-MAX_TEXT / 2)}` : text;
  const words = normalizeForHash(bounded).split(" ");
  if (words.length < 3) return [fnv(words.join(" "))];
  const out: number[] = [];
  for (let i = 0; i + 3 <= words.length; i++) out.push(fnv(words.slice(i, i + 3).join(" ")));
  return out;
}

export class MinHashIndex {
  private readonly seeds: number[];
  private readonly rows: number;
  private readonly perms: number;
  private readonly bands: number;
  private readonly threshold: number;
  private readonly buckets = new Map<string, number[]>();
  private readonly sigs: Uint32Array[] = [];

  constructor(perms = 64, bands = 16, threshold = 0.85) {
    if (perms % bands !== 0) throw new Error("perms must be a multiple of bands");
    this.perms = perms;
    this.bands = bands;
    this.threshold = threshold;
    this.rows = perms / bands;
    this.seeds = Array.from({ length: perms }, (_v, k) => mix(k + 1, 0x5bd1e995));
  }

  signature(text: string): Uint32Array {
    const sig = new Uint32Array(this.perms).fill(0xffffffff);
    for (const h of shingles(text)) {
      for (let k = 0; k < this.perms; k++) {
        const v = mix(h, this.seeds[k]);
        if (v < sig[k]) sig[k] = v;
      }
    }
    return sig;
  }

  private bandKeys(sig: Uint32Array): string[] {
    const keys: string[] = [];
    for (let b = 0; b < this.bands; b++) {
      keys.push(`${b}:${Array.from(sig.subarray(b * this.rows, (b + 1) * this.rows)).join(",")}`);
    }
    return keys;
  }

  private bucket(key: string): number[] {
    let list = this.buckets.get(key);
    if (!list) this.buckets.set(key, (list = []));
    return list;
  }

  private similar(a: Uint32Array, b: Uint32Array): boolean {
    let same = 0;
    for (let k = 0; k < this.perms; k++) if (a[k] === b[k]) same++;
    return same / this.perms >= this.threshold;
  }

  /** True when `text` is a near-duplicate of an earlier one; otherwise indexes it. */
  checkAndAdd(text: string): boolean {
    const sig = this.signature(text);
    const keys = this.bandKeys(sig);
    if (keys.some((key) => (this.buckets.get(key) ?? []).some((id) => this.similar(this.sigs[id], sig)))) return true;
    const id = this.sigs.push(sig) - 1;
    for (const key of keys) this.bucket(key).push(id);
    return false;
  }
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export class Deduper {
  private readonly exact = new Set<string>();
  private readonly minhash?: MinHashIndex;
  private readonly vectors: number[][] = [];
  private readonly opts: DedupOptions;
  readonly counts: Record<DedupVerdict, number> = { kept: 0, exact: 0, near: 0, embedding: 0 };

  constructor(opts: DedupOptions = {}) {
    this.opts = opts;
    if (opts.near !== false) this.minhash = new MinHashIndex(opts.perms, opts.bands, opts.nearThreshold);
  }

  async accept(text: string): Promise<DedupVerdict> {
    const verdict = await this.judge(text);
    this.counts[verdict]++;
    return verdict;
  }

  private async judge(text: string): Promise<DedupVerdict> {
    const key = createHash("sha256").update(normalizeForHash(text)).digest("hex");
    if (this.exact.has(key)) return "exact";
    this.exact.add(key);
    if (this.minhash?.checkAndAdd(text)) return "near";
    if (this.opts.embed) {
      const vec = await this.opts.embed(text.slice(0, MAX_TEXT));
      const limit = this.opts.embedThreshold ?? 0.97;
      if (this.vectors.some((v) => cosine(v, vec) >= limit)) return "embedding";
      this.vectors.push(vec);
    }
    return "kept";
  }

  /** Dropped / considered. 0 when nothing was considered. */
  ratio(): number {
    const total = this.counts.kept + this.counts.exact + this.counts.near + this.counts.embedding;
    return total ? (total - this.counts.kept) / total : 0;
  }
}
