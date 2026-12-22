/**
 * The kb-safe frontmatter profile (spec "kb-safe frontmatter"): flat keys, one line per scalar, inline or block lists.
 *
 * Read line by line, not with a YAML library: inside the profile a line has one meaning, the same for kb's subset
 * parser and YAML 1.2 core, and everything outside it is an error. So nothing is ever expanded or evaluated, and the
 * cost is linear in the input. `yaml.test.ts` cross-checks the result against the `yaml` package.
 */
import { nfc, trimSpaces, trimWhere } from "./helpers.js";
import { type Diagnostic, diag } from "./rules.js";
import { splitDocument, toLf } from "./text.js";

export type FmScalar = string | number | boolean | null;
export type FmValue = FmScalar | FmScalar[];
export type Frontmatter = Record<string, FmValue>;

/** How a value was written, for the rules that depend on spelling. */
export interface FmEntry {
  key: string;
  line: number;
  value: FmValue;
  /** Double-quoted scalar, or every list item double-quoted. */
  quoted: boolean;
  /** An integer written with a sign on zero, or a number with a fraction. */
  nonCanonicalInteger: boolean;
  /** The value sits on the key line, so no `  - item` line may follow. */
  scalar: boolean;
  /** The value already has a diagnostic; later checks skip it. */
  bad: boolean;
}

export interface ParsedFrontmatter {
  /** `undefined` when there is no readable block. Integers above 2^53 − 1 keep a value above that maximum. */
  data?: Frontmatter;
  entries: FmEntry[];
  body: string;
  /** 1-based file line of the first body line. */
  bodyLine: number;
  diagnostics: Diagnostic[];
}

export const MAX_FRONTMATTER_BYTES = 64 * 1024;

const KEY_LINE = /^([a-z_][a-z0-9_]*):(.*)$/;
const LOOSE_KEY_LINE = /^([^\s:#"'[\]{}-][^\s:]*):(?: (.*))?$/;
const ITEM_LINE = /^ {2}- (.*)$/;
const NUMBER = /^-?\d+(?:\.\d+)?$/;
const INDICATOR_START = /^[-?:,[\]{}&*!|>'"%@`#]/;
const FLOW_CHAR = /[,#"'[\]{}]/;
/** Characters no frontmatter value may hold; a tab is a Cc character. */
const FORBIDDEN_CHAR = /["\\\p{Cc}\p{Zl}\p{Zp}]/u;
const CONTROL = /[\p{Cc}\p{Zl}\p{Zp}]/u;
/** Plain scalars YAML 1.2 core resolves to null, bool, int or float. */
const CORE_NON_STRING =
  /^(?:~|null|Null|NULL|true|True|TRUE|false|False|FALSE|[-+]?\d+|0o[0-7]+|0x[0-9a-fA-F]+|[-+]?(?:\.\d+|\d+(?:\.\d*)?)(?:[eE][-+]?\d+)?|[-+]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN))$/;
const YAML_1_1_BOOLEAN = /^(?:yes|no|on|off|y|n)$/i;

interface Scalar {
  value: FmScalar;
  quoted: boolean;
  nonCanonicalInteger: boolean;
  problem?: { rule: "yaml-profile" | "schema-value"; message: string };
}

const profile = (message: string): Scalar => ({
  value: null,
  quoted: false,
  nonCanonicalInteger: false,
  problem: { rule: "yaml-profile", message },
});

function parseScalar(raw: string): Scalar {
  if (raw !== raw.trim()) return profile("has whitespace at its edge");
  if (raw.startsWith('"')) {
    const inner = raw.slice(1, -1);
    if (raw.length < 2 || !raw.endsWith('"') || /["\\]/.test(inner)) {
      return profile('is no double-quoted scalar without " and \\ inside');
    }
    if (inner !== inner.trim()) return profile("has whitespace at its edge");
    return { value: inner, quoted: true, nonCanonicalInteger: false };
  }
  if (NUMBER.test(raw)) {
    return { value: Number(raw), quoted: false, nonCanonicalInteger: raw.includes(".") || /^-0+$/.test(raw) };
  }
  if (raw === "true" || raw === "false") return { value: raw === "true", quoted: false, nonCanonicalInteger: false };
  if (CORE_NON_STRING.test(raw)) {
    return {
      ...profile(""),
      problem: {
        rule: "schema-value",
        message: `is the plain scalar ${raw}, which YAML 1.2 reads as null, a bool or a number; leave it empty, write a plain decimal or quote it`,
      },
    };
  }
  if (INDICATOR_START.test(raw)) return profile(`begins with ${raw[0]}; double-quote it`);
  if (raw.includes(": ") || raw.endsWith(":")) return profile("holds a `: ` or ends with `:`; double-quote it");
  if (raw.includes(" #")) return profile("holds ` #`, which starts a comment; double-quote it");
  if (/["\\]/.test(raw)) return profile('holds " or \\');
  return { value: raw, quoted: false, nonCanonicalInteger: false };
}

function parseItem(raw: string, inline: boolean): Scalar {
  const item = parseScalar(raw);
  if (item.problem) return item;
  if (typeof item.value !== "string") return item;
  if (item.value === "") return profile("has an empty list item");
  if (/^['"]|['"]$/.test(item.value)) return profile("has a list item with a quote at its edge");
  if (inline && FLOW_CHAR.test(item.value)) {
    return profile("has an inline list item holding one of , # \" ' [ ] { }; write a block list");
  }
  return item;
}

/** Parse the frontmatter of a Markdown file. Never throws. `file` only labels the diagnostics. */
export function parseFrontmatter(text: string, file = ""): ParsedFrontmatter {
  const doc = splitDocument(toLf(text));
  const base = { entries: [], body: doc.body, bodyLine: doc.bodyLine };
  if (doc.frontmatter === undefined) {
    const d = doc.unclosed
      ? diag("frontmatter-parse", file, "the frontmatter block has no closing `---` line", { line: 1 })
      : diag("frontmatter-missing", file, "the file does not start with a `---` frontmatter block", { line: 1 });
    return { ...base, diagnostics: [d] };
  }
  const bytes = Buffer.byteLength(doc.frontmatter);
  if (bytes > MAX_FRONTMATTER_BYTES) {
    const message = `the frontmatter holds ${bytes} bytes, more than ${MAX_FRONTMATTER_BYTES}`;
    return { ...base, diagnostics: [diag("size-limit", file, message, { line: 1 })] };
  }
  return { ...base, ...parseBlock(doc.frontmatter, file) };
}

function parseBlock(block: string, file: string): Pick<ParsedFrontmatter, "data" | "entries" | "diagnostics"> {
  const diagnostics: Diagnostic[] = [];
  const entries: FmEntry[] = [];
  const seen = new Set<string>();
  const lines = block.split("\n");
  lines.pop();
  let current: FmEntry | undefined;

  const fail = (rule: "yaml-profile" | "schema-value", line: number, message: string, entry?: FmEntry): void => {
    if (entry) entry.bad = true;
    diagnostics.push(diag(rule, file, message, { line }));
  };

  lines.forEach((text, index) => {
    const line = index + 2;
    const item = ITEM_LINE.exec(text);
    if (CONTROL.test(text)) {
      const key = KEY_LINE.exec(text)?.[1];
      current = key ? addEntry(key, line) : current;
      fail("yaml-profile", line, `${key ? `\`${key}\`` : "the line"} holds a tab or control character`, current);
      return;
    }
    if (item && current && !current.scalar) {
      const parsed = parseItem(item[1], false);
      if (!Array.isArray(current.value)) {
        current.value = [];
        current.quoted = true;
      }
      if (parsed.problem) fail(parsed.problem.rule, line, `\`${current.key}\` ${parsed.problem.message}`, current);
      else (current.value as FmScalar[]).push(parsed.value);
      current.quoted &&= parsed.quoted;
      return;
    }
    const m = KEY_LINE.exec(text);
    if (!m) {
      const loose = LOOSE_KEY_LINE.exec(text);
      current = loose ? addEntry(loose[1], line) : current;
      const what = loose ? `the key \`${loose[1]}\` does not match` : "the line is neither a list item (`  - x`) nor";
      fail("yaml-profile", line, `${what} \`key: value\` at column 0`, current);
      return;
    }
    current = addEntry(m[1], line);
    if (!current) return;
    parseValue(current, m[2], line);
  });

  /** Register a key; a repeated one is reported and swallows its value. */
  function addEntry(key: string, line: number): FmEntry | undefined {
    if (seen.has(key)) {
      diagnostics.push(diag("frontmatter-parse", file, `the key \`${key}\` is repeated`, { line }));
      return { key, line, value: null, quoted: false, nonCanonicalInteger: false, scalar: false, bad: true };
    }
    seen.add(key);
    const entry: FmEntry = { key, line, value: null, quoted: false, nonCanonicalInteger: false, scalar: false, bad: false };
    entries.push(entry);
    return entry;
  }

  function parseValue(entry: FmEntry, rest: string, line: number): void {
    if (rest === "" || rest === " ") return;
    entry.scalar = true;
    if (!rest.startsWith(" ")) return fail("yaml-profile", line, `\`${entry.key}:\` needs a space before its value`, entry);
    const raw = rest.slice(1);
    if (!raw.startsWith("[")) {
      const scalar = parseScalar(raw);
      if (scalar.problem) return fail(scalar.problem.rule, line, `\`${entry.key}\` ${scalar.problem.message}`, entry);
      entry.value = scalar.value;
      entry.quoted = scalar.quoted;
      entry.nonCanonicalInteger = scalar.nonCanonicalInteger;
      return;
    }
    if (!raw.endsWith("]")) return fail("yaml-profile", line, `\`${entry.key}\` is no inline list on one line`, entry);
    const inner = raw.slice(1, -1);
    entry.value = [];
    entry.quoted = true;
    if (inner === "") return;
    for (const part of inner.split(",")) {
      const item = parseItem(trimSpaces(part), true);
      if (item.problem) return fail(item.problem.rule, line, `\`${entry.key}\` ${item.problem.message}`, entry);
      entry.value.push(item.value);
      entry.quoted &&= item.quoted;
    }
  }

  const data: Frontmatter = Object.fromEntries(entries.map((e) => [e.key, e.value]));
  return { data, entries, diagnostics };
}

/** The normalisation every frontmatter string goes through before it is written (spec "Emitter fallback …"). */
export function normalizeString(value: string): string {
  return value.replaceAll('"', "'").replaceAll("\\", "/").replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ").trim();
}

/** As `normalizeString`, for a list item: edge `'` go too. An empty result means "drop the item". */
export function normalizeItem(value: string): string {
  return trimWhere(normalizeString(value), (c) => c === "'" || c.trim() === "");
}

export function normalizeList(values: readonly string[]): string[] {
  return values.map(normalizeItem).filter((v) => v !== "");
}

/** NFC + emitter normalisation: the form in which derived values and people names are compared. */
export const comparable = (s: string): string => normalizeString(nfc(s));

function emitString(value: string, forceQuotes: boolean): string {
  const quote =
    forceQuotes ||
    CORE_NON_STRING.test(value) ||
    YAML_1_1_BOOLEAN.test(value) ||
    INDICATOR_START.test(value) ||
    value.includes(": ") ||
    value.endsWith(":") ||
    value.includes(" #");
  return quote ? `"${value}"` : value;
}

function emitValue(key: string, value: FmValue): string {
  if (Array.isArray(value)) {
    const items = value.map((v) => (typeof v === "string" ? normalizeItem(v) : v)).filter((v) => v !== "" && v !== null);
    const written = items.map((v) => (typeof v === "string" ? emitString(v, key === "tags") : String(v)));
    if (items.some((v) => typeof v === "string" && FLOW_CHAR.test(v))) {
      return `${key}:\n${written.map((v) => `  - ${v}\n`).join("")}`;
    }
    return `${key}: [${written.join(", ")}]\n`;
  }
  if (typeof value === "string") {
    const v = normalizeString(value);
    return v === "" ? `${key}:\n` : `${key}: ${emitString(v, false)}\n`;
  }
  return value === null ? `${key}:\n` : `${key}: ${value}\n`;
}

/** Canonical bytes of a frontmatter block, `---` lines included, keys in the order given. */
export function emitFrontmatter(data: Frontmatter): string {
  return `---\n${Object.entries(data)
    .map(([key, value]) => emitValue(key, value))
    .join("")}---\n`;
}

/** Does a value hold a character the profile forbids? Used on strings that do not come from `parseFrontmatter`. */
export const isKbSafeString = (s: string): boolean => s !== "" && s === s.trim() && !FORBIDDEN_CHAR.test(s);
