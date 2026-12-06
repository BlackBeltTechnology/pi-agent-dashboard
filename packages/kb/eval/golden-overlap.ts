// Corpus-aware overlap check for the non-click-mined paraphrase golden set
// (change add-omni-embedding-retrieval, spec kb-retrieval-eval "Non-click-mined golden sets").
// A paraphrase item is only a test of semantic retrieval if its query shares no content token with
// its target: the heading path(s) and the first 200 characters of the target file. BM25 would
// otherwise answer it lexically and the set would not discriminate dense from lexical.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chunkMarkdown } from "../src/chunker.js";
import type { GoldenItem } from "../src/eval.js";
import type { Chunk } from "../src/types.js";

const STOP = new Set(
  ("the and for are but not you all any can had her was one our out has have been from that this with they will would there their what about which when your how why who whom into than then them these those " +
    "its also may might must shall should could does did doing done being were where while over under between each other some such only own same too very just per via off onto upon within without across after before again further once here more most both few").split(" "),
);

/** Light, symmetric normalisation: lowercase alphanumerics, ≥3 chars, no stopwords, plural/-ing/-ed folded. */
function stem(t: string): string {
  for (const suf of ["ies", "ing", "ed", "es", "s"]) {
    if (t.length - suf.length >= 3 && t.endsWith(suf)) return suf === "ies" ? `${t.slice(0, -3)}y` : t.slice(0, -suf.length);
  }
  return t;
}

export function contentTokens(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    if (raw.length < 3 || STOP.has(raw)) continue;
    out.add(stem(raw));
  }
  return out;
}

/** What the rule looks at for one target file. */
export interface CorpusFile {
  path: string;
  headingPaths: string[];
  /** First 200 characters of the file's opening section. */
  head: string;
}
/** Resolves a golden `expect` to the target file(s). */
export type Corpus = (expect: string) => CorpusFile[];

function toFile(path: string, chunks: Chunk[]): CorpusFile {
  return { path, headingPaths: [...new Set(chunks.map((c) => c.headingPath))], head: (chunks[0]?.body ?? "").slice(0, 200) };
}

/** Targets resolved from an indexed store: every file whose path contains `expect` (the harness's own matching rule). */
export function corpusFromStore(store: { listRoots(): string[]; listChunks(root: string): Chunk[] }): Corpus {
  return (expect) => {
    const byPath = new Map<string, Chunk[]>();
    for (const root of store.listRoots()) {
      for (const c of store.listChunks(root)) {
        if (!c.path.includes(expect)) continue;
        const k = `${root}\u001f${c.path}`;
        (byPath.get(k) ?? byPath.set(k, []).get(k)!).push(c);
      }
    }
    return [...byPath.values()].map((cs) => toFile(cs[0].path, cs));
  };
}

/** Targets read from the repository checkout: `expect` is a repo-relative markdown path, chunked
 *  exactly as the indexer would. Avoids a multi-minute full-repo index in a unit test. */
export function corpusFromFs(repoRoot: string): Corpus {
  return (expect) => {
    const abs = join(repoRoot, expect);
    if (!existsSync(abs)) return [];
    const { chunks } = chunkMarkdown({ root: "repo", path: expect, text: readFileSync(abs, "utf8") });
    return [toFile(expect, chunks)];
  };
}

export interface OverlapViolation {
  index: number;
  q: string;
  expect: string;
  /** The shared content tokens (empty when `reason` is set). */
  shared: string[];
  reason?: string;
}

/** Items whose query shares a content token with its target, or whose target does not resolve. */
export function checkParaphraseOverlap(items: GoldenItem[], corpus: Corpus): OverlapViolation[] {
  const out: OverlapViolation[] = [];
  items.forEach((it, index) => {
    const targets = corpus(it.expect);
    if (!targets.length) {
      out.push({ index, q: it.q, expect: it.expect, shared: [], reason: `no target file resolves for "${it.expect}"` });
      return;
    }
    const q = contentTokens(it.q);
    const shared = new Set<string>();
    for (const t of targets) {
      for (const tok of contentTokens(`${t.headingPaths.join(" ")} ${t.head}`)) if (q.has(tok)) shared.add(tok);
    }
    if (shared.size) out.push({ index, q: it.q, expect: it.expect, shared: [...shared].sort() });
  });
  return out;
}
