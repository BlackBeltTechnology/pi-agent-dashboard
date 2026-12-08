// Project-side persistence of the ontology: `ontology.json` (compare-and-swap, temp + rename) and the
// open-world review queue `review-queue.jsonl` (append-dedup by CURIE). Pure file I/O, no store.
// See change: add-kb-semantic-annotation-plane (design §5, §10 D2).
import { randomBytes } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { CURIE_RE, defaultOntologyFile, type OntologyFile } from "./ontology.js";

const QUEUE_FILE = "review-queue.jsonl";

/** Canonical form of `p`: the realpath of its nearest existing ancestor plus the not-yet-existing segments, so a
 *  symlinked parent is resolved even before the leaf exists. */
function canonical(p: string): string {
  let cur = resolve(p);
  const rest: string[] = [];
  for (;;) {
    try {
      return join(realpathSync(cur), ...rest);
    } catch {
      const parent = dirname(cur);
      if (parent === cur) return resolve(p);
      rest.unshift(basename(cur));
      cur = parent;
    }
  }
}

/** The ONE directory vocabulary curation may write: `<realpath(cwd)>/.pi/dashboard/kb-ontology`. */
const projectOntologyDir = (cwd: string): string => join(canonical(cwd), ".pi", "dashboard", "kb-ontology");
/** The project's review queue — always derived from the project, never from a config value or a checkpoint. */
export const projectQueuePath = (cwd: string): string => join(projectOntologyDir(cwd), QUEUE_FILE);

const isSymlink = (p: string): boolean => {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
};

/** Vocabulary curation writes only directly under THIS project's `.pi/dashboard/kb-ontology/` (design §10 D7),
 *  judged on canonical paths: a config-supplied `ontology.path` (absolute, `..`, another checkout, a symlinked
 *  parent or a symlinked file) must not turn `promote`/`reject`/the review queue into an arbitrary-file writer. */
export function assertOntologyPathWritable(ontologyPathAbs: string, cwd: string): void {
  const c = canonical(ontologyPathAbs);
  if (!c.endsWith(".json") || dirname(c) !== projectOntologyDir(cwd) || isSymlink(ontologyPathAbs)) {
    throw new Error(`kb ontology: ontology.path must be a .json file under .pi/dashboard/kb-ontology/ of this project (got ${ontologyPathAbs})`);
  }
}

/** temp + rename with a unique temp name; the temp file never outlives a failed write or rename. */
function atomicWrite(path: string, body: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`;
  try {
    writeFileSync(tmp, body);
    renameSync(tmp, path);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

export type VocabKind = "type" | "predicate";
interface QueueEntry {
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

function readRaw(path: string): string | null {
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
  atomicWrite(path, `${JSON.stringify(file, null, 2)}\n`);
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
  atomicWrite(qpath, entries.map((e) => JSON.stringify(e)).join("\n") + (entries.length ? "\n" : ""));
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

/** Remove a CURIE's line (promote / reject). Callers pass a project-derived queue path (`projectQueuePath`);
 *  the name check is a second fence. */
export function dequeue(qpath: string, curie: string): void {
  if (!existsSync(qpath) || !qpath.endsWith(`${sep}${QUEUE_FILE}`)) return;
  const q = readLines(qpath);
  const next = q.filter((e) => e.curie !== curie);
  if (next.length !== q.length) writeLines(qpath, next);
}
