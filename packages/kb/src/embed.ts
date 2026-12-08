// `kb embed` for markdown units (change: add-omni-embedding-retrieval, design D4/D6).
// The ONLY writer of kb-unit vectors: enumerates units from the lexical index
// (never the reverse — `kb index` stays embedding-free), diffs them against the
// vector plane on (model, unit, content_hash), embeds only what changed in
// committed batches, and removes orphans. Media ingestion (`--media`) is a
// separate writer (section 7) that shares the same `VectorStore`.
import { createHash } from "node:crypto";
import type { EmbedUnit } from "./config.js";
import { scanDoxRows } from "./dox.js";
import type { Embedder } from "./embedder.js";
import type { SqliteFtsStore } from "./sqlite-store.js";
import type { Chunk } from "./types.js";
import type { VectorKey, VectorMeta, VectorStore } from "./vector-store.js";

/** Text cap for a `file` unit (a whole file is truncated to model context). */
const FILE_UNIT_MAX_CHARS = 32_000;
const DEFAULT_BATCH = 16;

export interface EmbedReport {
  model: string;
  unit: EmbedUnit;
  added: number;
  updated: number;
  removed: number;
  unchanged: number;
  batches: number;
}

/** A run that stopped part-way. `report` counts what was committed before the failure. */
export class EmbedRunError extends Error {
  readonly report: EmbedReport;
  constructor(message: string, report: EmbedReport, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "EmbedRunError";
    this.report = report;
  }
}

export interface EmbedUnitsOpts {
  unit: EmbedUnit;
  batchSize?: number;
}

/** One embeddable markdown unit, resolved to the chunk it stands for in fusion. */
export interface UnitRec {
  root: string;
  path: string;
  unitId: string;
  chunkId: string;
  docType: string;
  text: string;
  hash: string;
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const sha8 = (s: string) => sha(s).slice(0, 8);
const chunkText = (c: Chunk) => `${c.headingPath}\n\n${c.body}`;
const isAgentsDir = (path: string) => path === "AGENTS.md" || path.endsWith("/AGENTS.md");
const dirOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");

function byPath(chunks: Chunk[]): Map<string, Chunk[]> {
  const m = new Map<string, Chunk[]>();
  for (const c of chunks) (m.get(c.path) ?? m.set(c.path, []).get(c.path)!).push(c);
  return m;
}

/** DOX rows of every directory `AGENTS.md` of a root: dir → (row path → raw row line). */
function agentsRows(files: Map<string, Chunk[]>): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  for (const [path, cs] of files) {
    if (!isAgentsDir(path)) continue;
    const rows = new Map<string, string>();
    for (const r of scanDoxRows(cs.map((c) => c.body).join("\n")).rows) if (!rows.has(r.path)) rows.set(r.path, r.line.trim());
    out.set(dirOf(path), rows);
  }
  return out;
}

/** Nearest ancestor `AGENTS.md` row naming `path` — the index-side equivalent of the agents-chain lookup. */
function nearestRow(rows: Map<string, Map<string, string>>, path: string): string | null {
  for (let d = dirOf(path); ; d = dirOf(d)) {
    const rel = d ? path.slice(d.length + 1) : path;
    const hit = rows.get(d)?.get(rel);
    if (hit) return hit;
    if (!d) return null;
  }
}

/** Enumerate the units of kind `unit` over every indexed root. */
export function enumerateUnits(store: SqliteFtsStore, unit: EmbedUnit): UnitRec[] {
  const out: UnitRec[] = [];
  const push = (c: Chunk, unitId: string, text: string, chunkId = c.chunkId) =>
    out.push({ root: c.root, path: c.path, unitId, chunkId, docType: c.docType, text, hash: sha(text) });
  for (const root of store.listRoots()) {
    const files = byPath(store.listChunks(root));
    if (unit === "chunk") {
      for (const cs of files.values()) for (const c of cs) push(c, c.chunkId, chunkText(c));
    } else if (unit === "file") {
      for (const cs of files.values()) push(cs[0], "file", cs.map(chunkText).join("\n\n").slice(0, FILE_UNIT_MAX_CHARS));
    } else if (unit === "fused") {
      const rows = agentsRows(files);
      for (const [path, cs] of files) {
        const row = nearestRow(rows, path);
        for (const c of cs) push(c, c.chunkId, row ? `${row}\n\n${chunkText(c)}` : chunkText(c));
      }
    } else {
      for (const [path, cs] of files) {
        if (!isAgentsDir(path)) continue;
        const seen = new Map<string, number>();
        for (const r of scanDoxRows(cs.map((c) => c.body).join("\n")).rows) {
          const n = seen.get(r.path) ?? 0;
          seen.set(r.path, n + 1);
          const owner = cs.find((c) => c.body.includes(r.line)) ?? cs[0];
          push(owner, `row:${sha8(n ? `${r.path}#${n}` : r.path)}`, r.line.trim());
        }
      }
    }
  }
  return out;
}

const keyOf = (k: Pick<VectorKey, "root" | "path" | "unitId">) => `${k.root}\u001f${k.path}\u001f${k.unitId}`;
const unchanged = (m: VectorMeta, r: UnitRec) => m.contentHash === r.hash && m.chunkId === r.chunkId && m.docType === r.docType;

/** Build/refresh the vectors of one (model, unit kind). Re-embeds only units whose
 *  content hash changed, removes vectors whose unit is gone, commits per batch so an
 *  aborted run keeps its finished batches and a rerun embeds only the rest. */
export async function embedUnits(store: SqliteFtsStore, vec: VectorStore, embedder: Embedder, opts: EmbedUnitsOpts): Promise<EmbedReport> {
  const model = embedder.model;
  const report: EmbedReport = { model, unit: opts.unit, added: 0, updated: 0, removed: 0, unchanged: 0, batches: 0 };
  const wanted = enumerateUnits(store, opts.unit);
  const existing = new Map(vec.list(model, opts.unit).map((m) => [keyOf(m), m]));
  const live = new Set(wanted.map(keyOf));

  const orphans = [...existing.values()].filter((m) => !live.has(keyOf(m)));
  vec.remove(orphans);
  report.removed = orphans.length;

  const todo: UnitRec[] = [];
  for (const r of wanted) {
    const prev = existing.get(keyOf(r));
    if (prev && unchanged(prev, r)) report.unchanged++;
    else todo.push(r);
  }
  if (!todo.length) return report;

  const health = await embedder.health().catch((e) => { throw new EmbedRunError(`embedding service unavailable: ${(e as Error).message}`, report, { cause: e }); });
  if (health.validated.text !== true) throw new EmbedRunError(`model ${model} is not validated for text — run \`pi-omni-embed validate\``, report);

  const size = Math.max(1, Math.trunc(opts.batchSize ?? DEFAULT_BATCH));
  for (let i = 0; i < todo.length; i += size) {
    const batch = todo.slice(i, i + size);
    try {
      const res = await embedder.embed({ kind: "document", items: batch.map((b) => ({ text: b.text })) });
      if (res.model !== model) throw new Error(`embedder answered with model ${res.model}, expected ${model}`);
      if (res.vectors.length !== batch.length) throw new Error(`embedder returned ${res.vectors.length} vectors for ${batch.length} items`);
      vec.upsert(batch.map((b, j) => ({
        model, unit: opts.unit, root: b.root, path: b.path, unitId: b.unitId, docType: b.docType, modality: "text",
        chunkId: b.chunkId, contentHash: b.hash, vec: res.vectors[j],
      })));
    } catch (e) {
      throw new EmbedRunError(`embedding stopped at batch ${report.batches + 1}: ${(e as Error).message}`, report, { cause: e });
    }
    for (const b of batch) existing.has(keyOf(b)) ? report.updated++ : report.added++;
    report.batches++;
  }
  return report;
}
