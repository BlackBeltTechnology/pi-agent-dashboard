// kb-plane emission: turns one parsed file (top-level `type`, Tier-1a structure, the `kb:` block) into
// typed-edge declarations. ZERO-LLM and a pure function of (file, frozen ontology snapshot, provenance).
// Implements the effective-state truth table (design §10 D5), the entity-id grammar and the authorized
// lesson rules (§10 D4), Tier-1a extractors (§8.1) and the OKF top-level `type` mapping (§9.4).
// See change: add-kb-semantic-annotation-plane.
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, sep } from "node:path";
import type { FmValue } from "./frontmatter.js";
import { CURIE_RE, isReserved, type Ontology } from "./ontology.js";
import type { KbAnnotationBlock, KbBlockResult, KbEdgeDecl, KbEntity, KbRelation } from "./types.js";

// ── entity-id grammar (design §10 D4) ─────────────────────────────────────────
/** `self` marks the literal `<self>` id — a wikilink to the same file is NOT `<self>` (closed lesson rules). */
export type Endpoint = { kind: "file"; name: string; self?: true } | { kind: "entity"; type: string; name: string; prefix?: string };

const PREFIX_TYPES: Record<string, string> = {
  change: "kb:Change",
  path: "kb:Path",
  symbol: "kb:Symbol",
  cmd: "kb:Command",
  err: "kb:Error",
  pkg: "kb:NpmPackage",
  env: "kb:EnvVar",
  session: "kb:Session",
  lesson: "kb:Lesson",
};
const TYPE_LOCAL_RE = /^([a-z][a-z0-9]*:[A-Za-z][A-Za-z0-9_-]*)\/(.+)$/;
const CHANGE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** `[[target]]` → source-relative file name (same normalization wikilinks get today). */
export function normalizeLink(w: string): string {
  const name = w.split("|")[0].split("#")[0].trim();
  return name.endsWith(".md") ? name : `${name}.md`;
}

/** A repo-relative POSIX path: non-empty, no `..`/`.` segments, no leading `/`, no backslash. */
function isRepoRelative(p: string): boolean {
  if (!p || p.startsWith("/") || p.includes("\\") || p.includes("\0")) return false;
  return p.split("/").every((s) => s !== "" && s !== "." && s !== "..");
}

/** Parse an id string. `null` = invalid id (never throws). */
export function parseEntityId(id: string, selfPath: string): Endpoint | null {
  if (id === "<self>") return { kind: "file", name: selfPath, self: true };
  if (id.startsWith("[[") && id.endsWith("]]") && id.length > 4) {
    const t = normalizeLink(id.slice(2, -2));
    return t === ".md" ? null : { kind: "file", name: t };
  }
  const pm = /^([a-z]+):(.+)$/.exec(id);
  if (pm && Object.hasOwn(PREFIX_TYPES, pm[1])) {
    const [, prefix, rest] = pm;
    if (prefix === "change" && !CHANGE_ID_RE.test(rest)) return null;
    if (prefix === "path" && !isRepoRelative(rest)) return null;
    if (prefix === "symbol") {
      const h = rest.indexOf("#");
      if (h <= 0 || h === rest.length - 1 || !isRepoRelative(rest.slice(0, h))) return null;
    }
    return { kind: "entity", type: PREFIX_TYPES[prefix], name: id, prefix };
  }
  const tl = TYPE_LOCAL_RE.exec(id);
  if (tl) {
    if (tl[1] === "kb:Change" || tl[1] === "kb:Lesson") return null; // use `change:` / `lesson:`
    return { kind: "entity", type: tl[1], name: id };
  }
  return null;
}

const endpointType = (e: Endpoint): string => (e.kind === "file" ? "file" : e.type);

// ── provenance / authorization ────────────────────────────────────────────────
export interface FileProvenance {
  /** Read from a filesystem source (never git/npm/https). */
  filesystem: boolean;
  /** Project root (resolved cwd). Absent → no project-tree membership is knowable. */
  cwd?: string;
  /** Absolute path of the file. */
  abs: string;
}
export interface Classified {
  inProject: boolean;
  lesson: "project" | "global" | null;
  /** Project-relative POSIX path when inProject. */
  projectRel: string | null;
}
const NOT_AUTH: Classified = { inProject: false, lesson: null, projectRel: null };

function realOrNull(p: string): string | null {
  try {
    return realpathSync(p);
  } catch {
    return null;
  }
}
const under = (child: string, parent: string): boolean => child === parent || child.startsWith(parent.endsWith(sep) ? parent : parent + sep);

/** Classify a file by REAL path: in the project tree? under a lesson root? (filesystem sources only). */
export function classifyFile(p: FileProvenance): Classified {
  if (!p.filesystem) return NOT_AUTH;
  const real = realOrNull(p.abs);
  if (!real) return NOT_AUTH;
  let projectRel: string | null = null;
  let lesson: Classified["lesson"] = null;
  const cwd = p.cwd ? realOrNull(p.cwd) : null;
  if (cwd && under(real, cwd)) {
    projectRel = relative(cwd, real).split(sep).join("/");
    if (under(real, join(cwd, ".pi", "lessons"))) lesson = "project";
  }
  if (!lesson) {
    const home = realOrNull(homedir());
    if (home && under(real, join(home, ".pi", "agent", "lessons"))) lesson = "global";
  }
  return { inProject: projectRel !== null, lesson, projectRel };
}

// ── Tier-1a extractors (design §8.1) ──────────────────────────────────────────
const CHANGE_REF_RE = /See changes?:\s*`?([A-Za-z0-9][A-Za-z0-9_-]*)/g;
const CHANGE_DIR_RE = /(?:^|\/)openspec\/changes\/(archive\/)?([^/]+)\/(proposal\.md|specs\/([^/]+)\/spec\.md)$/;
const DATE_PREFIX_RE = /^\d{4}-\d{2}-\d{2}-/;

/** Capability names listed under `### New Capabilities` / `### Modified Capabilities` of a proposal. */
function capabilitiesOfProposal(text: string): string[] {
  const out: string[] = [];
  let inList = false;
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      inList = /^(New|Modified) Capabilities\s*$/i.test(h[2].trim());
      continue;
    }
    if (!inList) continue;
    const m = /^[-*]\s+`([^`]+)`/.exec(line);
    if (m) out.push(m[1]);
  }
  return out;
}

function tier1a(path: string, text: string, c: Classified): KbEdgeDecl[] {
  if (!c.inProject || c.projectRel === null) return [];
  const out: KbEdgeDecl[] = [];
  for (const m of text.matchAll(CHANGE_REF_RE)) out.push({ srcType: "file", srcName: path, dstType: "entity", dstName: `change:${m[1]}`, rel: "kb:changedBy" });
  const pk = /^packages\/([^/]+)\//.exec(c.projectRel);
  if (pk) out.push({ srcType: "file", srcName: path, dstType: "entity", dstName: `kb:Package/${pk[1]}`, rel: "kb:partOf" });
  const cd = CHANGE_DIR_RE.exec(c.projectRel);
  if (cd) {
    const id = cd[1] ? cd[2].replace(DATE_PREFIX_RE, "") : cd[2];
    if (CHANGE_ID_RE.test(id)) {
      const caps = cd[4] ? [cd[4]] : cd[3] === "proposal.md" ? capabilitiesOfProposal(text) : [];
      for (const cap of caps) out.push({ srcType: "entity", srcName: `change:${id}`, dstType: "entity", dstName: `kb:Capability/${cap}`, rel: "kb:realizes" });
    }
  }
  return out;
}

// ── OKF top-level `type` (design §9.4) ────────────────────────────────────────
/** `t(v)`: CURIE-shaped values are kept, anything else becomes `okf:` + percent-encoding. */
function okfTypeEntity(v: string): string {
  return CURIE_RE.test(v) ? v : `okf:${encodeURIComponent(v)}`;
}

// ── effective state (design §10 D5) ───────────────────────────────────────────
type EffectiveState = "rejected" | "staged" | "invalid" | "vocabulary-blocked" | "emitted";
export interface Evaluated {
  state: EffectiveState;
  reason?: string;
}

interface ItemCtx {
  path: string;
  onto: Ontology;
  lesson: Classified["lesson"];
  fmType: string | null;
}

/** The closed lesson rules (deterministic tier only). `null` = ok, else the violation text. */
function lessonRule(pred: string, subj: Endpoint, obj: Endpoint, lesson: "project" | "global"): string | null {
  const pfx = (e: Endpoint) => (e.kind === "entity" ? (e.prefix ?? "") : "");
  const isSelf = (e: Endpoint) => e.kind === "file" && e.self === true;
  const globalAnchor = (p: string) => (lesson === "global" && (p === "path" || p === "symbol") ? `${p}: object in a global lesson` : null);
  switch (pred) {
    case "kb:anchoredTo":
      if (!isSelf(subj)) return "subject must be <self>";
      if (pfx(obj) !== "path" && pfx(obj) !== "symbol") return "object must be path: or symbol:";
      return globalAnchor(pfx(obj));
    case "kb:fixes":
      if (pfx(subj) !== "err") return "subject must be err:";
      return pfx(obj) === "cmd" ? null : "object must be cmd:";
    case "kb:supersedes":
      if (!isSelf(subj)) return "subject must be <self>";
      return pfx(obj) === "lesson" ? null : "object must be lesson:";
    case "kb:decidedIn":
      if (!isSelf(subj)) return "subject must be <self>";
      return pfx(obj) === "change" ? null : "object must be change:";
    case "kb:replacedBy":
      if ((pfx(subj) !== "cmd" && pfx(subj) !== "pkg") || pfx(obj) !== pfx(subj)) return "subject and object must share the prefix cmd: or pkg:";
      return null;
    default:
      return null;
  }
}

function tierCheck(source: "llm" | "human" | "deterministic", pred: string, onto: Ontology): string | null {
  if (!onto.isKnownPredicate(pred)) return null; // unknown vocab is the review queue's job
  const tiers = onto.tiersOf(pred);
  const need = source === "deterministic" ? "deterministic:lesson" : "llm";
  return tiers.includes(need) ? null : `tier ${source} not allowed for ${pred}`;
}

function rangeCheck(pred: string, subj: Endpoint, obj: Endpoint, onto: Ontology): string | null {
  const d = onto.decl(pred);
  if (!d) return null;
  if (d.domain !== "*" && !d.domain.includes(endpointType(subj))) return `${pred} subject ${subj.name} is not in domain ${d.domain.join(", ")}`;
  if (d.range !== "*" && !d.range.includes(endpointType(obj))) return `${pred} object ${obj.name} is not in range ${d.range.join(", ")}`;
  return null;
}

interface Resolved {
  subj: Endpoint;
  obj: Endpoint;
}

function resolveRelation(r: KbRelation, path: string): Resolved | { err: string } {
  const subj = parseEntityId(r.subject ?? "<self>", path);
  if (!subj) return { err: `invalid entity id ${r.subject}` };
  const obj = parseEntityId(r.object, path);
  if (!obj) return { err: `invalid entity id ${r.object}` };
  return { subj, obj };
}

/** Vocabulary CURIEs an item cites: predicate, entity type, and the type of every entity-id endpoint. */
function relationCites(r: KbRelation, res: Resolved | null): string[] {
  const out = new Set<string>();
  if (CURIE_RE.test(r.predicate)) out.add(r.predicate);
  if (res) for (const e of [res.subj, res.obj]) if (e.kind === "entity") out.add(e.type);
  return [...out];
}
function entityCites(e: KbEntity, ep: Endpoint | null): string[] {
  const out = new Set<string>();
  if (CURIE_RE.test(e.type)) out.add(e.type);
  if (ep && ep.kind === "entity") out.add(ep.type);
  return [...out];
}

function vocabKnown(curies: string[], onto: Ontology, predicate?: string): boolean {
  return curies.every((c) => (c === predicate ? onto.isKnownPredicate(c) : onto.isKnownType(c)));
}

/** Truth table rows 1–8 for one relation. */
export function evaluateRelation(r: KbRelation, c: ItemCtx): Evaluated & { res: Resolved | null } {
  const resolved = resolveRelation(r, c.path);
  const res = "err" in resolved ? null : resolved;
  if (r.status === "rejected") return { state: "rejected", res };
  if (r.source !== "deterministic" && r.status === "proposed") return { state: "staged", res };
  // checks (rows 3 / 6)
  const fail = (reason: string) => ({ state: "invalid" as const, reason, res });
  if (r.source === "deterministic" && (!c.lesson || c.fmType !== "kb:Lesson")) return fail("deterministic item outside a lesson root");
  if (!CURIE_RE.test(r.predicate)) return fail(`predicate ${r.predicate} is not a CURIE`);
  if (!res) return fail((resolved as { err: string }).err);
  const t = tierCheck(r.source, r.predicate, c.onto);
  if (t) return fail(t);
  if (r.source === "deterministic") {
    const rule = lessonRule(r.predicate, res.subj, res.obj, c.lesson as "project" | "global");
    if (rule) return fail(rule);
  }
  const rc = rangeCheck(r.predicate, res.subj, res.obj, c.onto);
  if (rc) return fail(rc);
  // vocabulary (rows 4 / 5, 7 / 8)
  const curies = relationCites(r, res);
  const known = vocabKnown(curies, c.onto, r.predicate);
  return { state: known ? "emitted" : "vocabulary-blocked", res };
}

/** Truth table for one entity item (no predicate). */
export function evaluateEntity(e: KbEntity, c: ItemCtx): Evaluated & { ep: Endpoint | null } {
  const ep = parseEntityId(e.id, c.path);
  if (e.status === "rejected") return { state: "rejected", ep };
  if (e.source !== "deterministic" && e.status === "proposed") return { state: "staged", ep };
  const fail = (reason: string) => ({ state: "invalid" as const, reason, ep });
  if (e.source === "deterministic" && (!c.lesson || c.fmType !== "kb:Lesson")) return fail("deterministic item outside a lesson root");
  if (!ep || ep.kind !== "entity") return fail(`invalid entity id ${e.id}`);
  if (!CURIE_RE.test(e.type)) return fail(`entity type ${e.type} is not a CURIE`);
  if (ep.type !== e.type) return fail(`entity id ${e.id} does not match type ${e.type}`);
  const known = vocabKnown(entityCites(e, ep), c.onto);
  return { state: known ? "emitted" : "vocabulary-blocked", ep };
}

// ── per-file emission ─────────────────────────────────────────────────────────
export interface EmitInput {
  /** Source-relative path (the file node's name). */
  path: string;
  /** Whole file text (Tier-1a scan). */
  text: string;
  fm: Record<string, FmValue> | null;
  kbBlock?: KbBlockResult;
  onto: Ontology;
  prov: FileProvenance;
  diag: (line: string) => void;
}

const fileNode = (name: string) => ({ type: "file" as const, name });
const nodeOf = (e: Endpoint) => (e.kind === "file" ? fileNode(e.name) : { type: "entity" as const, name: e.name });

const key = (d: KbEdgeDecl) => `${d.srcType}\0${d.srcName}\0${d.dstType}\0${d.dstName}\0${d.rel}`;

/** The full set of kb-plane edge declarations of one file (deduplicated, deterministic order). */
export function emitKbPlane(inp: EmitInput): KbEdgeDecl[] {
  const out = new Map<string, KbEdgeDecl>();
  const add = (d: KbEdgeDecl) => out.set(key(d), d);
  const fmType = inp.fm && typeof inp.fm.type === "string" && inp.fm.type.trim() !== "" ? inp.fm.type.trim() : null;

  if (fmType !== null) add({ srcType: "file", srcName: inp.path, dstType: "entity", dstName: okfTypeEntity(fmType), rel: "kb:type" });

  // The classification needs a real-path stat; do it only when something authorization-dependent is present.
  const needsClass = !!inp.kbBlock || /See changes?:/.test(inp.text) || /[\\/]packages[\\/]/.test(inp.prov.abs) || /openspec[\\/]changes[\\/]/.test(inp.prov.abs);
  const cls = needsClass ? classifyFile(inp.prov) : NOT_AUTH;
  for (const d of tier1a(inp.path, inp.text, cls)) add(d);

  const kb = inp.kbBlock;
  if (kb && !kb.ok) {
    inp.diag(`kb index: ignored kb: block in ${inp.path}:${kb.line}: ${kb.code}`);
  } else if (kb?.ok) {
    emitBlock(kb.block, inp, cls, fmType, add);
  }
  return [...out.values()];
}

function emitBlock(block: KbAnnotationBlock, inp: EmitInput, cls: Classified, fmType: string | null, add: (d: KbEdgeDecl) => void): void {
  const c: ItemCtx = { path: inp.path, onto: inp.onto, lesson: cls.lesson, fmType };
  const reject = (line: number, reason: string) => inp.diag(`kb index: rejected kb: item in ${inp.path}:${line}: ${reason}`);
  const cite = (curies: string[]) => {
    for (const v of curies) add({ srcType: "file", srcName: inp.path, dstType: "entity", dstName: v, rel: "kb:cites" });
  };

  for (const e of block.entities) {
    const ev = evaluateEntity(e, c);
    cite(entityCites(e, ev.ep));
    if (ev.state === "invalid") reject(e.line, ev.reason ?? "invalid");
    else if (ev.state === "emitted" && ev.ep && ev.ep.kind === "entity") add({ srcType: "file", srcName: inp.path, dstType: "entity", dstName: ev.ep.name, rel: "kb:mentions" });
  }
  for (const r of block.relations) {
    if (isReserved(r.predicate)) {
      reject(r.line, `reserved predicate ${r.predicate}`);
      continue; // no row of any kind, not even kb:cites
    }
    const ev = evaluateRelation(r, c);
    cite(relationCites(r, ev.res));
    if (ev.state === "invalid") reject(r.line, ev.reason ?? "invalid");
    else if (ev.state === "emitted" && ev.res) {
      const s = nodeOf(ev.res.subj);
      const o = nodeOf(ev.res.obj);
      add({ srcType: s.type, srcName: s.name, dstType: o.type, dstName: o.name, rel: r.predicate });
    }
  }
  // Authorized lessons with an `id` join supersession across lesson files.
  if (cls.lesson && fmType === "kb:Lesson" && inp.fm && typeof inp.fm.id === "string" && inp.fm.id.trim() !== "") {
    add({ srcType: "file", srcName: inp.path, dstType: "entity", dstName: `lesson:${inp.fm.id.trim()}`, rel: "kb:identifiedAs" });
  }
}
