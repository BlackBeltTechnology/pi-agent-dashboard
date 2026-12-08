// Enrichment plane: `kb annotate` — the ONLY place a model is ever called. Candidates arrive through an injected
// port (the `kb-annotate` SKILL supplies it via `@fast` subagents); a deterministic validator stages every item
// `proposed`; a merge-preserving writer replaces only the `kb:` subtree. Indexing never calls any of this.
// Also: `approve|reject` (human review edits), `--okf` (non-clobbering top-level `type`), `okf lint`.
// See change: add-kb-semantic-annotation-plane (design §3–§5, §9.4, §10 D5/D7).
import { createHash } from "node:crypto";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import type { ResolvedConfig } from "./config.js";
import { parseFrontmatter } from "./frontmatter.js";
import { walk } from "./indexer.js";
import { classifyFile, evaluateEntity, evaluateRelation, parseEntityId } from "./kb-emit.js";
import { addTopLevelType, rewriteKbBlock, setItemStatuses, type StatusTarget } from "./kb-write.js";
import { CURIE_RE, isReserved, Ontology } from "./ontology.js";
import { assertOntologyPathWritable, enqueueUnknown, projectQueuePath, type VocabKind } from "./ontology-store.js";
import type { KbAnnotationBlock, KbEntity, KbRelation } from "./types.js";

export interface AnnotateRequest {
  /** Project-relative path of the document. */
  path: string;
  body: string;
  /** `sha256:<hex>` of `body`; an answer is staged only against the body it was computed from. */
  contentHash: string;
  /** The full instruction, including the ontology whitelist. */
  prompt: string;
  /** JSON Schema every answer must satisfy (the same shape `candidateShapeError` enforces). */
  schema: typeof CANDIDATE_SCHEMA;
  model: string;
  temperature: 0;
}
export interface AnnotateCandidate {
  entities?: Array<{ id: string; type: string; label?: string; confidence?: number; primary?: boolean }>;
  relations?: Array<{ subject?: string; predicate: string; object: string; confidence?: number }>;
}
/** A port's explicit refusal for one request (for example a stale answer); the file is left unchanged. */
interface PortSkip {
  skip: string;
}
/** The injected model port: one result per request, in order (`null` = no usable answer for that file). Results are
 *  untrusted model output: their shape is re-checked at runtime before anything is staged. */
export type ModelPort = (reqs: AnnotateRequest[]) => Promise<Array<AnnotateCandidate | PortSkip | null | undefined>>;

/** The fixed structured-output schema of one model answer (design §3). */
export const CANDIDATE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    entities: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "type"],
        properties: { id: { type: "string" }, type: { type: "string" }, label: { type: "string" }, confidence: { type: "number", minimum: 0, maximum: 1 }, primary: { type: "boolean" } },
      },
    },
    relations: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["predicate", "object"],
        properties: { subject: { type: "string" }, predicate: { type: "string" }, object: { type: "string" }, confidence: { type: "number", minimum: 0, maximum: 1 } },
      },
    },
  },
} as const;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

type FieldSchema = { type: "string" | "number" | "boolean"; minimum?: number; maximum?: number };
type ItemSchema = { required: readonly string[]; properties: Record<string, FieldSchema> };

/** One value against its field schema: `null` = ok, else why not. */
function fieldError(v: unknown, f: FieldSchema): string | null {
  if (f.type === "number") {
    if (typeof v !== "number" || !Number.isFinite(v)) return "must be a number";
    if ((f.minimum !== undefined && v < f.minimum) || (f.maximum !== undefined && v > f.maximum)) return `must be in [${f.minimum}, ${f.maximum}]`;
    return null;
  }
  return typeof v === f.type ? null : `must be a ${f.type}`;
}

/** Runtime check of one answer against `CANDIDATE_SCHEMA` (the exact schema every request advertises): object
 *  envelope, array collections, object items with only the declared fields, required fields present, every field
 *  of its declared type and range. `null` = conforming, else the first violation. The SEMANTIC checks (CURIE
 *  shape, whitelist, tier, confidence threshold) stay in `validateCandidate`, which drops an item, never a file. */
export function candidateShapeError(c: unknown): string | null {
  if (!isObj(c)) return "the answer must be a JSON object";
  for (const k of Object.keys(c)) if (k !== "entities" && k !== "relations") return `unknown field "${k}"`;
  for (const k of ["entities", "relations"] as const) {
    const v = c[k];
    if (v === undefined) continue;
    if (!Array.isArray(v)) return `${k} must be an array`;
    const sch = CANDIDATE_SCHEMA.properties[k].items as unknown as ItemSchema;
    for (let i = 0; i < v.length; i++) {
      const it = v[i];
      if (!isObj(it)) return `every ${k} item must be an object`;
      for (const f of Object.keys(it)) if (!Object.hasOwn(sch.properties, f)) return `${k}[${i}]: unknown field "${f}"`;
      for (const f of sch.required) if (it[f] === undefined) return `${k}[${i}]: missing required field "${f}"`;
      for (const [f, fs] of Object.entries(sch.properties)) {
        if (it[f] === undefined) continue;
        const e = fieldError(it[f], fs);
        if (e) return `${k}[${i}].${f} ${e}`;
      }
    }
  }
  return null;
}

interface SourceRef {
  id: string;
  dir: string;
  kind?: "filesystem" | "npm" | "git" | "https";
}
export interface AnnotateEnv {
  cfg: ResolvedConfig;
  sources: SourceRef[];
  port?: ModelPort;
  now?: () => Date;
  /** stdout / stderr sinks (default: console). */
  out?: (line: string) => void;
  err?: (line: string) => void;
}
export interface CmdResult {
  code: number;
}

const sha256 = (s: string): string => createHash("sha256").update(s).digest("hex");

// ── authorization (design §10 D7) ─────────────────────────────────────────────
function globRe(g: string): RegExp {
  const body = g
    .replace(/[.+^$(){}|\\[\]]/g, "\\$&")
    .replace(/\*\*\//g, "«GS»")
    .replace(/\*\*/g, "«G»")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]")
    .replace(/«GS»/g, "(?:.*/)?")
    .replace(/«G»/g, ".*");
  return new RegExp(`^${body}$`);
}

interface AuthorizedFile {
  src: SourceRef;
  abs: string;
  /** Project-relative POSIX path (what `annotation.paths` is matched against and what the queue records). */
  projectRel: string;
  /** Source-relative path (the file node's name). */
  sourceRel: string;
}

/** A file is annotatable iff it was read from a filesystem source, lies inside the project tree, matches
 *  `annotation.paths` and is not under a lesson root. */
function authorize(cfg: ResolvedConfig, src: SourceRef, abs: string): AuthorizedFile | null {
  if ((src.kind ?? "filesystem") !== "filesystem") return null;
  const c = classifyFile({ filesystem: true, cwd: cfg.cwd, abs });
  if (!c.inProject || c.lesson || c.projectRel === null) return null;
  const rel = c.projectRel;
  if (!cfg.annotation.paths.some((g) => globRe(g).test(rel))) return null;
  return { src, abs, projectRel: rel, sourceRel: relative(src.dir, abs).split(sep).join("/") };
}

interface Candidates {
  authorized: AuthorizedFile[];
  unauthorized: number;
  missing: string[];
}
const under = (child: string, parent: string): boolean => child === parent || child.startsWith(parent.endsWith(sep) ? parent : parent + sep);

/** Resolve CLI path arguments (or, with none, every file of every source) into authorized / unauthorized sets. */
async function collect(env: AnnotateEnv, args: string[]): Promise<Candidates> {
  const { cfg, sources } = env;
  const out: Candidates = { authorized: [], unauthorized: 0, missing: [] };
  const seen = new Set<string>();
  const consider = (src: SourceRef, abs: string) => {
    if (seen.has(abs)) return;
    seen.add(abs);
    const a = authorize(cfg, src, abs);
    if (a) out.authorized.push(a);
    else out.unauthorized++;
  };
  if (args.length) {
    for (const a of args) {
      const abs = resolve(cfg.cwd, a);
      const src = sources.find((s) => under(abs, resolve(s.dir)));
      let exists = true;
      try {
        realpathSync(abs);
      } catch {
        exists = false;
      }
      if (!exists) out.missing.push(a);
      else if (!src) {
        if (!seen.has(abs)) {
          seen.add(abs);
          out.unauthorized++;
        }
      } else consider(src, abs);
    }
  } else {
    for (const s of sources) for (const abs of await walk(s.dir, s.dir)) consider(s, abs);
  }
  out.authorized.sort((x, y) => x.projectRel.localeCompare(y.projectRel));
  return out;
}

// ── prompt + validator ────────────────────────────────────────────────────────
export function buildPrompt(onto: Ontology, path: string): string {
  const t = onto.terms;
  const preds = Object.entries(t.predicates)
    .filter(([, d]) => d.source.includes("llm"))
    .map(([k, d]) => `  ${k}  domain=${d.domain === "*" ? "*" : d.domain.join("|")}  range=${d.range === "*" ? "*" : d.range.join("|")}`);
  return [
    `You annotate ONE markdown document (${path}) with typed entities and relations. Output ONLY JSON:`,
    `{"entities":[{"id","type","label","confidence","primary"?}],"relations":[{"subject"?,"predicate","object","confidence"}]}`,
    `Use "<self>" for the document itself and "[[name]]" for another document.`,
    `Entity ids: "<Type>/<local>" (for example "skos:Concept/transport"), "change:<id>", "path:<repo-relative>", "cmd:<x>".`,
    `Allowed entity types (whitelist): ${t.types.join(", ")}`,
    `Allowed predicates (whitelist):`,
    ...preds,
    `Aliases: ${Object.entries(t.aliases).map(([a, c]) => `"${a}"→${c}`).join(", ") || "(none)"}`,
    `Never use: ${t.stopList.join(", ") || "(none)"}, and the reserved kb:cites, kb:mentions, kb:type, kb:identifiedAs.`,
    `Only assert what the text states. Prefer few, high-confidence items. Temperature 0.`,
  ].join("\n");
}

export interface Validated {
  entities: KbEntity[];
  relations: KbRelation[];
  unknown: Array<{ curie: string; kind: VocabKind }>;
  dropped: number;
}

/** Deterministic gate between the model and the disk: normalize aliases, drop unparsable / reserved / stop-listed /
 *  tier-invalid / low-confidence items, stage EVERY survivor `proposed`, mirror unknown vocabulary. Never approves. */
export function validateCandidate(cand: AnnotateCandidate, onto: Ontology, minConfidence: number): Validated {
  const out: Validated = { entities: [], relations: [], unknown: [], dropped: 0 };
  const unknown = new Map<string, VocabKind>();
  const stopped = (c: string) => onto.isStopListed(c);
  const low = (c: unknown) => typeof c === "number" && c < minConfidence;
  const conf = (c: unknown) => (typeof c === "number" && c >= 0 && c <= 1 ? { confidence: c } : {});
  const noteType = (t: string) => {
    if (!onto.isKnownType(t)) unknown.set(t, "type");
  };
  for (const e of Array.isArray(cand.entities) ? cand.entities : []) {
    const type = typeof e?.type === "string" ? onto.normalize(e.type) : "";
    const ep = typeof e?.id === "string" ? parseEntityId(e.id, "<self>") : null;
    if (!CURIE_RE.test(type) || !ep || ep.kind !== "entity" || ep.type !== type || stopped(type) || low(e.confidence)) {
      out.dropped++;
      continue;
    }
    noteType(type);
    out.entities.push({ id: e.id, type, ...(typeof e.label === "string" && e.label ? { label: e.label } : {}), status: "proposed", ...conf(e.confidence), source: "llm", ...(e.primary === true ? { primary: true } : {}), line: 0 });
  }
  for (const r of Array.isArray(cand.relations) ? cand.relations : []) {
    const predicate = typeof r?.predicate === "string" ? onto.normalize(r.predicate) : "";
    const subject = r?.subject === undefined ? "<self>" : r.subject;
    const so = typeof subject === "string" ? parseEntityId(subject, "<self>") : null;
    const ob = typeof r?.object === "string" ? parseEntityId(r.object, "<self>") : null;
    if (!CURIE_RE.test(predicate) || isReserved(predicate) || stopped(predicate) || !so || !ob || low(r.confidence)) {
      out.dropped++;
      continue;
    }
    if (onto.isKnownPredicate(predicate) && !onto.tiersOf(predicate).includes("llm")) {
      out.dropped++; // a deterministic-tier predicate can never be emitted from an llm item
      continue;
    }
    if (!onto.isKnownPredicate(predicate)) unknown.set(predicate, "predicate");
    for (const x of [so, ob]) if (x.kind === "entity") noteType(x.type);
    out.relations.push({ ...(r.subject === undefined ? {} : { subject }), predicate, object: r.object, status: "proposed", ...conf(r.confidence), source: "llm", line: 0 });
  }
  for (const [curie, kind] of unknown) out.unknown.push({ curie, kind });
  return out;
}

const entityKey = (e: KbEntity) => `${e.id}\0${e.type}`;
const relationKey = (r: KbRelation) => `${r.subject ?? "<self>"}\0${r.predicate}\0${r.object}`;

/** Merge-preserving regeneration (design §4): human / deterministic / pinned / rejected-llm items stay verbatim; an
 *  approved llm item survives only when re-emitted; every other candidate is `proposed`. */
export function mergeItems(existing: KbAnnotationBlock | null, v: Validated): { entities: KbEntity[]; relations: KbRelation[] } {
  const keepEntity = (e: KbEntity) => e.source !== "llm" || e.pinned === true || e.status === "rejected";
  const keepRel = (r: KbRelation) => r.source !== "llm" || r.pinned === true || r.status === "rejected";
  const entities = (existing?.entities ?? []).filter(keepEntity);
  const relations = (existing?.relations ?? []).filter(keepRel);
  const approvedE = new Map((existing?.entities ?? []).filter((e) => !keepEntity(e) && e.status === "approved").map((e) => [entityKey(e), e]));
  const approvedR = new Map((existing?.relations ?? []).filter((r) => !keepRel(r) && r.status === "approved").map((r) => [relationKey(r), r]));
  const haveE = new Set(entities.map(entityKey));
  const haveR = new Set(relations.map(relationKey));
  for (const e of v.entities) {
    const k = entityKey(e);
    if (haveE.has(k)) continue;
    haveE.add(k);
    entities.push(approvedE.get(k) ?? e);
  }
  for (const r of v.relations) {
    const k = relationKey(r);
    if (haveR.has(k)) continue;
    haveR.add(k);
    relations.push(approvedR.get(k) ?? r);
  }
  return { entities, relations };
}

// ── commands ──────────────────────────────────────────────────────────────────
const sinks = (env: AnnotateEnv) => ({ out: env.out ?? ((l: string) => console.log(l)), err: env.err ?? ((l: string) => console.error(l)) });

function summarize(block: KbAnnotationBlock, path: string, onto: Ontology): { staged: number; approved: number; blocked: number } {
  const c = { path, onto, lesson: null, fmType: null } as const;
  let staged = 0;
  let approved = 0;
  let blocked = 0;
  for (const e of block.entities) {
    const s = evaluateEntity(e, c).state;
    if (s === "staged") staged++;
    else if (s === "emitted") approved++;
    else if (s === "vocabulary-blocked") blocked++;
  }
  for (const r of block.relations) {
    const s = evaluateRelation(r, c).state;
    if (s === "staged") staged++;
    else if (s === "emitted") approved++;
    else if (s === "vocabulary-blocked") blocked++;
  }
  return { staged, approved, blocked };
}

/** Printed (exit 0) when an annotator write path runs while `annotation.enabled` is false. */
export const ANNOTATE_DISABLED = "kb annotate: disabled (set annotation.enabled to true to opt in); nothing to do";

/** `kb annotate [paths…] [--force]` */
export async function runAnnotate(env: AnnotateEnv, args: string[], opts: { force?: boolean; dumpRequests?: (reqs: AnnotateRequest[]) => void } = {}): Promise<CmdResult> {
  const { cfg } = env;
  const { out, err } = sinks(env);
  if (!cfg.annotation.enabled) {
    out(ANNOTATE_DISABLED);
    return { code: 0 };
  }
  if (!env.port && !opts.dumpRequests) {
    err("kb annotate: no model configured");
    return { code: 2 };
  }
  assertOntologyPathWritable(cfg.ontologyPathAbs, cfg.cwd);
  const now = env.now ?? (() => new Date());
  const onto = new Ontology(cfg.ontologySnapshot);
  const queue = projectQueuePath(cfg.cwd);
  const cand = await collect(env, args);
  for (const m of cand.missing) err(`kb annotate: ${m}: not found`);

  interface Job {
    f: AuthorizedFile;
    raw: string;
    block: KbAnnotationBlock | null;
    hash: string;
  }
  const jobs: Job[] = [];
  let skippedHash = 0;
  for (const f of cand.authorized) {
    const raw = readFileSync(f.abs, "utf8");
    const p = parseFrontmatter(raw);
    if (p.kbBlock && !p.kbBlock.ok) {
      err(`kb annotate: ${f.projectRel}: existing kb: block is invalid (${p.kbBlock.code} at line ${p.kbBlock.line}); not rewritten`);
      continue;
    }
    const block = p.kbBlock?.ok ? p.kbBlock.block : null;
    const hash = `sha256:${sha256(p.body)}`;
    if (!opts.force && block?.annotator?.contentHash === hash && block.annotator.ontologyVersion === onto.terms.version) {
      skippedHash++;
      continue;
    }
    jobs.push({ f, raw, block, hash });
  }

  if (opts.dumpRequests) {
    // Port-less handoff for the SKILL: write the requests, make no model call, touch no file.
    opts.dumpRequests(jobs.map(requestOf));
    out(`kb annotate: ${jobs.length} request(s) written; ${skippedHash} unchanged (hash gate)`);
    out(`skipped ${cand.unauthorized} unauthorized file(s)`);
    return { code: 0 };
  }
  /** Still authorized and byte-identical to what the request was built from? */
  function stillUnchanged(j: Job): boolean {
    try {
      return authorize(cfg, j.f.src, j.f.abs) !== null && readFileSync(j.f.abs, "utf8") === j.raw;
    } catch {
      return false;
    }
  }
  function requestOf(j: Job): AnnotateRequest {
    return { path: j.f.projectRel, body: parseFrontmatter(j.raw).body, contentHash: j.hash, prompt: buildPrompt(onto, j.f.projectRel), schema: CANDIDATE_SCHEMA, model: cfg.annotation.model, temperature: 0 };
  }
  const port = env.port as ModelPort;
  let annotated = 0;
  let calls = 0;
  const totals = { staged: 0, approved: 0, blocked: 0 };
  const size = Math.max(1, cfg.annotation.batchSize);
  for (let i = 0; i < jobs.length; i += size) {
    const batch = jobs.slice(i, i + size);
    const reqs: AnnotateRequest[] = batch.map(requestOf);
    calls++;
    const raw: unknown = await port(reqs);
    // The port's own result is untrusted too: anything but an array yields "no usable result" for every file.
    const res: unknown[] = Array.isArray(raw) ? raw : [];
    for (let k = 0; k < batch.length; k++) {
      const j = batch[k];
      const c = res[k];
      if (!c) {
        err(`kb annotate: ${j.f.projectRel}: the model returned no usable result; left unchanged`);
        continue;
      }
      if (isObj(c) && typeof c.skip === "string") {
        err(`kb annotate: ${j.f.projectRel}: ${c.skip}; left unchanged`);
        continue;
      }
      const shape = candidateShapeError(c);
      if (shape) {
        err(`kb annotate: ${j.f.projectRel}: malformed model result (${shape}); left unchanged`);
        continue;
      }
      // The model call yielded: the file may have been edited, approved or swapped meanwhile. Re-authorize and
      // compare against the exact bytes the request was built from; never overwrite a concurrent change.
      if (!stillUnchanged(j)) {
        err(`kb annotate: ${j.f.projectRel}: changed during annotation; left unchanged (re-run kb annotate)`);
        continue;
      }
      const v = validateCandidate(c as AnnotateCandidate, onto, cfg.annotation.minConfidence);
      const merged = mergeItems(j.block, v);
      const block: KbAnnotationBlock = { annotator: { model: cfg.annotation.model, ontologyVersion: onto.terms.version, contentHash: j.hash, annotatedAt: now().toISOString() }, ...merged };
      const text = rewriteKbBlock(j.raw, block);
      const back = parseFrontmatter(text).kbBlock;
      if (!back?.ok) {
        err(`kb annotate: ${j.f.projectRel}: refused to write an unparsable kb: block`);
        continue;
      }
      // Queue first: the markdown (and its content-hash freshness marker) is written only once every unknown term is
      // persisted, so a failed queue write leaves the file unchanged and the next run retries it.
      try {
        for (const u of v.unknown) enqueueUnknown(queue, u.curie, u.kind, j.f.projectRel);
      } catch (e) {
        err(`kb annotate: ${j.f.projectRel}: cannot record unknown terms in the review queue (${(e as Error).message}); left unchanged`);
        continue;
      }
      // The queue work may have waited on another process's lock: compare again right before the write, so an editor
      // save made meanwhile is never overwritten with text built from the older bytes.
      if (!stillUnchanged(j)) {
        err(`kb annotate: ${j.f.projectRel}: changed during annotation; left unchanged (re-run kb annotate)`);
        continue;
      }
      if (text !== j.raw) writeFileSync(j.f.abs, text);
      annotated++;
      const s = summarize(block, j.f.sourceRel, onto);
      totals.staged += s.staged;
      totals.approved += s.approved;
      totals.blocked += s.blocked;
    }
  }
  out(`kb annotate: annotated ${annotated} file(s); ${skippedHash} unchanged (hash gate); model calls ${calls}`);
  out(`skipped ${cand.unauthorized} unauthorized file(s)`);
  out(`staged ${totals.staged}, approved ${totals.approved}, blocked ${totals.blocked}`);
  return { code: 0 };
}

/** `kb annotate approve|reject [paths…] [--term <curie>]` — human review edits, never called by the annotator. */
export async function runReview(env: AnnotateEnv, action: "approve" | "reject", args: string[], opts: { term?: string } = {}): Promise<CmdResult> {
  const { out, err } = sinks(env);
  if (!args.length && !opts.term) {
    err(`kb annotate ${action}: give file path(s) or --term <curie>`);
    return { code: 2 };
  }
  const cand = await collect(env, args);
  for (const m of cand.missing) err(`kb annotate ${action}: ${m}: not found`);
  const to = action === "approve" ? "approved" : "rejected";
  let items = 0;
  let files = 0;
  for (const f of cand.authorized) {
    const raw = readFileSync(f.abs, "utf8");
    const p = parseFrontmatter(raw);
    if (!p.kbBlock?.ok) continue;
    const lines: StatusTarget[] = [];
    const take = (it: KbEntity | KbRelation, cites: string[]) => {
      // `proposed` may be explicit (quoted or not) or implicit (no `status:` key) — both are reviewable.
      if (it.source !== "llm" || it.status !== "proposed" || (it.statusLine === undefined && !it.src)) return;
      if (opts.term && !cites.includes(opts.term)) return;
      lines.push({ statusLine: it.statusLine, src: it.src });
    };
    for (const e of p.kbBlock.block.entities) {
      const ep = parseEntityId(e.id, "<self>");
      take(e, [e.type, ...(ep && ep.kind === "entity" ? [ep.type] : [])]);
    }
    for (const r of p.kbBlock.block.relations) {
      const cites = [r.predicate];
      for (const id of [r.subject ?? "<self>", r.object]) {
        const ep = parseEntityId(id, "<self>");
        if (ep && ep.kind === "entity") cites.push(ep.type);
      }
      take(r, cites);
    }
    if (!lines.length) continue;
    const { text, n } = setItemStatuses(raw, lines, to);
    if (n > 0 && text !== raw) {
      writeFileSync(f.abs, text);
      items += n;
      files++;
    }
  }
  out(`${to} ${items} item(s) in ${files} file(s)`);
  if (cand.unauthorized) out(`skipped ${cand.unauthorized} unauthorized file(s)`);
  return { code: 0 };
}

/** `kb annotate --okf [paths…]` — write an ABSENT top-level `type` from the single emitted primary entity. */
export async function runOkf(env: AnnotateEnv, args: string[]): Promise<CmdResult> {
  const { cfg } = env;
  const { out } = sinks(env);
  if (!cfg.annotation.enabled) {
    out(ANNOTATE_DISABLED);
    return { code: 0 };
  }
  const onto = new Ontology(cfg.ontologySnapshot);
  const cand = await collect(env, args);
  let n = 0;
  for (const f of cand.authorized) {
    const raw = readFileSync(f.abs, "utf8");
    const p = parseFrontmatter(raw);
    if (!p.kbBlock?.ok || (p.fm && "type" in p.fm)) continue;
    const prim = p.kbBlock.block.entities.filter((e) => e.primary === true && evaluateEntity(e, { path: f.sourceRel, onto, lesson: null, fmType: null }).state === "emitted");
    if (prim.length !== 1) continue;
    const { text, added } = addTopLevelType(raw, prim[0].type);
    if (added) {
      writeFileSync(f.abs, text);
      n++;
    }
  }
  out(`okf: wrote type to ${n} file(s)`);
  if (cand.unauthorized) out(`skipped ${cand.unauthorized} unauthorized file(s)`);
  return { code: 0 };
}

/** `kb okf lint` — OKF v0.1 conformance: parseable frontmatter + non-empty `type`; reserved files keep their shape. */
export async function okfLint(env: AnnotateEnv, args: string[]): Promise<CmdResult> {
  const { cfg } = env;
  const { out, err } = sinks(env);
  const files: Array<{ abs: string; rel: string }> = [];
  if (args.length) for (const a of args) files.push({ abs: resolve(cfg.cwd, a), rel: relative(cfg.cwd, resolve(cfg.cwd, a)).split(sep).join("/") });
  else for (const s of env.sources) for (const abs of await walk(s.dir, s.dir)) files.push({ abs, rel: relative(cfg.cwd, abs).split(sep).join("/") });
  const findings: string[] = [];
  for (const f of files) {
    let raw: string;
    try {
      raw = readFileSync(f.abs, "utf8");
    } catch {
      findings.push(`${f.rel}: not readable`);
      continue;
    }
    const base = f.rel.split("/").pop() ?? "";
    if (base === "index.md") {
      if (!/\]\([^)]+\)|\[\[[^\]]+\]\]/.test(raw)) findings.push(`${f.rel}: index.md lists no links`);
      continue;
    }
    if (base === "log.md") {
      if (!/^#{1,6}\s+\d{4}-\d{2}-\d{2}\b/m.test(raw)) findings.push(`${f.rel}: log.md has no ISO-date heading`);
      continue;
    }
    const p = parseFrontmatter(raw);
    if (!p.fm || p.parseFailed) findings.push(`${f.rel}: frontmatter missing or unparsable`);
    else if (typeof p.fm.type !== "string" || p.fm.type.trim() === "") findings.push(`${f.rel}: missing non-empty type`);
  }
  out(`okf lint (OKF v0.1): ${files.length} file(s), ${findings.length} finding(s)`);
  for (const l of findings) err(l);
  return { code: findings.length ? 1 : 0 };
}

