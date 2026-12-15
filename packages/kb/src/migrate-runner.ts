// Pure helpers left from the one-off file-index → AGENTS.md tree migration:
// grounding gate, Tier-1 batching, batch-reply parsing. The runner half (plan,
// per-dir write, checkpoint state) read docs/file-index-*.md splits that no
// longer exist and had no callers; removed by burn-down-knip-dead-code-debt.
import { matchRowLoose } from "./dox-row.js";
import type { DirPlan } from "./migrate-file-index.js";

// --- grounding gate (deterministic semantic check) ---
// Every backticked identifier in an authored purpose must appear in the source
// file. Catches hallucinated exports/symbols — the dominant Tier-1 failure mode.
const STOP = new Set(["React", "DOM", "JSON", "HTML", "URL", "API", "HTTP", "CSS", "UI", "TODO"]);
function significantIds(span: string): string[] {
  const ids = span.match(/[A-Za-z_$][A-Za-z0-9_$]*/g) ?? [];
  // only mixed-case (camel/Pascal) or underscore identifiers — the export-name shapes
  return ids.filter((id) => id.length >= 3 && !STOP.has(id) && (/[a-z]/.test(id) && /[A-Z]/.test(id) || id.includes("_")));
}
export function groundingCheck(purpose: string, sourceText: string, known?: Set<string>): { ok: boolean; ungrounded: string[] } {
  const spans = [...purpose.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  const ungrounded: string[] = [];
  for (const span of spans) {
    for (const id of significantIds(span)) {
      // grounded if the identifier appears in this file OR is another source
      // file's stem (a legitimate cross-reference to a consumer/related module).
      if (known?.has(id)) continue;
      // `$` is an identifier char, so `\b` mis-grounds `$Foo` / `Foo$x`; use ASCII identifier-alphabet lookarounds.
      const esc = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (!new RegExp(`(?<![A-Za-z0-9_$])${esc}(?![A-Za-z0-9_$])`).test(sourceText)) ungrounded.push(id);
    }
  }
  return { ok: ungrounded.length === 0, ungrounded: [...new Set(ungrounded)] };
}

// --- batching (design §4b) ---
interface MissRef {
  dir: string;
  base: string;
  rel: string;
}
export interface Batch {
  dirs: string[];
  miss: MissRef[];
}
/** Group tier-1 miss files into batches: ≤maxMiss files and ≤maxDirs dirs per
 *  batch; a dir with >maxMiss misses splits into sequential same-dir batches. */
export function makeBatches(plans: DirPlan[], opts: { maxMiss?: number; maxDirs?: number } = {}): Batch[] {
  const maxMiss = opts.maxMiss ?? 20;
  const maxDirs = opts.maxDirs ?? 8;
  const batches: Batch[] = [];
  let cur: Batch = { dirs: [], miss: [] };
  const flush = () => {
    if (cur.miss.length) batches.push(cur);
    cur = { dirs: [], miss: [] };
  };
  for (const plan of plans.filter((p) => p.tier === 1)) {
    const misses = plan.files.filter((f) => f.status === "miss").map((f) => ({ dir: plan.dir, base: f.base, rel: f.rel }));
    if (misses.length > maxMiss) {
      flush();
      for (let i = 0; i < misses.length; i += maxMiss) batches.push({ dirs: [plan.dir], miss: misses.slice(i, i + maxMiss) });
      continue;
    }
    if (cur.miss.length + misses.length > maxMiss || cur.dirs.length + 1 > maxDirs) flush();
    cur.dirs.push(plan.dir);
    cur.miss.push(...misses);
  }
  flush();
  return batches;
}

/** Parse a subagent batch reply into rel-path → purpose. */
export function parseAuthoredBatch(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split("\n")) {
    // tolerate LLM output that drops the trailing pipe: `| path | purpose` or `| path | purpose |`
    const m = matchRowLoose(line);
    if (!m) continue;
    if (m.purpose) out.set(m.path.trim(), m.purpose);
  }
  return out;
}
