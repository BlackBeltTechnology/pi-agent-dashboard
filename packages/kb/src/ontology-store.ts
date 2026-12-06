// Project-side persistence of the ontology: `ontology.json` (compare-and-swap, temp + rename) and the
// open-world review queue `review-queue.jsonl` (append-dedup by CURIE). Pure file I/O, no store.
// See change: add-kb-semantic-annotation-plane (design §5, §10 D2).
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { CURIE_RE, defaultOntologyFile, type OntologyFile } from "./ontology.js";

export const QUEUE_FILE = "review-queue.jsonl";
export const queuePathOf = (ontologyPathAbs: string): string => join(dirname(ontologyPathAbs), QUEUE_FILE);

/** Vocabulary curation writes only under `.pi/dashboard/kb-ontology/` (design §10 D7): a config-supplied
 *  `ontology.path` must not turn `promote`/`reject`/the review queue into an arbitrary-file writer. */
export function assertOntologyPathWritable(ontologyPathAbs: string): void {
  const norm = resolve(ontologyPathAbs).split(sep).join("/");
  if (!/\/\.pi\/dashboard\/kb-ontology\/[^/]+\.json$/.test(norm)) throw new Error(`kb ontology: ontology.path must be a .json file under .pi/dashboard/kb-ontology/ (got ${ontologyPathAbs})`);
}

export type VocabKind = "type" | "predicate";
export interface QueueEntry {
  curie: string;
  kind: VocabKind;
  /** Project-relative files that cite the term (annotator-recorded). */
  files: string[];
}

/** Type vs predicate by CURIE convention (`kb:Widget` type, `schema:isPartOf` predicate). */
export function guessKind(curie: string): VocabKind {
  const local = curie.slice(curie.indexOf(":") + 1);
  return /^[A-Z]/.test(local) ? "type" : "predicate";
}

export function readRaw(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

/** The editable ontology file: the project file when present, else a copy of the shipped default. */
export function readOntologyForEdit(path: string): { file: OntologyFile; raw: string | null } {
  const raw = readRaw(path);
  if (raw === null) return { file: structuredClone(defaultOntologyFile()), raw: null };
  return { file: JSON.parse(raw) as OntologyFile, raw };
}

/** Atomic write guarded by compare-and-swap on the raw content read at the start (`null` = absent). */
export function writeOntologyCas(path: string, file: OntologyFile, expectedRaw: string | null): void {
  const now = readRaw(path);
  if (now !== expectedRaw) throw new Error(`kb ontology: ${path} changed concurrently; retry`);
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(file, null, 2)}\n`);
  renameSync(tmp, path);
}

function readLines(qpath: string): QueueEntry[] {
  const raw = readRaw(qpath);
  if (raw === null) return [];
  const out: QueueEntry[] = [];
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line) as QueueEntry;
      if (typeof e.curie === "string" && CURIE_RE.test(e.curie)) out.push({ curie: e.curie, kind: e.kind === "type" ? "type" : "predicate", files: Array.isArray(e.files) ? e.files.filter((f) => typeof f === "string") : [] });
    } catch {
      /* a torn line never blocks the queue */
    }
  }
  return out;
}
function writeLines(qpath: string, entries: QueueEntry[]): void {
  mkdirSync(dirname(qpath), { recursive: true });
  const tmp = `${qpath}.tmp-${process.pid}`;
  writeFileSync(tmp, entries.map((e) => JSON.stringify(e)).join("\n") + (entries.length ? "\n" : ""));
  renameSync(tmp, qpath);
}

export const readQueue = readLines;

/** Record that `file` cites the unknown `curie`: one line per CURIE, files accumulated. Returns whether anything changed. */
export function enqueueUnknown(qpath: string, curie: string, kind: VocabKind, file: string): boolean {
  const q = readLines(qpath);
  const hit = q.find((e) => e.curie === curie);
  if (hit) {
    if (hit.files.includes(file)) return false;
    hit.files.push(file);
    hit.files.sort();
  } else q.push({ curie, kind, files: [file] });
  writeLines(qpath, q);
  return true;
}

/** Remove a CURIE's line (promote / reject). Only the queue file itself is ever rewritten (the path may come
 *  from a durable checkpoint, so its name is verified). */
export function dequeue(qpath: string, curie: string): void {
  if (!existsSync(qpath) || !qpath.endsWith(`${sep}${QUEUE_FILE}`)) return;
  const q = readLines(qpath);
  const next = q.filter((e) => e.curie !== curie);
  if (next.length !== q.length) writeLines(qpath, next);
}
