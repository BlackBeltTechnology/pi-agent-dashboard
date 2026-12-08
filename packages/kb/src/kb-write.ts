// Byte-preserving frontmatter writers for the annotation plane: serialize a `kb:` block, replace ONLY its
// subtree lines (inserting before the closing fence when absent), flip review `status:` lines, and add an
// absent top-level `type`. Every other byte — including CRLF/LF line endings and a BOM — is preserved.
// Pure string functions; no I/O. See change: add-kb-semantic-annotation-plane (design §4, §9.4, §10 D5).
import type { KbAnnotationBlock, KbEntity, KbItemSource, KbRelation } from "./types.js";

const q = (s: string): string => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** Columns of one list: its `-` and its item keys. */
interface Cols {
  dash: number;
  key: number;
}

/** Items of a list are written at ONE dash column (block-list syntax). A retained parsed item fixes it, so retained
 *  items keep every byte (design §4 "preserved verbatim") and generated items adopt its columns; otherwise the
 *  canonical 4 / 6. All retained items of a list share their column: they were parsed from that same list. */
function colsOf(items: ReadonlyArray<KbEntity | KbRelation>): Cols {
  const kept = items.find((it) => it.src?.raw.length);
  return kept?.src ? { dash: kept.src.dashIndent, key: kept.src.keyIndent } : { dash: 4, key: 6 };
}

/** One subtree line; `origin` = the 1-based FILE line a retained item's line came from (its terminator is kept). */
interface Line {
  text: string;
  origin?: number;
}

function itemLines(kind: "entity" | "relation", it: KbEntity | KbRelation, c: Cols): Line[] {
  const src = it.src;
  if (src?.raw.length) return src.raw.map((text, i) => ({ text, origin: src.first + i })); // retained: byte-for-byte
  const pairs: Array<[string, string]> = [];
  if (kind === "entity") {
    const e = it as KbEntity;
    pairs.push(["id", q(e.id)], ["type", q(e.type)]);
    if (e.label !== undefined) pairs.push(["label", q(e.label)]);
  } else {
    const r = it as KbRelation;
    if (r.subject !== undefined) pairs.push(["subject", q(r.subject)]);
    pairs.push(["predicate", q(r.predicate)], ["object", q(r.object)]);
  }
  pairs.push(["status", it.status]);
  if (it.confidence !== undefined) pairs.push(["confidence", String(it.confidence)]);
  pairs.push(["source", it.source]);
  if (it.pinned !== undefined) pairs.push(["pinned", String(it.pinned)]);
  if (kind === "entity" && (it as KbEntity).primary !== undefined) pairs.push(["primary", String((it as KbEntity).primary)]);
  const first = `${" ".repeat(c.dash)}- `;
  const rest = " ".repeat(Math.max(c.key, first.length));
  return pairs.map(([k, v], i) => ({ text: `${i === 0 ? first.padEnd(Math.max(c.key, first.length)) : rest}${k}: ${v}` }));
}

/** Block-style `kb:` subtree (WITHOUT the `kb:` key line), terminator-free lines. Top-level keys sit at column 2,
 *  or lower when a retained list's dash column is lower (a list may not sit left of its key). */
function serializeKbSubtree(block: KbAnnotationBlock): string[] {
  return subtreeLines(block).map((l) => l.text);
}

function subtreeLines(block: KbAnnotationBlock): Line[] {
  const out: Line[] = [];
  const ec = colsOf(block.entities);
  const rc = colsOf(block.relations);
  const k = Math.min(2, block.entities.length ? ec.dash : 2, block.relations.length ? rc.dash : 2);
  const pad = " ".repeat(k);
  const a = block.annotator;
  if (a) {
    out.push({ text: `${pad}annotator:` });
    for (const key of ["model", "ontologyVersion", "contentHash", "annotatedAt"] as const) if (typeof a[key] === "string") out.push({ text: `${pad}  ${key}: ${q(a[key] as string)}` });
  }
  if (block.entities.length) {
    out.push({ text: `${pad}entities:` });
    for (const e of block.entities) out.push(...itemLines("entity", e, ec));
  }
  if (block.relations.length) {
    out.push({ text: `${pad}relations:` });
    for (const r of block.relations) out.push(...itemLines("relation", r, rc));
  }
  return out;
}

interface Split {
  bom: string;
  /** Dominant terminator (the first one found), used for inserted lines. */
  eol: string;
  lines: string[];
  /** Each line's own terminator (`""` for the last), so mixed CRLF / LF / CR files keep every byte and line
   *  numbers agree with the parser's (it counts `\r\n`, `\r` and `\n` alike). */
  eols: string[];
  /** index of the opening `---` (0) and the closing `---`, or -1 when there is no frontmatter block. */
  end: number;
}
function split(raw: string): Split {
  const bom = raw.startsWith("\uFEFF") ? "\uFEFF" : "";
  const t = raw.slice(bom.length);
  const lines: string[] = [];
  const eols: string[] = [];
  const re = /\r\n|\r|\n/g;
  let at = 0;
  for (let m = re.exec(t); m; m = re.exec(t)) {
    lines.push(t.slice(at, m.index));
    eols.push(m[0]);
    at = m.index + m[0].length;
  }
  lines.push(t.slice(at));
  eols.push("");
  const eol = eols.find((e) => e !== "") ?? "\n";
  let end = -1;
  if (lines[0] === "---") for (let i = 1; i < lines.length; i++) if (lines[i] === "---") { end = i; break; }
  return { bom, eol, lines, eols, end };
}
const join = (s: Split): string => s.bom + s.lines.map((l, i) => l + s.eols[i]).join("");
/** Replace `del` lines at `at` by `add` (new lines get the dominant terminator; a line keeps its own). */
function splice(s: Split, at: number, del: number, add: string[]): void {
  s.lines.splice(at, del, ...add);
  s.eols.splice(at, del, ...add.map(() => s.eol));
}
const isIndented = (l: string) => /^\s/.test(l);

/** `[start, endExclusive)` of the top-level `kb:` key + its subtree (trailing blank lines excluded), or null. */
function kbRange(s: Split): [number, number] | null {
  for (let i = 1; i < s.end; i++) {
    if (!/^kb:/.test(s.lines[i])) continue;
    let j = i + 1;
    let last = i;
    while (j < s.end && (isIndented(s.lines[j]) || s.lines[j].trim() === "")) {
      if (s.lines[j].trim() !== "") last = j;
      j++;
    }
    return [i, last + 1];
  }
  return null;
}

/** Rewrite `raw`'s `kb:` block with `block` (the annotator's writer). Like `replaceKbSubtree`, but a retained parsed
 *  item's lines keep their ORIGINAL terminators too (mixed-EOL files), so protected items stay byte-for-byte. */
export function rewriteKbBlock(raw: string, block: KbAnnotationBlock): string {
  const s = split(raw);
  if (s.end === -1) return replaceKbSubtree(raw, serializeKbSubtree(block));
  const r = kbRange(s);
  const lines = subtreeLines(block);
  const at = r ? r[0] : s.end;
  const keyEol = r ? s.eols[r[0]] : s.eol;
  const eols = [keyEol, ...lines.map((l) => (l.origin !== undefined ? (s.eols[l.origin - 1] ?? s.eol) : s.eol))];
  s.lines.splice(at, r ? r[1] - r[0] : 0, "kb:", ...lines.map((l) => l.text));
  s.eols.splice(at, r ? r[1] - r[0] : 0, ...eols);
  return join(s);
}

/** Replace (or insert before the closing fence) the `kb:` subtree with `subtree` lines. A file without
 *  frontmatter gains a minimal block at the top. */
function replaceKbSubtree(raw: string, subtree: string[]): string {
  const s = split(raw);
  if (s.end === -1) return `${s.bom}---${s.eol}kb:${s.eol}${subtree.join(s.eol)}${s.eol}---${s.eol}${raw.slice(s.bom.length)}`;
  const r = kbRange(s);
  const block = ["kb:", ...subtree];
  if (r) splice(s, r[0], r[1] - r[0], block);
  else splice(s, s.end, 0, block);
  return join(s);
}

/** One `proposed` item to review: its explicit `status:` line, or (status omitted ⇒ implicit `proposed`) its span. */
export interface StatusTarget {
  statusLine?: number;
  src?: Pick<KbItemSource, "last" | "keyIndent">;
}

/** Flip each target from `proposed` to `to`: rewrite an explicit `status:` value in place (quoted or not, quote
 *  style and trailing comment kept) or insert `status: <to>` after an item whose status was implicit. Returns the
 *  new text and the count flipped. Edits run bottom-up, so an insertion never shifts a later target's line. */
export function setItemStatuses(raw: string, targets: StatusTarget[], to: "approved" | "rejected"): { text: string; n: number } {
  const s = split(raw);
  let n = 0;
  const at = (t: StatusTarget) => t.statusLine ?? (t.src ? t.src.last + 0.5 : -1);
  for (const t of [...targets].sort((a, b) => at(b) - at(a))) {
    if (t.statusLine !== undefined) {
      const i = t.statusLine - 1;
      const m = /^(\s*(?:-\s+)?status:\s*)(["']?)proposed\2(\s*(?:#.*)?)$/.exec(s.lines[i] ?? "");
      if (m) {
        s.lines[i] = `${m[1]}${m[2]}${to}${m[2]}${m[3]}`;
        n++;
      }
    } else if (t.src && t.src.last >= 1 && t.src.last <= s.end) {
      splice(s, t.src.last, 0, [`${" ".repeat(t.src.keyIndent)}status: ${to}`]);
      n++;
    }
  }
  return { text: join(s), n };
}

/** Add `type: <value>` as a top-level key (before `kb:` when present, else before the closing fence). No-op when
 *  a top-level `type` key exists or there is no frontmatter. */
export function addTopLevelType(raw: string, value: string): { text: string; added: boolean } {
  const s = split(raw);
  if (s.end === -1) return { text: raw, added: false };
  for (let i = 1; i < s.end; i++) if (/^type:/.test(s.lines[i])) return { text: raw, added: false };
  const r = kbRange(s);
  splice(s, r ? r[0] : s.end, 0, [`type: ${value}`]);
  return { text: join(s), added: true };
}
