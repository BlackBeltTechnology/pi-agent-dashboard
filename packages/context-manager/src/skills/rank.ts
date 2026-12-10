// Pure in-process BM25 ranker over a skill catalogue (design D4).
// Ported from spike/skill-search-retrieval/extension-snapshot/rank.ts; the tokenizer is Unicode
// (`\p{L}\p{N}`, >= 2 chars) instead of the prototype's Latin-only class.
// See change: add-context-manager-skill-search (task 2.1).
import { readFileSync } from "node:fs";

export interface Skill {
  name: string;
  description: string;
  filePath: string;
  /** Leading body text; callers fill it from `bodySnippet` (cached per session). */
  body?: string;
}

export interface Hit {
  skill: Skill;
  score: number;
}

/** Leading body characters that take part in ranking. */
const BODY_CHARS = 700;
/** Weight of a body token relative to a name/description token. */
const BODY_WEIGHT = 0.3;
const NAME_BONUS = 1.5;
const K1 = 1.2;
const B = 0.75;

const STOP = new Set(["the", "and", "for", "with", "this", "that", "use", "when", "から", "you", "are", "not", "can", "from", "into", "how", "what", "will", "have", "all", "any", "its", "your"]);

/** Lower-cased letter/digit runs of 2+ characters in any script, stop words removed. */
export const tokenize = (s: string): string[] => (s.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []).filter((t) => !STOP.has(t));

/** First {@link BODY_CHARS} of a skill file without its front matter; "" when unreadable. Each path is read once per `cache`. */
export function bodySnippet(filePath: string, cache: Map<string, string>): string {
  const cached = cache.get(filePath);
  if (cached !== undefined) return cached;
  try {
    const snippet = readFileSync(filePath, "utf8").replace(/^---[\s\S]*?\n---\s*/, "").slice(0, BODY_CHARS);
    cache.set(filePath, snippet);
    return snippet;
  } catch {
    return ""; // unreadable (maybe transient): rank on name and description only; not cached, so a later call can retry
  }
}

const countOf = (tokens: string[]): Map<string, number> => {
  const m = new Map<string, number>();
  for (const t of tokens) m.set(t, (m.get(t) ?? 0) + 1);
  return m;
};

/** Top `limit` skills for `query` by BM25 over name+description (weight 1) and body (weight 0.3), +1.5 per name-token hit. Never throws; an empty query yields no hits. */
export function rank(query: string, skills: Skill[], limit: number): Hit[] {
  const uq = [...new Set(tokenize(query))];
  if (uq.length === 0 || skills.length === 0) return [];
  const docs = skills.map((s) => {
    const tf = tokenize(`${s.name} ${s.description}`);
    return { s, name: new Set(tokenize(s.name)), len: tf.length, tf: countOf(tf), bf: countOf(tokenize(s.body ?? "")) };
  });
  const N = docs.length;
  const avg = docs.reduce((a, d) => a + d.len, 0) / Math.max(N, 1);
  const df = new Map<string, number>();
  for (const t of uq) df.set(t, docs.filter((d) => d.tf.has(t) || d.bf.has(t)).length);
  return docs
    .map((d) => {
      let score = 0;
      for (const t of uq) {
        const f = (d.tf.get(t) ?? 0) + BODY_WEIGHT * (d.bf.get(t) ?? 0);
        if (!f) continue;
        const n = df.get(t) ?? 0;
        const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
        const norm = avg > 0 ? d.len / avg : 1;
        score += idf * ((f * (K1 + 1)) / (f + K1 * (1 - B + B * norm)));
        if (d.name.has(t)) score += NAME_BONUS;
      }
      return { skill: d.s, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
