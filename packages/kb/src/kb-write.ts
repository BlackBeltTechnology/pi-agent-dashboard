// Byte-preserving frontmatter writers for the annotation plane: serialize a `kb:` block, replace ONLY its
// subtree lines (inserting before the closing fence when absent), flip review `status:` lines, and add an
// absent top-level `type`. Every other byte — including CRLF/LF line endings and a BOM — is preserved.
// Pure string functions; no I/O. See change: add-kb-semantic-annotation-plane (design §4, §9.4, §10 D5).
import type { KbAnnotationBlock, KbEntity, KbItemSource, KbRelation } from "./types.js";

const q = (s: string): string => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** Column of a list item's `-` in the canonical subtree. */
const DASH_COL = 4;

/** A parsed item's own source lines, shifted so its dash sits at `DASH_COL` (comments/quoting/order kept). */
function verbatimLines(src: KbItemSource): string[] {
  const d = DASH_COL - src.dashIndent;
  return src.raw.map((l) => {
    if (d >= 0 || l.trim() === "") return d > 0 && l.trim() !== "" ? " ".repeat(d) + l : l;
    const lead = /^ */.exec(l)?.[0].length ?? 0;
    return l.slice(Math.min(lead, -d));
  });
}

function itemLines(kind: "entity" | "relation", it: KbEntity | KbRelation): string[] {
  if (it.src?.raw.length) return verbatimLines(it.src); // a retained parsed item stays byte-for-byte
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
  return pairs.map(([k, v], i) => `${i === 0 ? "    - " : "      "}${k}: ${v}`);
}

/** Canonical block-style `kb:` subtree (WITHOUT the `kb:` key line), LF-free lines. */
export function serializeKbSubtree(block: KbAnnotationBlock): string[] {
  const out: string[] = [];
  const a = block.annotator;
  if (a) {
    out.push("  annotator:");
    for (const k of ["model", "ontologyVersion", "contentHash", "annotatedAt"] as const) if (typeof a[k] === "string") out.push(`    ${k}: ${q(a[k] as string)}`);
  }
  if (block.entities.length) {
    out.push("  entities:");
    for (const e of block.entities) out.push(...itemLines("entity", e));
  }
  if (block.relations.length) {
    out.push("  relations:");
    for (const r of block.relations) out.push(...itemLines("relation", r));
  }
  return out;
}

interface Split {
  bom: string;
  eol: string;
  lines: string[];
  /** index of the opening `---` (0) and the closing `---`, or -1 when there is no frontmatter block. */
  end: number;
}
function split(raw: string): Split {
  const bom = raw.startsWith("\uFEFF") ? "\uFEFF" : "";
  const t = raw.slice(bom.length);
  const eol = t.includes("\r\n") ? "\r\n" : t.includes("\n") ? "\n" : t.includes("\r") ? "\r" : "\n";
  const lines = t.split(eol);
  let end = -1;
  if (lines[0] === "---") for (let i = 1; i < lines.length; i++) if (lines[i] === "---") { end = i; break; }
  return { bom, eol, lines, end };
}
const join = (s: Split): string => s.bom + s.lines.join(s.eol);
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

/** Replace (or insert before the closing fence) the `kb:` subtree with `subtree` lines. A file without
 *  frontmatter gains a minimal block at the top. */
export function replaceKbSubtree(raw: string, subtree: string[]): string {
  const s = split(raw);
  if (s.end === -1) return `${s.bom}---${s.eol}kb:${s.eol}${subtree.join(s.eol)}${s.eol}---${s.eol}${s.lines.join(s.eol)}`;
  const r = kbRange(s);
  const block = ["kb:", ...subtree];
  if (r) s.lines.splice(r[0], r[1] - r[0], ...block);
  else s.lines.splice(s.end, 0, ...block);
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
      s.lines.splice(t.src.last, 0, `${" ".repeat(t.src.keyIndent)}status: ${to}`);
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
  s.lines.splice(r ? r[0] : s.end, 0, `type: ${value}`);
  return { text: join(s), added: true };
}
