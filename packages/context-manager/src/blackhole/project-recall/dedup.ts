// Forked from pi-blackhole v0.5.20 src/project-recall/dedup.ts (MIT, © 2026 k0valik).
/**
 * Near-duplicate clustering for the observational-memory corpus.
 *
 * Receipts: plan-07 §19.4 —
 *  - exact normalized-content grouping first (halves real corpora; kills
 *    fork/move inflation and pipeline record bursts),
 *  - levenshtein clustering as a *refinement* over group representatives,
 *  - Sørensen-Dice token-set similarity as a second refinement pass over the
 *    remaining reps (catches paraphrases that share vocabulary but reorder
 *    words — where edit distance alone falls short), combined with a floor
 *    on Levenshtein so pure keyword overlap cannot merge distinct facts,
 *  - recurrence signal is damped: log(1 + distinctSessions), never raw counts.
 */

import type { Relevance } from "../om/ledger/types.js";
import type { CorpusObservation, CorpusReflection } from "./corpus.js";

const NORM_CAP = 600;
const FUZZY_THRESHOLD = 0.88;
const SORENSEN_FUZZY_THRESHOLD = 0.7;
const SORENSEN_MIN_LEVENSHTEIN = 0.45;

/**
 * Tokens stripped before similarity scoring — "user"/"agent" appear in the
 * vast majority of observations and would dominate token-set overlap.
 */
export const STOP_WORDS: ReadonlySet<string> = new Set([
  "user",
  "agent",
  "assistant",
  // relevance labels are rank words, not topics
  "critical",
  "high",
  "medium",
  "low",
  // generic path components (scope dirs, cwd paths)
  "home",
  "projects",
  "github",
  "git",
  "the",
  "a",
  "an",
  "to",
  "of",
  "in",
  "for",
  "on",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "being",
  "it",
  "its",
  "this",
  "that",
  "these",
  "those",
  "and",
  "but",
  "or",
  "with",
  "at",
  "from",
  "as",
  "into",
  "through",
  "during",
  "before",
  "after",
  "above",
  "below",
  "between",
  "out",
  "off",
  "over",
  "under",
  "again",
  "further",
  "then",
  "once",
  "here",
  "there",
  "when",
  "where",
  "why",
  "how",
  "all",
  "any",
  "each",
  "every",
  "both",
  "few",
  "more",
  "most",
  "other",
  "some",
  "such",
  "no",
  "nor",
  "not",
  "only",
  "own",
  "same",
  "so",
  "than",
  "too",
  "very",
  "just",
  "about",
  "also",
  "because",
  "until",
  "while",
  "which",
  "who",
  "whom",
  "i",
  "me",
  "my",
  "we",
  "our",
  "you",
  "your",
  "he",
  "she",
  "they",
  "them",
  "their",
  "have",
  "has",
  "had",
  "do",
  "does",
  "did",
  "will",
  "would",
  "could",
  "should",
  "may",
  "might",
  "can",
  "shall",
  "need",
  "used",
  "using",
  "one",
  "two",
  "new",
  "old",
  "via",
  "per",
  "etc",
]);

/**
 * Root synonym and base mappings for technical verbs, nouns, and modifiers across
 * software development workflows and programming ecosystems.
 */
const TECHNICAL_ROOTS: Record<string, string> = {
  initialize: "init",
  initialization: "init",
  initialized: "init",
  initializes: "init",
  initializer: "init",
  configure: "config",
  configuration: "config",
  configuring: "config",
  configured: "config",
  configures: "config",
  authenticate: "auth",
  authentication: "auth",
  authenticated: "auth",
  authenticates: "auth",
  synchronous: "sync",
  synchronized: "sync",
  synchronization: "sync",
  synchronize: "sync",
  synchronizing: "sync",
  deprecate: "deprec",
  deprecation: "deprec",
  deprecated: "deprec",
  deprecates: "deprec",
  allocate: "alloc",
  allocation: "alloc",
  allocated: "alloc",
  allocator: "alloc",
  destructure: "destruct",
  destructured: "destruct",
  destructuring: "destruct",
  destructor: "destruct",
  destruction: "destruct",
  validate: "valid",
  validation: "valid",
  validator: "valid",
  validated: "valid",
  validates: "valid",
  validating: "valid",
  sanitize: "sanit",
  sanitization: "sanit",
  sanitized: "sanit",
  sanitizer: "sanit",
  normalize: "normal",
  normalization: "normal",
  normalized: "normal",
  normalizer: "normal",
  refactor: "refactor",
  refactored: "refactor",
  refactoring: "refactor",
  refactors: "refactor",
  rebase: "rebas",
  rebasing: "rebas",
  rebased: "rebas",
  serialize: "serializ",
  serialization: "serializ",
  serialized: "serializ",
  serializer: "serializ",
  serializers: "serializ",
  optimize: "optim",
  optimization: "optim",
  optimized: "optim",
  optimizer: "optim",
  compress: "compress",
  compression: "compress",
  compressed: "compress",
  compressor: "compress",
  transpile: "transpil",
  transpilation: "transpil",
  transpiled: "transpil",
  transpiler: "transpil",
  migrate: "migrat",
  migration: "migrat",
  migrated: "migrat",
  migrates: "migrat",
  migrating: "migrat",
  subscribe: "subscrib",
  subscription: "subscrib",
  subscribed: "subscrib",
  subscriber: "subscrib",
  resolve: "resolv",
  resolution: "resolv",
  resolved: "resolv",
  resolver: "resolv",
  implement: "implement",
  implementation: "implement",
  implemented: "implement",
  implementer: "implement",
  execute: "execut",
  execution: "execut",
  executed: "execut",
  executor: "execut",
  executable: "execut",
  register: "regist",
  registration: "regist",
  registered: "regist",
  registry: "regist",
  registrar: "regist",
  compact: "compact",
  compaction: "compact",
  compacted: "compact",
  compactor: "compact",
  prune: "prun",
  pruning: "prun",
  pruned: "prun",
  pruner: "prun",
  reflect: "reflect",
  reflection: "reflect",
  reflector: "reflect",
  reflected: "reflect",
  observe: "observ",
  observation: "observ",
  observer: "observ",
  observed: "observ",
};

/**
 * Widened rule-based suffix stemmer for English content and multi-ecosystem technical terms.
 * Maps common grammatical variants, agentive nouns, action verbs, and derivational suffixes
 * to a shared root form for higher token-set overlap.
 */
export function stemToken(token: string): string {
  if (token.length <= 3) return token;
  const directRoot = Object.prototype.hasOwnProperty.call(TECHNICAL_ROOTS, token)
    ? TECHNICAL_ROOTS[token]
    : undefined;
  if (directRoot) return directRoot;

  let word = token;

  // Step 1: Plurals and past tense / participles
  if (word.endsWith("sses")) {
    word = word.slice(0, -2);
  } else if (word.endsWith("ies") && word.length > 4) {
    word = `${word.slice(0, -3)}y`;
  } else if (word.endsWith("ss")) {
    // Keep 'ss' (e.g., 'process', 'pass')
  } else if (
    word.endsWith("s") &&
    word.length > 3 &&
    !word.endsWith("us") &&
    !word.endsWith("is")
  ) {
    word = word.slice(0, -1);
  }

  if (word.endsWith("eed") && word.length > 4) {
    word = word.slice(0, -1);
  } else if (word.endsWith("ed") && word.length > 4) {
    word = word.slice(0, -2);
    if (word.endsWith("i")) word = `${word.slice(0, -1)}y`;
  } else if (word.endsWith("ing") && word.length > 5) {
    word = word.slice(0, -3);
    if (word.endsWith("i")) word = `${word.slice(0, -1)}y`;
  }

  // Step 2: Agentive and handler nouns (-ers, -ors, -er, -or)
  if (word.length > 5) {
    if (word.endsWith("ers") || word.endsWith("ors")) {
      word = word.slice(0, -3);
    } else if (word.endsWith("er") || word.endsWith("or")) {
      word = word.slice(0, -2);
    }
  }

  // Step 3: Derivational and capability suffixes (-ability, -ation, -ment, -ness, etc.)
  if (word.length > 6) {
    if (word.endsWith("ability") || word.endsWith("ibility")) {
      word = word.slice(0, -7);
    } else if (word.endsWith("ation") || word.endsWith("ition")) {
      word = word.slice(0, -5);
    } else if (word.endsWith("ction") || word.endsWith("stion")) {
      word = word.slice(0, -3); // compaction -> compact, ingestion -> ingest
    } else if (word.endsWith("tion") || word.endsWith("sion")) {
      word = word.slice(0, -2);
    } else if (word.endsWith("ment") || word.endsWith("ness")) {
      word = word.slice(0, -4);
    } else if (word.endsWith("able") || word.endsWith("ible")) {
      word = word.slice(0, -4);
    } else if (word.endsWith("ance") || word.endsWith("ence")) {
      word = word.slice(0, -4);
    } else if (word.endsWith("ity") || word.endsWith("ous")) {
      word = word.slice(0, -3);
    } else if (word.endsWith("ful") || word.endsWith("ive")) {
      word = word.slice(0, -3);
    } else if (word.endsWith("ize") || word.endsWith("ise")) {
      word = word.slice(0, -3);
    } else if (word.endsWith("ify") || word.endsWith("ied")) {
      word = word.slice(0, -3);
    } else if (word.endsWith("ly") && word.length > 5) {
      word = word.slice(0, -2);
    }
  }

  if (Object.prototype.hasOwnProperty.call(TECHNICAL_ROOTS, word)) return TECHNICAL_ROOTS[word];

  return word.length >= 3 ? word : token;
}

/**
 * Split content into normalized surface tokens before morphological stemming.
 *
 * Topic matching uses the stemmed form, while topic labels need the original
 * words (for example, "register" rather than the internal stem "regist").
 */
export function tokenizeSurfaceContent(content: string): string[] {
  // Expand common contractions so "don't" and "do not" share tokens
  const expanded = content
    .replace(/\bdon't\b/gi, "do not")
    .replace(/\bcan't\b/gi, "cannot")
    .replace(/\bwon't\b/gi, "will not")
    .replace(/\bisn't\b/gi, "is not")
    .replace(/\baren't\b/gi, "are not")
    .replace(/\bwasn't\b/gi, "was not")
    .replace(/\bweren't\b/gi, "were not")
    .replace(/\bhasn't\b/gi, "has not")
    .replace(/\bhaven't\b/gi, "have not")
    .replace(/\bhadn't\b/gi, "had not")
    .replace(/\bdoesn't\b/gi, "does not")
    .replace(/\bdidn't\b/gi, "did not")
    .replace(/\bcouldn't\b/gi, "could not")
    .replace(/\bshouldn't\b/gi, "should not")
    .replace(/\bwouldn't\b/gi, "would not")
    .replace(/\bmustn't\b/gi, "must not")
    .replace(/\bneedn't\b/gi, "need not")
    .replace(/\bit's\b/gi, "it is")
    .replace(/\bthat's\b/gi, "that is")
    .replace(/\bwhat's\b/gi, "what is")
    .replace(/\bthere's\b/gi, "there is")
    .replace(/\bhere's\b/gi, "here is")
    .replace(/\bhow's\b/gi, "how is")
    .replace(/\bwho's\b/gi, "who is")
    .replace(/\bi'm\b/gi, "i am")
    .replace(/\byou're\b/gi, "you are")
    .replace(/\bwe're\b/gi, "we are")
    .replace(/\bthey're\b/gi, "they are");
  // Split camelCase and PascalCase before stripping non-alpha
  const splitCamel = expanded.replace(/([a-z])([A-Z])/g, "$1 $2");
  const rawTokens = splitCamel
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(
      (t) =>
        t.length >= 3 &&
        !STOP_WORDS.has(t) &&
        !/^\d+$/.test(t) &&
        // Filter commit-like hex sequences (a7a15b5a, 837530d7, etc.)
        !/^[a-f0-9]{7,}$/i.test(t) &&
        // Filter single letters attached to parens/hyphens
        !/^[a-z]$/.test(t),
    );
  return rawTokens;
}

/** Normalized, stop-word-stripped and stemmed token list for a piece of content. */
export function tokenizeContent(content: string): string[] {
  return tokenizeSurfaceContent(content).map(stemToken);
}

/**
 * 64-bit SimHash locality-sensitive fingerprint.
 * Fast bitwise signature of a token multiset for O(1) candidate pruning.
 */
export function computeSimHash64(tokens: string[]): bigint {
  if (tokens.length === 0) return 0n;
  const v = new Int32Array(64);
  for (const token of tokens) {
    // Corpus data is parsed from external session JSONL. Keep a malformed
    // token from aborting the whole export instead of assuming runtime types
    // always match the compile-time string[] declaration.
    if (typeof token !== "string") continue;
    // FNV-1a 64-bit hash
    let h = 0xcbf29ce484222325n;
    const prime = 0x100000001b3n;
    for (let i = 0; i < token.length; i++) {
      h ^= BigInt(token.charCodeAt(i));
      h = (h * prime) & 0xffffffffffffffffn;
    }
    for (let i = 0; i < 64; i++) {
      const bit = (h >> BigInt(i)) & 1n;
      v[i] += bit === 1n ? 1 : -1;
    }
  }
  let fingerprint = 0n;
  for (let i = 0; i < 64; i++) {
    if (v[i] > 0) {
      fingerprint |= 1n << BigInt(i);
    }
  }
  return fingerprint;
}

/** Hamming distance between two 64-bit BigInt fingerprints. */
export function simHashHammingDistance(a: bigint, b: bigint): number {
  let x = a ^ b;
  let count = 0;
  while (x > 0n) {
    count += Number(x & 1n);
    x >>= 1n;
  }
  return count;
}

export function normalizeContent(content: string): string {
  // Expand common contractions so "don't" and "do not" normalize identically
  const expanded = content
    .replace(/\bdon't\b/gi, "do not")
    .replace(/\bcan't\b/gi, "cannot")
    .replace(/\bwon't\b/gi, "will not")
    .replace(/\bisn't\b/gi, "is not")
    .replace(/\baren't\b/gi, "are not")
    .replace(/\bwasn't\b/gi, "was not")
    .replace(/\bweren't\b/gi, "were not")
    .replace(/\bhasn't\b/gi, "has not")
    .replace(/\bhaven't\b/gi, "have not")
    .replace(/\bhadn't\b/gi, "had not")
    .replace(/\bdoesn't\b/gi, "does not")
    .replace(/\bdidn't\b/gi, "did not")
    .replace(/\bcouldn't\b/gi, "could not")
    .replace(/\bshouldn't\b/gi, "should not")
    .replace(/\bwouldn't\b/gi, "would not")
    .replace(/\bmustn't\b/gi, "must not")
    .replace(/\bneedn't\b/gi, "need not")
    .replace(/\bit's\b/gi, "it is")
    .replace(/\bthat's\b/gi, "that is")
    .replace(/\bwhat's\b/gi, "what is")
    .replace(/\bthere's\b/gi, "there is")
    .replace(/\bhere's\b/gi, "here is")
    .replace(/\bhow's\b/gi, "how is")
    .replace(/\bwho's\b/gi, "who is")
    .replace(/\bi'm\b/gi, "i am")
    .replace(/\byou're\b/gi, "you are")
    .replace(/\bwe're\b/gi, "we are")
    .replace(/\bthey're\b/gi, "they are");
  return expanded
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, NORM_CAP);
}

function levenshteinSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  let prev: number[] = Array.from({ length: b.length + 1 });
  let cur: number[] = Array.from({ length: b.length + 1 });
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (ca === b.charCodeAt(j - 1) ? 0 : 1),
      );
    }
    [prev, cur] = [cur, prev];
  }
  return 1 - prev[b.length] / Math.max(a.length, b.length);
}

function bigramJaccard(a: string, b: string, cache: Map<string, Set<string>>): number {
  const bigrams = (s: string): Set<string> => {
    let set = cache.get(s);
    if (!set) {
      set = new Set<string>();
      for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
      cache.set(s, set);
    }
    return set;
  };
  const A = bigrams(a);
  const B = bigrams(b);
  let inter = 0;
  for (const g of A) if (B.has(g)) inter++;
  return inter / (A.size + B.size - inter);
}

/**
 * Sørensen-Dice coefficient over stop-word-stripped token sets.
 * 2*|intersection|/(|A|+|B|). High when two observations share most
 * content-bearing vocabulary even with different word order.
 */
export function sorensenDiceTokenSimilarity(a: string, b: string): number {
  return sorensenDiceSets(new Set(tokenizeContent(a)), new Set(tokenizeContent(b)));
}

/** Set-based Sørensen-Dice (avoids re-tokenizing inside O(n²) loops). */
export function sorensenDiceSets(A: Set<string>, B: Set<string>): number {
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return (2 * inter) / (A.size + B.size);
}

const TIER_RANK: Record<Relevance, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

export interface MemoryCluster<T> {
  /** Best member: highest relevance tier, newest timestamp wins ties. */
  rep: T;
  /** Additional members worth rendering (fuzzy variants), capped. */
  extras: T[];
  /**
   * Every non-null member id in the cluster (uncapped). Coverage and topic
   * linkage must use this — extras is render-capped and omits exact dupes.
   */
  allIds?: string[];
  /**
   * Count of distinct-text members beyond the representative (uncapped).
   * Rendered as a "+N variants" count, never as sub-bullets.
   */
  hiddenVariants?: number;
  occurrences: number;
  distinctSessions: number;
  bestRelevance: Relevance;
  /**
   * Max Sørensen-Dice token-set similarity to any other cluster's rep.
   * Used as a consensus reranking signal (0–1 range, 0 when singleton).
   */
  maxRelatedSimilarity: number;
}

interface ClusterableItem {
  content: string;
  timestamp: string | null;
  sessionId: string;
}

function tsValue(ts: string | null): number {
  if (!ts) return 0;
  const t = Date.parse(ts);
  return Number.isNaN(t) ? 0 : t;
}

function pickRep<T extends ClusterableItem>(members: T[]): T {
  return members.reduce((best, m) => (tsValue(m.timestamp) > tsValue(best.timestamp) ? m : best));
}

class UnionFind {
  private parent: number[];
  constructor(n: number) {
    this.parent = Array.from({ length: n }, (_, i) => i);
  }
  find(x: number): number {
    while (this.parent[x] !== x) {
      this.parent[x] = this.parent[this.parent[x]];
      x = this.parent[x];
    }
    return x;
  }
  union(a: number, b: number): void {
    this.parent[this.find(a)] = this.find(b);
  }
}

/** Exact normalized-content group shared by observation and reflection clustering. */
interface ClusterGroup<T> {
  key: string;
  members: T[];
}

function groupByNormalizedContent<T extends ClusterableItem>(items: T[]): Array<ClusterGroup<T>> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = normalizeContent(item.content);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups.entries()].map(([key, members]) => ({ key, members }));
}

function collectMergedGroups<T>(
  groups: Array<ClusterGroup<T>>,
  uf: UnionFind,
): Array<ClusterGroup<T>> {
  const merged = new Map<number, ClusterGroup<T>>();
  groups.forEach((g, i) => {
    const root = uf.find(i);
    const acc = merged.get(root);
    if (acc) {
      acc.members.push(...g.members);
    } else {
      merged.set(root, { key: g.key, members: [...g.members] });
    }
  });
  return [...merged.values()];
}

/**
 * Fuzzy merge pass over exact groups (bigram-Jaccard prefilter →
 * Levenshtein@0.88 with drift guard).
 */
function fuzzyMergeGroups<T>(groups: Array<ClusterGroup<T>>): Array<ClusterGroup<T>> {
  const uf = new UnionFind(groups.length);
  const cache = new Map<string, Set<string>>();
  // Sort so most authoritative group representatives are candidate cluster heads
  for (let i = 0; i < groups.length; i++) {
    for (let j = i + 1; j < groups.length; j++) {
      const rootI = uf.find(i);
      const rootJ = uf.find(j);
      if (rootI === rootJ) continue;
      const a = groups[i].key;
      const b = groups[j].key;
      const la = a.length;
      const lb = b.length;
      if (Math.abs(la - lb) > (1 - FUZZY_THRESHOLD) * Math.max(la, lb, 1)) continue;
      if (bigramJaccard(a, b, cache) < FUZZY_THRESHOLD - 0.15) continue;
      if (levenshteinSimilarity(a, b) >= FUZZY_THRESHOLD) {
        // Drift guard: verify similarity with root representative
        const rootKey = groups[rootI].key;
        if (levenshteinSimilarity(rootKey, b) >= FUZZY_THRESHOLD - 0.08) {
          uf.union(i, j);
        }
      }
    }
  }
  return collectMergedGroups(groups, uf);
}

/**
 * Sørensen-Dice token-set merge pass over exact groups. Merges tightly related
 * clusters that the Levenshtein pass missed (paraphrases with word-order
 * changes). Uses SimHash64 for O(1) candidate pruning and a floor on
 * Levenshtein to prevent pure keyword overlap from merging distinct facts.
 */
function sorensenMergeGroups<T extends ClusterableItem>(
  groups: Array<ClusterGroup<T>>,
): Array<ClusterGroup<T>> {
  const uf = new UnionFind(groups.length);
  // Precompute reps, tokens, sets, and SimHash64 for O(n) precomputation
  const groupReps = groups.map((g) => normalizeContent(pickRep(g.members).content));
  const tokenLists = groupReps.map((s) => tokenizeContent(s));
  const repTokens = tokenLists.map((tokens) => new Set(tokens));
  const repHashes = tokenLists.map((tokens) => computeSimHash64(tokens));
  for (let i = 0; i < groups.length; i++) {
    for (let j = i + 1; j < groups.length; j++) {
      const rootI = uf.find(i);
      const rootJ = uf.find(j);
      if (rootI === rootJ) continue;
      const a = groupReps[i];
      const b = groupReps[j];
      const la = a.length;
      const lb = b.length;
      if (Math.abs(la - lb) > (1 - SORENSEN_FUZZY_THRESHOLD) * Math.max(la, lb, 1)) continue;
      // SimHash candidate filter: dissimilar token sets have Hamming distance > 26
      if (
        repTokens[i].size >= 4 &&
        repTokens[j].size >= 4 &&
        simHashHammingDistance(repHashes[i], repHashes[j]) > 26
      ) {
        continue;
      }
      if (levenshteinSimilarity(a, b) < SORENSEN_MIN_LEVENSHTEIN) continue;
      if (sorensenDiceSets(repTokens[i], repTokens[j]) >= SORENSEN_FUZZY_THRESHOLD) {
        // Drift guard: check against root token set
        const rootTokenSet = repTokens[rootI];
        if (sorensenDiceSets(rootTokenSet, repTokens[j]) >= SORENSEN_FUZZY_THRESHOLD - 0.1) {
          uf.union(i, j);
        }
      }
    }
  }
  return collectMergedGroups(groups, uf);
}

function finalizeClusters<T extends ClusterableItem>(
  groups: Array<ClusterGroup<T>>,
  opts: {
    maxVariants: number;
    bestRelevanceOf: (members: T[]) => Relevance;
    repOf: (members: T[], best: Relevance) => T;
    idOf: (member: T) => string | null;
    computeConsensus: boolean;
  },
): Array<MemoryCluster<T>> {
  const clusters: Array<MemoryCluster<T>> = [];
  for (const group of groups) {
    const { members } = group;
    const bestRelevance = opts.bestRelevanceOf(members);
    const rep = opts.repOf(members, bestRelevance);
    const repKey = normalizeContent(rep.content);
    const variants = members.filter((m) => m !== rep && normalizeContent(m.content) !== repKey);
    const allIds: string[] = [];
    for (const m of members) {
      const id = opts.idOf(m);
      if (id) allIds.push(id);
    }
    clusters.push({
      rep,
      extras: variants.slice(0, opts.maxVariants),
      occurrences: members.length,
      distinctSessions: new Set(members.map((m) => m.sessionId)).size,
      bestRelevance,
      maxRelatedSimilarity: 0,
      allIds,
      hiddenVariants: variants.length,
    });
  }

  // Consensus rerank signal: max Sørensen-Dice to any other cluster.
  if (opts.computeConsensus && clusters.length > 1) {
    const repTokenSets = clusters.map((c) => new Set(tokenizeContent(c.rep.content)));
    for (let i = 0; i < clusters.length; i++) {
      let maxSim = 0;
      for (let j = 0; j < clusters.length; j++) {
        if (i === j) continue;
        const sim = sorensenDiceSets(repTokenSets[i], repTokenSets[j]);
        if (sim > maxSim) maxSim = sim;
      }
      clusters[i].maxRelatedSimilarity = maxSim;
    }
  }
  return clusters;
}

/**
 * Cluster observations: exact normalized grouping, then optional fuzzy merge
 * of group representatives (bigram-Jaccard prefilter → Levenshtein@0.88 with drift guard),
 * then optional Sørensen-Dice token-set merge over remaining reps
 * (SimHash prefilter → Sørensen-Dice ≥ 0.70 + Levenshtein ≥ 0.45). `maxVariants` bounds
 * how many near-identical members are kept as hidden variants; rendered output
 * shows only the representative plus a "+N variants" count.
 */
export function clusterObservations(
  items: CorpusObservation[],
  opts?: { fuzzy?: boolean; sorensen?: boolean; maxVariants?: number },
): Array<MemoryCluster<CorpusObservation>> {
  const maxVariants = opts?.maxVariants ?? 2;
  let allGroups = groupByNormalizedContent(items);
  if (opts?.fuzzy && allGroups.length > 1) allGroups = fuzzyMergeGroups(allGroups);
  if (opts?.sorensen && allGroups.length > 1) allGroups = sorensenMergeGroups(allGroups);
  return finalizeClusters(allGroups, {
    maxVariants,
    bestRelevanceOf: (members) =>
      members.reduce<Relevance>(
        (best, m) => (TIER_RANK[m.relevance] > TIER_RANK[best] ? m.relevance : best),
        "low",
      ),
    repOf: (members, bestRelevance) => {
      const tiered = members.filter((m) => m.relevance === bestRelevance);
      return pickRep(tiered.length > 0 ? tiered : members);
    },
    idOf: (m) => m.id,
    computeConsensus: true,
  });
}

/**
 * Cluster reflections: exact normalized grouping by default (they are already
 * syntheses), with optional fuzzy + Sørensen passes mirroring observations.
 * Reflection variants are never rendered as sub-bullets — the surviving
 * representative carries a hiddenVariants count instead.
 */
export function clusterReflections(
  items: CorpusReflection[],
  opts?: { fuzzy?: boolean; sorensen?: boolean; maxVariants?: number },
): Array<MemoryCluster<CorpusReflection>> {
  const maxVariants = opts?.maxVariants ?? 0;
  let allGroups = groupByNormalizedContent(items);
  if (opts?.fuzzy && allGroups.length > 1) allGroups = fuzzyMergeGroups(allGroups);
  if (opts?.sorensen && allGroups.length > 1) allGroups = sorensenMergeGroups(allGroups);
  return finalizeClusters(allGroups, {
    maxVariants,
    bestRelevanceOf: (): Relevance => "medium",
    repOf: (members) => pickRep(members),
    idOf: () => null,
    computeConsensus: false,
  });
}
