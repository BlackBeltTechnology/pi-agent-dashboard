// Corpus + store fixtures shared by index-integrity-graph tests (blocking + budget).
// See change: migrate-budget-assertions (B-kb-11).
import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { indexSource } from "../../indexer.js";
import { SqliteFtsStore } from "../../sqlite-store.js";

export const PAD = "Body text comfortably longer than the hundred character minimum so the chunk stays its own chunk in the index. ";

/** Write `rel` under `dir`; `bump` ms pushes the mtime into the future. */
export function putFile(dir: string, rel: string, text: string, bump = 0): void {
  const abs = join(dir, rel);
  mkdirSync(join(abs, ".."), { recursive: true });
  writeFileSync(abs, text);
  if (bump) {
    const t = new Date(Date.now() + bump);
    utimesSync(abs, t, t);
  }
}

export function newStore(path = ":memory:"): SqliteFtsStore {
  const s = new SqliteFtsStore(path);
  s.init();
  return s;
}

/** 600 files x 8 headings across 20 subdirectories (the K1 performance corpus). */
export function bigCorpus(dir: string): void {
  for (let i = 0; i < 600; i++) {
    const heads = Array.from({ length: 8 }, (_, h) => `## Section ${h}\n\n${PAD} file ${i} section ${h}\n`).join("\n");
    putFile(dir, `g${i % 20}/f${i}.md`, `# Doc ${i}\n\n${PAD}\n\n${heads}`);
  }
}

export const runIndex = (s: SqliteFtsStore, dir: string, force = false) => indexSource(s, { root: "docs", dir }, { force });
