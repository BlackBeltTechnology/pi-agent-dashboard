// Ontology binding: vendored minimal vocab subsets + the project `ontology.json`, merged into one frozen
// snapshot `{ terms, hash }` that every indexing pass uses. Pure lookups, no LLM.
// See change: add-kb-semantic-annotation-plane (design §5, §8, §10 D2/D4/D5).
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";

/** A predicate declaration. `source` is the extraction tier(s): `llm`, `deterministic:lesson`, `regex:*`, `structure:*`. */
export interface PredicateDecl {
  source: string[];
  domain: string[] | "*";
  range: string[] | "*";
  inverseOf?: string;
}
/** Plain, cloneable, canonical vocabulary — the thing the gate hashes. */
export interface OntologyTerms {
  version: string;
  types: string[]; // sorted
  predicates: Record<string, PredicateDecl>;
  aliases: Record<string, string>;
  stopList: string[]; // sorted
}
export interface OntologySnapshot {
  terms: OntologyTerms;
  hash: string;
}
/** The on-disk shape of a project `ontology.json` / a vendored import. */
export interface OntologyFile {
  version?: string;
  name?: string;
  imports?: string[];
  types?: string[];
  predicates?: Record<string, { source?: string | string[]; domain?: string[] | "*"; range?: string[] | "*"; inverseOf?: string }>;
  aliases?: Record<string, string>;
  stopList?: string[];
}

/** Indexer-generated predicates: invalid in any `kb:` item (design §8.3). */
const RESERVED_PREDICATES: readonly string[] = ["kb:cites", "kb:mentions", "kb:type", "kb:identifiedAs"];
export const CURIE_RE = /^[a-z][a-z0-9]*:[A-Za-z][A-Za-z0-9_-]*$/;
export const DEFAULT_ONTOLOGY_REL = ".pi/dashboard/kb-ontology/ontology.json";
const VENDORED = new Set(["skos", "schema-core"]);

const ontologyDir = (): URL => new URL("../ontology/", import.meta.url);

function readJsonFile<T>(path: string | URL): T | null {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return null;
  }
}

/** The shipped default ontology (design §8.3). */
export function defaultOntologyFile(): OntologyFile {
  return readJsonFile<OntologyFile>(new URL("ontology.default.json", ontologyDir())) ?? { version: "0", imports: [], types: [], predicates: {} };
}
function vendoredFile(name: string): OntologyFile | null {
  return VENDORED.has(name) ? readJsonFile<OntologyFile>(new URL(`${name}.json`, ontologyDir())) : null;
}

const asList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

function normDecl(d: NonNullable<OntologyFile["predicates"]>[string]): PredicateDecl {
  const src = d.source === undefined ? [] : Array.isArray(d.source) ? d.source : [d.source];
  return {
    source: [...src].sort(),
    domain: d.domain === "*" || d.domain === undefined ? "*" : [...asList(d.domain)].sort(),
    range: d.range === "*" || d.range === undefined ? "*" : [...asList(d.range)].sort(),
    ...(d.inverseOf ? { inverseOf: d.inverseOf } : {}),
  };
}

/** Merge vendored imports + a project file into canonical terms. The file wins over its imports. */
export function mergeOntology(file: OntologyFile | null, importsOverride?: string[]): OntologyTerms {
  const f = file ?? defaultOntologyFile();
  const imports = f.imports ?? importsOverride ?? [];
  const types = new Set<string>();
  const predicates: Record<string, PredicateDecl> = {};
  const aliases: Record<string, string> = {};
  const layers: OntologyFile[] = [];
  for (const name of imports) {
    const v = vendoredFile(name);
    if (v) layers.push(v);
  }
  layers.push(f);
  for (const l of layers) {
    for (const t of asList(l.types)) types.add(t);
    for (const [k, d] of Object.entries(l.predicates ?? {})) predicates[k] = normDecl(d);
    for (const [k, v] of Object.entries(l.aliases ?? {})) if (typeof v === "string") aliases[k.toLowerCase()] = v;
  }
  const sortedPreds: Record<string, PredicateDecl> = {};
  for (const k of Object.keys(predicates).sort()) sortedPreds[k] = predicates[k];
  const sortedAliases: Record<string, string> = {};
  for (const k of Object.keys(aliases).sort()) sortedAliases[k] = aliases[k];
  return { version: f.version ?? "0", types: [...types].sort(), predicates: sortedPreds, aliases: sortedAliases, stopList: [...new Set(asList(f.stopList))].sort() };
}

/** sha256 of the canonical merged JSON (keys already sorted by `mergeOntology`). */
export function hashTerms(terms: OntologyTerms): string {
  return createHash("sha256").update(JSON.stringify(terms)).digest("hex");
}

/** Load + merge the effective ontology: `path` (project file; the shipped default when absent) + vendored imports. */
export function loadOntology(opts: { path?: string; imports?: string[] } = {}): OntologySnapshot {
  const file = opts.path && existsSync(opts.path) ? readJsonFile<OntologyFile>(opts.path) : null;
  const terms = mergeOntology(file ?? defaultOntologyFile(), opts.imports);
  return { terms, hash: hashTerms(terms) };
}

/** Membership / tier lookups over a frozen snapshot. */
export class Ontology {
  readonly terms: OntologyTerms;
  readonly hash: string;
  private readonly typeSet: Set<string>;
  constructor(snap: OntologySnapshot) {
    this.terms = snap.terms;
    this.hash = snap.hash;
    this.typeSet = new Set(snap.terms.types);
  }
  snapshot(): OntologySnapshot {
    return { terms: this.terms, hash: this.hash };
  }
  isKnownType(curie: string): boolean {
    return this.typeSet.has(curie);
  }
  isKnownPredicate(curie: string): boolean {
    return Object.hasOwn(this.terms.predicates, curie);
  }
  /** Every CURIE the predicate is eligible for: the tier(s), or `[]` when unknown. */
  tiersOf(curie: string): string[] {
    return this.isKnownPredicate(curie) ? this.terms.predicates[curie].source : [];
  }
  decl(curie: string): PredicateDecl | null {
    return this.isKnownPredicate(curie) ? this.terms.predicates[curie] : null;
  }
  isStopListed(curie: string): boolean {
    return this.terms.stopList.includes(curie);
  }
  /** Alias → canonical CURIE; an already-canonical predicate or any CURIE-shaped term is returned as-is. */
  normalize(term: string): string {
    const t = term.trim();
    const hit = this.terms.aliases[t.toLowerCase()];
    return hit ?? t;
  }
}

export function isReserved(predicate: string): boolean {
  return RESERVED_PREDICATES.includes(predicate);
}

/** Next version string: bump the last numeric dot-segment (`2025.1` → `2025.2`; non-numeric → append `.1`). */
export function bumpVersion(v: string): string {
  const m = /^(.*?)(\d+)$/.exec(v);
  return m ? `${m[1]}${Number(m[2]) + 1}` : `${v}.1`;
}

// ── durable promotion checkpoint (design §10 D2) ─────────────────────────────
export const PROMOTE_KEY = "ontology:promote";
export interface PromoteCheckpoint {
  curie: string;
  /** Ontology hash before / after the promotion. */
  prev: string;
  next: string;
  targets: Array<{ root: string; path: string }>;
  /** Absolute review-queue path to dequeue from once the promotion completes (so a resume by any writer finishes it). */
  queuePath?: string;
}
type MetaStore = { getMeta?(k: string): string | null; deleteMeta?(k: string): void; setMeta?(k: string, v: string): void };

/** Durable "promotion finalized, queue entry not yet removed" record: written in the finalize transaction, cleared
 *  only after the dequeue succeeded, so an interruption between the two is resumed by the next docs writer. */
const PROMOTE_CLEANUP_KEY = "ontology:promote-cleanup";

/** Where the effective ontology of a config lives (what `loadConfig` built its snapshot from). */
export interface OntologySource {
  path: string;
  imports?: string[];
}
const currentMemo = new Map<string, { sig: string; hash: string }>();
/** Hash of the ontology as it is ON DISK now (memoized on the file's mtime/size/inode, so a per-batch check is one
 *  `stat`). Promotion rewrites the file inside its checkpoint transaction, so a pass whose snapshot hash differs
 *  from this is stale — whether the promotion is still running or already finished. */
function currentOntologyHash(src: OntologySource): string {
  let sig = "absent";
  try {
    const st = statSync(src.path);
    sig = `${st.mtimeMs}:${st.size}:${st.ino}`;
  } catch {
    /* absent → the shipped default */
  }
  const key = `${src.path}\0${(src.imports ?? []).join("\0")}`;
  const hit = currentMemo.get(key);
  if (hit && hit.sig === sig) return hit.hash;
  const hash = loadOntology({ path: src.path, imports: src.imports?.length ? src.imports : undefined }).hash;
  currentMemo.set(key, { sig, hash });
  return hash;
}

export function readCheckpoint(store: MetaStore): PromoteCheckpoint | null {
  const raw = store.getMeta?.(PROMOTE_KEY) ?? null;
  if (!raw) return null;
  try {
    const cp = JSON.parse(raw) as PromoteCheckpoint;
    return cp && typeof cp.prev === "string" && typeof cp.next === "string" && Array.isArray(cp.targets) ? cp : null;
  } catch {
    return null;
  }
}

/** A writer holding a pre-promotion snapshot must not write rows (the promotion is mid-flight). */
export class KbPromotionInProgress extends Error {
  constructor(message = "kb index: ontology promotion in progress; retry") {
    super(message);
    this.name = "KbPromotionInProgress";
  }
}

/** The pass's frozen snapshot is no longer the on-disk ontology (a promotion ran, or an out-of-band edit). The next
 *  pass reloads config and retries; a subclass so every `KbPromotionInProgress` handler covers it. */
class KbOntologyChanged extends KbPromotionInProgress {
  constructor() {
    super("kb index: ontology changed during the pass; retry");
    this.name = "KbOntologyChanged";
  }
}

/** Throws `KbOntologyChanged` when `snapshotHash` is not the current on-disk ontology of `src`. */
export function assertSnapshotCurrent(src: OntologySource | undefined, snapshotHash: string): void {
  if (src && currentOntologyHash(src) !== snapshotHash) throw new KbOntologyChanged();
}

/** Called at pass start and inside every batch transaction with the pass's frozen snapshot hash:
 *  `next` → resumable elsewhere (continue); `prev` → abort before any further write; any other hash →
 *  an out-of-band ontology change during the promotion: drop the checkpoint (the gate forces the source). */
export function assertNoStalePromotion(store: MetaStore, snapshotHash: string, src?: OntologySource): void {
  const cp = readCheckpoint(store);
  if (!cp || snapshotHash === cp.next) return;
  if (snapshotHash === cp.prev) throw new KbPromotionInProgress();
  // Neither hash: only a pass whose snapshot IS the on-disk ontology (an out-of-band edit happened) may drop the
  // checkpoint; a merely stale pass aborts here and leaves a live promotion alone.
  assertSnapshotCurrent(src, snapshotHash);
  store.deleteMeta?.(PROMOTE_KEY);
}

/** The cleanup set: curies whose promotion finalized but whose queue entry may still be present. Tolerates the
 *  single-record legacy form `{ curie }`. */
export function readCleanup(store: MetaStore): string[] {
  const raw = store.getMeta?.(PROMOTE_CLEANUP_KEY) ?? null;
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    if (Array.isArray(v)) return v.filter((c): c is string => typeof c === "string");
    const c = (v as { curie?: unknown })?.curie;
    return typeof c === "string" ? [c] : [];
  } catch {
    return [];
  }
}
export function writeCleanup(store: MetaStore, curies: string[]): void {
  const set = [...new Set(curies)].sort();
  if (set.length) store.setMeta?.(PROMOTE_CLEANUP_KEY, JSON.stringify(set));
  else store.deleteMeta?.(PROMOTE_CLEANUP_KEY);
}
