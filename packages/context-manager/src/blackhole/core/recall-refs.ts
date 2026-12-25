// Forked from pi-blackhole v0.6.0 src/core/recall-refs.ts (MIT, © 2026 k0valik).
/**
 * Recall reference grammar.
 *
 * Only leading refs are split out of a query. Once a non-ref token starts,
 * the rest is search text. Refs accept entries, ranges, drill-downs, sticky
 * memory aliases, and native 12-hex memory ids.
 */
import { parseDrillDown } from "./drill-down.js";

export type RecallSource = "all" | "file";

export type ParsedRef =
  | { kind: "entry"; index: number; raw: string }
  | { kind: "range"; start: number; end: number; raw: string }
  | {
      kind: "drilldown";
      index: number;
      pathPattern: string;
      full: boolean;
      offset?: number;
      limit?: number;
      raw: string;
    }
  | { kind: "memory-alias"; alias: string; number: number; raw: string }
  | { kind: "memory-hex"; id: string; raw: string };

export interface LeadingRefs {
  refs: ParsedRef[];
  query: string;
  invalid: string[];
}

export interface ParsedRefsInput {
  refs: ParsedRef[];
  invalid: string[];
  /** Invalid tokens that are ordinary text, not malformed refs. */
  invalidText: string[];
}

export interface ParsedRecallModifiers {
  text: string;
  source: RecallSource;
  page: number;
  error?: string;
}

const isSeparator = (char: string): boolean => char === "," || char === ";" || /\s/.test(char);

const isEndOrSeparator = (text: string, index: number): boolean =>
  index >= text.length || isSeparator(text[index]!);

function readUntilSeparator(text: string, start: number): number {
  let end = start;
  while (end < text.length && !isSeparator(text[end]!)) end++;
  return end;
}

function readInvalidToken(text: string, start: number): string {
  return text.slice(start, readUntilSeparator(text, start));
}

function isRefBoundaryAt(text: string, index: number, end: number): boolean {
  return index >= end || isSeparator(text[index]!);
}

/** A complete ref token starting at `start` and ending at a separator/end. */
function startsCompleteRef(text: string, start: number, end: number): boolean {
  const rest = text.slice(start, end);
  if (rest.startsWith("#")) {
    const range = rest.match(/^#(\d+)(?:-#?(\d+))?/);
    if (!range) return false;
    if (isRefBoundaryAt(text, start + range[0].length, end)) return true;
    return parseDrillDown(rest) !== null;
  }
  if (rest.startsWith("m")) {
    const alias = rest.match(/^m[1-9]\d*/);
    return !!alias && isRefBoundaryAt(text, start + alias[0].length, end);
  }
  const hex = rest.match(/^[a-f0-9]{12}/i);
  return !!hex && isRefBoundaryAt(text, start + hex[0].length, end);
}

/**
 * End of a drill-down token. Paths may contain commas, so the token normally
 * runs to whitespace; a comma/semicolon followed by another ref token ends it
 * instead (`#12:text,#34`, `#12:src/a.ts;m7`). A separator followed by
 * ordinary path text (`#12:src/a,b.ts`) stays inside the path.
 */
function drilldownTokenEnd(text: string, start: number): number {
  let end = start;
  while (end < text.length && !/\s/.test(text[end]!)) end++;
  for (let index = start; index < end; index++) {
    const char = text[index];
    if (char !== "," && char !== ";") continue;
    if (!startsCompleteRef(text, index + 1, end)) continue;
    if (parseDrillDown(text.slice(start, index))) return index;
  }
  return end;
}

type Token =
  | { kind: "ref"; ref: ParsedRef; end: number }
  | { kind: "invalid"; raw: string; end: number }
  | { kind: "text" };

function readToken(text: string, start: number): Token {
  const rest = text.slice(start);

  if (rest.startsWith("#")) {
    // Drill-down paths consume commas and semicolons until whitespace, unless
    // the separator starts another ref token (see drilldownTokenEnd).
    const end = drilldownTokenEnd(text, start);
    const drill = parseDrillDown(text.slice(start, end));
    if (drill) {
      return {
        kind: "ref",
        ref: {
          kind: "drilldown",
          index: drill.index,
          pathPattern: drill.pathPattern,
          full: drill.full,
          ...(drill.offset !== undefined ? { offset: drill.offset } : {}),
          ...(drill.limit !== undefined ? { limit: drill.limit } : {}),
          raw: text.slice(start, end),
        },
        end,
      };
    }

    const range = rest.match(/^#(\d+)(?:-#?(\d+))?/);
    if (range) {
      const end = start + range[0].length;
      if (!isEndOrSeparator(text, end)) return { kind: "text" };
      const first = Number.parseInt(range[1]!, 10);
      const second = range[2] === undefined ? undefined : Number.parseInt(range[2]!, 10);
      return {
        kind: "ref",
        ref:
          second === undefined
            ? { kind: "entry", index: first, raw: range[0] }
            : {
                kind: "range",
                start: Math.min(first, second),
                end: Math.max(first, second),
                raw: range[0],
              },
        end,
      };
    }

    const raw = readInvalidToken(text, start);
    return { kind: "invalid", raw, end: start + raw.length };
  }

  if (rest.startsWith("m")) {
    const alias = rest.match(/^m([1-9]\d*)/);
    if (alias) {
      const end = start + alias[0].length;
      if (!isEndOrSeparator(text, end)) return { kind: "text" };
      return {
        kind: "ref",
        ref: {
          kind: "memory-alias",
          alias: alias[0],
          number: Number.parseInt(alias[1]!, 10),
          raw: alias[0],
        },
        end,
      };
    }
    if (/^m\d/.test(rest)) {
      const raw = readInvalidToken(text, start);
      return { kind: "invalid", raw, end: start + raw.length };
    }
    return { kind: "text" };
  }

  const hex = rest.match(/^[a-f0-9]{12}/i);
  if (hex) {
    const end = start + hex[0].length;
    if (/[a-f0-9]/i.test(text[end] ?? "")) {
      const raw = readInvalidToken(text, start);
      return { kind: "invalid", raw, end: start + raw.length };
    }
    if (!isEndOrSeparator(text, end)) return { kind: "text" };
    return {
      kind: "ref",
      ref: { kind: "memory-hex", id: hex[0].toLowerCase(), raw: hex[0] },
      end,
    };
  }

  return { kind: "text" };
}

function skipSeparators(text: string, start: number): number {
  let index = start;
  while (index < text.length && isSeparator(text[index]!)) index++;
  return index;
}

export function parseLeadingRefs(text: string): LeadingRefs {
  const refs: ParsedRef[] = [];
  const invalid: string[] = [];
  let index = 0;

  while (index < text.length && /\s/.test(text[index]!)) index++;

  while (index < text.length) {
    const token = readToken(text, index);
    if (token.kind === "text") break;
    if (token.kind === "invalid") invalid.push(token.raw);
    else refs.push(token.ref);
    index = skipSeparators(text, token.end);
  }

  return { refs, query: text.slice(index).trim(), invalid };
}

/** A token that looks like an attempted ref, even if malformed. */
const looksLikeRefToken = (raw: string): boolean =>
  raw.startsWith("#") || /^m\d/i.test(raw) || /^[a-f0-9]{12,}$/i.test(raw);

/**
 * Parse a refs list, tolerating invalid tokens. Unlike the query grammar,
 * which stops at the first non-ref token (the rest is search text), the refs
 * surface keeps scanning: `#1,bogus,#94` opens #1 and #94 and reports `bogus`.
 */
function parseRefList(text: string): ParsedRefsInput {
  const refs: ParsedRef[] = [];
  const invalid: string[] = [];
  const invalidText: string[] = [];
  let index = 0;

  while (index < text.length) {
    index = skipSeparators(text, index);
    if (index >= text.length) break;

    const token = readToken(text, index);
    if (token.kind === "ref") {
      refs.push(token.ref);
      index = skipSeparators(text, token.end);
      continue;
    }
    if (token.kind === "invalid") {
      invalid.push(token.raw);
      if (!looksLikeRefToken(token.raw)) invalidText.push(token.raw);
      index = skipSeparators(text, token.end);
      continue;
    }

    const raw = readInvalidToken(text, index);
    if (!raw) {
      index++;
      continue;
    }
    invalid.push(raw);
    if (!looksLikeRefToken(raw)) invalidText.push(raw);
    index = skipSeparators(text, index + raw.length);
  }

  return { refs, invalid, invalidText };
}

function normalizeRefsValues(refs: string | string[]): string[] {
  if (Array.isArray(refs)) return refs;
  const trimmed = refs.trim();
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        const values = parsed.filter((value): value is string => typeof value === "string");
        if (values.length === parsed.length) return values;
      }
    } catch {
      // Not JSON — fall through to the string grammar.
    }
  }
  return [refs];
}

export function parseRefsInput(refs: string | string[]): ParsedRefsInput {
  const values = normalizeRefsValues(refs);
  const parsed: ParsedRef[] = [];
  const invalid: string[] = [];
  const invalidText: string[] = [];

  for (const value of values) {
    const trimmed = value.trim();
    if (!trimmed) continue;
    const list = parseRefList(trimmed);
    parsed.push(...list.refs);
    invalid.push(...list.invalid);
    invalidText.push(...list.invalidText);
  }

  return { refs: parsed, invalid, invalidText };
}

const MODIFIER_TOKEN = /\b(source|page):(\S*)/gi;

export function parseRecallModifiers(text: string): ParsedRecallModifiers {
  let source: RecallSource = "all";
  let page = 1;
  let error: string | undefined;
  const parts: string[] = [];
  let last = 0;
  MODIFIER_TOKEN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MODIFIER_TOKEN.exec(text)) !== null) {
    const name = match[1]!.toLowerCase();
    const value = match[2]!;
    parts.push(text.slice(last, match.index), " ");
    last = match.index + match[0].length;
    if (name === "source") {
      const normalized = value.toLowerCase();
      if (normalized !== "all" && normalized !== "file") {
        error ??= "source: accepts only all or file";
      } else {
        source = normalized;
      }
    } else if (!/^\d+$/.test(value)) {
      error ??= "page: accepts only a whole number (1, 2, ...)";
    } else {
      page = Number.parseInt(value, 10);
    }
  }
  if (error) {
    return { text: text.trim(), source: "all", page: 1, error };
  }
  const stripped = [...parts, text.slice(last)].join("").replace(/\s+/g, " ").trim();
  return { text: stripped, source, page };
}
