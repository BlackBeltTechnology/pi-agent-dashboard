// Pure, total sub-parser for the machine-managed `kb:` frontmatter block.
// Grammar: block maps, block lists (`- `) and scalars only; bounded depth / list size / bytes.
// NEVER throws: every input returns `{ ok: boolean }`. A rejected block yields NO rows.
// See change: add-kb-semantic-annotation-plane (design §10 D1).
import type { KbAnnotationBlock, KbBlockErrorCode, KbBlockResult, KbEntity, KbItemSource, KbRelation, KbSource, KbStatus } from "./types.js";

const KB_BLOCK_MAX_DEPTH = 4;
const KB_BLOCK_MAX_LIST = 500;
export const KB_BLOCK_MAX_BYTES = 65_536;

export interface ParseKbBlockInput {
  /** Raw text after `kb:` on the key line (comment-stripped). */
  rhs: string;
  /** The indented subtree lines, raw, LF-normalized (blank lines kept so offsets stay file-accurate). */
  lines: string[];
  /** 1-based FILE line of the `kb:` key line. */
  firstLine: number;
  /** True when the collector stopped at the byte cap. */
  oversize: boolean;
}

class Fail extends Error {
  readonly code: KbBlockErrorCode;
  readonly reason: string;
  readonly line: number;
  constructor(code: KbBlockErrorCode, reason: string, line: number) {
    super(reason);
    this.code = code;
    this.reason = reason;
    this.line = line;
  }
}

type Scalar = string | number | boolean | null;
type Node =
  | { kind: "scalar"; v: Scalar; line: number }
  | { kind: "map"; entries: Map<string, { v: Node; line: number }>; line: number; indent: number; lastLine: number; dashIndent?: number }
  | { kind: "list"; items: Node[]; line: number };

interface Tok {
  indent: number;
  text: string;
  dash: boolean;
  line: number;
}

const KEY_RE = /^([A-Za-z_][A-Za-z0-9_.-]*):(?:\s+(.*))?$/;

/** Strip a trailing ` # comment` from an UNQUOTED tail; a quoted value keeps through the closing quote. */
function stripTrailingComment(s: string): string {
  const t = s.trim();
  const i = t.indexOf(" #");
  return (i >= 0 ? t.slice(0, i) : t).trim();
}

function tokenize(lines: string[], firstLine: number): Tok[] {
  const out: Tok[] = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = firstLine + 1 + i;
    if (raw.trim() === "" || raw.trim().startsWith("#")) continue;
    const lead = /^[ \t]*/.exec(raw)?.[0] ?? "";
    if (lead.includes("\t")) throw new Fail("tab-indentation", "tab in indentation", line);
    let indent = lead.length;
    let rest = raw.slice(indent);
    // `- item` / `-`: split the dash from its inline content (content is a virtual line at its own column).
    while (rest === "-" || rest.startsWith("- ")) {
      out.push({ indent, text: "", dash: true, line });
      const after = rest.slice(1);
      const ws = /^ */.exec(after)?.[0].length ?? 0;
      rest = after.slice(ws);
      indent += 1 + ws;
      if (rest === "" || rest.startsWith("#")) {
        rest = "";
        break;
      }
    }
    if (rest !== "") out.push({ indent, text: rest.trimEnd(), dash: false, line });
  }
  return out;
}

function parseScalar(raw: string, line: number): Scalar {
  const s = raw.trim();
  if (s.startsWith("{") || s.startsWith("[")) throw new Fail("flow-collection", "flow collections are not supported", line);
  if (s.startsWith('"')) {
    let out = "";
    let i = 1;
    for (; i < s.length; i++) {
      const c = s[i];
      if (c === "\\" && (s[i + 1] === '"' || s[i + 1] === "\\")) {
        out += s[i + 1];
        i++;
      } else if (c === '"') break;
      else out += c;
    }
    if (i >= s.length) throw new Fail("syntax", "unterminated double quote", line);
    const tail = s.slice(i + 1).trim();
    if (tail !== "" && !tail.startsWith("#")) throw new Fail("syntax", "unexpected text after quoted scalar", line);
    return out;
  }
  if (s.startsWith("'")) {
    let out = "";
    let i = 1;
    for (; i < s.length; i++) {
      if (s[i] === "'") {
        if (s[i + 1] === "'") {
          out += "'";
          i++;
        } else break;
      } else out += s[i];
    }
    if (i >= s.length) throw new Fail("syntax", "unterminated single quote", line);
    const tail = s.slice(i + 1).trim();
    if (tail !== "" && !tail.startsWith("#")) throw new Fail("syntax", "unexpected text after quoted scalar", line);
    return out;
  }
  if (s === "|" || s === ">" || s.startsWith("|") || s.startsWith(">")) throw new Fail("syntax", "block scalars are not supported", line);
  const v = stripTrailingComment(s);
  if (v === "true") return true;
  if (v === "false") return false;
  if (v === "null" || v === "~") return null;
  if (/^-?\d+$/.test(v) || /^-?\d+\.\d+$/.test(v)) {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return v;
}

function parseBlock(toks: Tok[], pos: { i: number }, indent: number, depth: number): Node {
  const first = toks[pos.i];
  if (depth > KB_BLOCK_MAX_DEPTH) throw new Fail("depth", `nesting deeper than ${KB_BLOCK_MAX_DEPTH} levels`, first.line);
  if (first.dash) return parseList(toks, pos, indent, depth);
  return parseMap(toks, pos, indent, depth);
}

function parseList(toks: Tok[], pos: { i: number }, indent: number, depth: number): Node {
  const line = toks[pos.i].line;
  const items: Node[] = [];
  while (pos.i < toks.length && toks[pos.i].dash && toks[pos.i].indent === indent) {
    const dash = toks[pos.i];
    if (items.length >= KB_BLOCK_MAX_LIST) throw new Fail("list-size", `more than ${KB_BLOCK_MAX_LIST} list items`, dash.line);
    pos.i++;
    const next = toks[pos.i];
    if (next && next.indent > indent) {
      // inline content of the item (same line, virtual column) or an indented continuation
      const item = parseItem(toks, pos, next.indent, depth + 1, dash.line);
      if (item.kind === "map") item.dashIndent = indent;
      items.push(item);
    } else items.push({ kind: "scalar", v: null, line: dash.line });
  }
  return { kind: "list", items, line };
}

/** A list item: a map (or nested list) at `indent`, or a single scalar line. */
function parseItem(toks: Tok[], pos: { i: number }, indent: number, depth: number, dashLine: number): Node {
  const t = toks[pos.i];
  if (!t.dash && !KEY_RE.test(t.text)) {
    // plain scalar item
    pos.i++;
    return { kind: "scalar", v: parseScalar(t.text, t.line), line: dashLine };
  }
  const node = parseBlock(toks, pos, indent, depth);
  node.line = dashLine;
  return node;
}

function parseMap(toks: Tok[], pos: { i: number }, indent: number, depth: number): Node {
  const line = toks[pos.i].line;
  const entries = new Map<string, { v: Node; line: number }>();
  while (pos.i < toks.length && !toks[pos.i].dash && toks[pos.i].indent === indent) {
    const t = toks[pos.i];
    const m = KEY_RE.exec(t.text);
    if (!m) {
      if (t.text.startsWith("{") || t.text.startsWith("[")) throw new Fail("flow-collection", "flow collections are not supported", t.line);
      throw new Fail("syntax", `cannot parse line: ${t.text.slice(0, 60)}`, t.line);
    }
    const key = m[1];
    if (entries.has(key)) throw new Fail("duplicate-key", `key "${key}" repeated`, t.line);
    const rest = (m[2] ?? "").trim();
    pos.i++;
    const next = toks[pos.i];
    let v: Node;
    if (rest === "" || rest.startsWith("#")) {
      if (next && next.indent > indent) v = parseBlock(toks, pos, next.indent, depth + 1);
      else if (next && next.dash && next.indent === indent) v = parseBlock(toks, pos, indent, depth + 1); // list at the key's own column
      else v = { kind: "scalar", v: null, line: t.line };
    } else {
      v = { kind: "scalar", v: parseScalar(rest, t.line), line: t.line };
    }
    entries.set(key, { v, line: t.line });
  }
  const bad = toks[pos.i];
  if (bad && bad.indent > indent) throw new Fail("syntax", "unexpected indentation", bad.line);
  return { kind: "map", entries, line, indent, lastLine: toks[pos.i - 1].line };
}

// ── typed schema ─────────────────────────────────────────────────────────────
const STATUSES = new Set(["proposed", "approved", "rejected"]);
const SOURCES = new Set(["llm", "human", "deterministic"]);

const schemaFail = (reason: string, line: number): never => {
  throw new Fail("schema", reason, line);
};

function asMap(n: Node, what: string): Extract<Node, { kind: "map" }> {
  return n.kind === "map" ? n : schemaFail(`${what} must be a map`, n.line);
}
function str(e: { v: Node; line: number }, key: string): string {
  return e.v.kind === "scalar" && typeof e.v.v === "string" && e.v.v !== "" ? e.v.v : schemaFail(`${key} must be a non-empty string`, e.line);
}
function optBool(e: { v: Node; line: number }, key: string): boolean {
  return e.v.kind === "scalar" && typeof e.v.v === "boolean" ? e.v.v : schemaFail(`${key} must be a boolean`, e.line);
}
function conf(e: { v: Node; line: number }): number {
  return e.v.kind === "scalar" && typeof e.v.v === "number" && e.v.v >= 0 && e.v.v <= 1 ? e.v.v : schemaFail("confidence must be a number in [0,1]", e.line);
}
function status(e: { v: Node; line: number }): KbStatus {
  return e.v.kind === "scalar" && typeof e.v.v === "string" && STATUSES.has(e.v.v) ? (e.v.v as KbStatus) : schemaFail("status must be proposed | approved | rejected", e.line);
}
function source(e: { v: Node; line: number }): KbSource {
  return e.v.kind === "scalar" && typeof e.v.v === "string" && SOURCES.has(e.v.v) ? (e.v.v as KbSource) : schemaFail("source must be llm | human | deterministic", e.line);
}

/** The item's source span (raw lines are attached by `parseKbBlock`, which holds the subtree lines). */
function srcOf(m: Extract<Node, { kind: "map" }>): KbItemSource | undefined {
  return m.dashIndent === undefined ? undefined : { first: m.line, last: m.lastLine, dashIndent: m.dashIndent, keyIndent: m.indent, raw: [] };
}

function buildEntity(n: Node): KbEntity {
  const m = asMap(n, "entity");
  const out: Partial<KbEntity> = { line: m.line };
  const src = srcOf(m);
  if (src) out.src = src;
  const sl = m.entries.get("status")?.line;
  if (sl !== undefined) out.statusLine = sl;
  for (const [k, e] of m.entries) {
    if (k === "id") out.id = str(e, k);
    else if (k === "type") out.type = str(e, k);
    else if (k === "label") out.label = str(e, k);
    else if (k === "status") out.status = status(e);
    else if (k === "confidence") out.confidence = conf(e);
    else if (k === "source") out.source = source(e);
    else if (k === "pinned") out.pinned = optBool(e, k);
    else if (k === "primary") out.primary = optBool(e, k);
    else schemaFail(`unknown entity field "${k}"`, e.line);
  }
  if (!out.id) schemaFail("entity needs an id", m.line);
  if (!out.type) schemaFail("entity needs a type", m.line);
  return { ...out, id: out.id as string, type: out.type as string, status: out.status ?? "proposed", source: out.source ?? "human", line: m.line };
}

function buildRelation(n: Node): KbRelation {
  const m = asMap(n, "relation");
  const out: Partial<KbRelation> = { line: m.line };
  const src = srcOf(m);
  if (src) out.src = src;
  const sl = m.entries.get("status")?.line;
  if (sl !== undefined) out.statusLine = sl;
  for (const [k, e] of m.entries) {
    if (k === "subject") out.subject = str(e, k);
    else if (k === "predicate") out.predicate = str(e, k);
    else if (k === "object") out.object = str(e, k);
    else if (k === "status") out.status = status(e);
    else if (k === "confidence") out.confidence = conf(e);
    else if (k === "source") out.source = source(e);
    else if (k === "pinned") out.pinned = optBool(e, k);
    else schemaFail(`unknown relation field "${k}"`, e.line);
  }
  if (!out.predicate) schemaFail("relation needs a predicate", m.line);
  if (!out.object) schemaFail("relation needs an object", m.line);
  return { ...out, predicate: out.predicate as string, object: out.object as string, status: out.status ?? "proposed", source: out.source ?? "human", line: m.line };
}

function plain(n: Node): unknown {
  if (n.kind === "scalar") return n.v;
  if (n.kind === "list") return n.items.map(plain);
  const o: Record<string, unknown> = {};
  for (const [k, e] of n.entries) o[k] = plain(e.v);
  return o;
}

function buildBlock(root: Node): KbAnnotationBlock {
  const m = asMap(root, "kb block");
  const block: KbAnnotationBlock = { entities: [], relations: [] };
  for (const [k, e] of m.entries) {
    if (k === "annotator") {
      const a = asMap(e.v, "annotator");
      block.annotator = plain(a) as KbAnnotationBlock["annotator"];
    } else if (k === "entities" || k === "relations") {
      if (e.v.kind === "scalar" && e.v.v === null) continue; // `entities:` with nothing under it
      if (e.v.kind !== "list") schemaFail(`${k} must be a list`, e.line);
      const items = (e.v as Extract<Node, { kind: "list" }>).items;
      if (k === "entities") block.entities = items.map(buildEntity);
      else block.relations = items.map(buildRelation);
    } else schemaFail(`unknown kb field "${k}"`, e.line);
  }
  return block;
}

/** Parse one `kb:` block. Pure and total — never throws. */
export function parseKbBlock(input: ParseKbBlockInput): KbBlockResult {
  try {
    const { rhs, lines, firstLine, oversize } = input;
    if (oversize) throw new Fail("byte-size", `subtree exceeds ${KB_BLOCK_MAX_BYTES} bytes`, firstLine);
    if (stripTrailingComment(rhs ?? "") !== "") throw new Fail("inline-value", "kb: must be a block, not an inline value", firstLine);
    let bytes = 0;
    for (const l of lines) bytes += Buffer.byteLength(l, "utf8") + 1;
    if (bytes - 1 > KB_BLOCK_MAX_BYTES) throw new Fail("byte-size", `subtree exceeds ${KB_BLOCK_MAX_BYTES} bytes`, firstLine);
    const toks = tokenize(lines, firstLine);
    if (toks.length === 0) return { ok: true, block: { entities: [], relations: [] } };
    const pos = { i: 0 };
    const root = parseBlock(toks, pos, toks[0].indent, 1);
    if (pos.i < toks.length) throw new Fail("syntax", "unexpected trailing content", toks[pos.i].line);
    const block = buildBlock(root);
    for (const it of [...block.entities, ...block.relations]) if (it.src) it.src.raw = lines.slice(it.src.first - firstLine - 1, it.src.last - firstLine);
    return { ok: true, block };
  } catch (e) {
    if (e instanceof Fail) return { ok: false, code: e.code, reason: e.reason, line: e.line };
    return { ok: false, code: "syntax", reason: "unparsable block", line: input?.firstLine ?? 1 };
  }
}
