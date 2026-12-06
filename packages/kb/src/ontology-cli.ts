// `kb ontology review|show` read-side commands (promote/reject live in ontology-promote.ts).
// See change: add-kb-semantic-annotation-plane (design §5).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ResolvedConfig } from "./config.js";
import { parseFrontmatter } from "./frontmatter.js";
import { parseEntityId } from "./kb-emit.js";
import { queuePathOf, readQueue } from "./ontology-store.js";

export interface ReviewRow {
  curie: string;
  kind: string;
  files: number;
  /** Approved items blocked only by this unknown term. */
  blocked: number;
  /** Proposed items awaiting human review that use the term. */
  staged: number;
  examples: string[];
}

/** Queue entries with live blocked/staged counts read from the files that cite each term. */
export function reviewRows(cfg: ResolvedConfig): ReviewRow[] {
  return readQueue(queuePathOf(cfg.ontologyPathAbs)).map((e) => {
    let blocked = 0;
    let staged = 0;
    for (const f of e.files) {
      let raw: string;
      try {
        raw = readFileSync(resolve(cfg.cwd, f), "utf8");
      } catch {
        continue;
      }
      const b = parseFrontmatter(raw).kbBlock;
      if (!b?.ok) continue;
      const tally = (status: string, cites: string[]) => {
        if (!cites.includes(e.curie)) return;
        if (status === "approved") blocked++;
        else if (status === "proposed") staged++;
      };
      for (const x of b.block.entities) {
        const ep = parseEntityId(x.id, "<self>");
        tally(x.status, [x.type, ...(ep && ep.kind === "entity" ? [ep.type] : [])]);
      }
      for (const r of b.block.relations) {
        const cites = [r.predicate];
        for (const id of [r.subject ?? "<self>", r.object]) {
          const ep = parseEntityId(id, "<self>");
          if (ep && ep.kind === "entity") cites.push(ep.type);
        }
        tally(r.status, cites);
      }
    }
    return { curie: e.curie, kind: e.kind, files: e.files.length, blocked, staged, examples: e.files.slice(0, 3) };
  });
}

export function renderReview(rows: ReviewRow[]): string[] {
  if (!rows.length) return ["review queue is empty"];
  return rows.map((r) => `${r.curie}\t${r.kind}\tcount=${r.files}\tblocked=${r.blocked}\tstaged=${r.staged}\te.g. ${r.examples.join(", ")}`);
}

export function renderShow(cfg: ResolvedConfig): string[] {
  const t = cfg.ontologySnapshot.terms;
  return [
    `ontology version ${t.version} (hash ${cfg.ontologySnapshot.hash.slice(0, 12)})`,
    `file: ${cfg.ontologyPathAbs}`,
    `types: ${t.types.length}  predicates: ${Object.keys(t.predicates).length}  aliases: ${Object.keys(t.aliases).length}  stop-listed: ${t.stopList.length}`,
    ...(t.stopList.length ? [`stop-list: ${t.stopList.join(", ")}`] : []),
  ];
}
