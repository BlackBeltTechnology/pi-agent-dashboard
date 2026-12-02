// Fixture corpus for retrieval-quality tests (blocking + budget). See change: migrate-budget-assertions (B-kb-14).
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { indexSource } from "../../indexer.js";
import { SqliteFtsStore } from "../../sqlite-store.js";

export const RQ_QUERY = "collapsed messages chat view collapse expand";

/** Build the redundancy-shaped corpus and index it; caller closes `store` and removes `dir`. */
export async function makeRetrievalFixture(): Promise<{ dir: string; store: SqliteFtsStore }> {
  // Bodies must be DISTINCT: exact-content dedup collapses byte-identical bodies
  // first, which would hide the section-level redundancy under test.
  let uniq = 0;
  const long = (s: string) => `${s} ${`padding number ${uniq++} to clear the tiny-chunk merge threshold in the chunker. `.repeat(3)}`;

  const dir = mkdtempSync(join(tmpdir(), "kb-rq-"));
  // A spec-like file with many sections all matching one topic → the redundancy shape.
  const spec = ["# Chat View Spec", long("The chat view collapses and expands messages.")]
    .concat(Array.from({ length: 8 }, (_, i) => `## Scenario ${i}\n${long("collapsed messages chat view collapse expand behaviour")}`))
    .join("\n");
  writeFileSync(join(dir, "spec.md"), spec);
  const other = `# Other\n${long("collapsed messages chat view collapse expand in another document")}`;
  writeFileSync(join(dir, "other.md"), other);
  // Enough competing `doc` sources that the rare+long `agents` chunk is buried
  // past rank 10 by BM25 alone — the ~30:1 burial the lane quota exists to fix.
  for (let i = 0; i < 30; i++) {
    writeFileSync(join(dir, `filler-${i}.md`), `# Filler ${i}\n${long("collapsed messages chat view collapse expand filler prose")}`);
  }
  // An AGENTS.md record — the rare `agents` doc-type lane. Deliberately dilute:
  // long, and only partly on-topic, exactly like a real per-file record table.
  mkdirSync(join(dir, "src"), { recursive: true });
  const rows = Array.from(
    { length: 40 },
    (_, i) => `| \`module-${i}.ts\` | unrelated per-file record ${i} covering indexing, persistence, transport, configuration and telemetry concerns |`,
  ).join("\n");
  writeFileSync(
    join(dir, "src/AGENTS.md"),
    `# DOX\n| FILE | PURPOSE |\n|---|---|\n| \`chat-view.ts\` | collapsed messages chat view collapse expand per-file record |\n${rows}\n`,
  );
  // A vendored BYTE-IDENTICAL copy → exact-content dedup must still fire first.
  mkdirSync(join(dir, "vendor"), { recursive: true });
  writeFileSync(join(dir, "vendor/other.md"), other);

  const store = new SqliteFtsStore(join(dir, ".kb.db"));
  store.init();
  await indexSource(store, { root: "t", dir });
  return { dir, store };
}
