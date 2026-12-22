/** Pinned, locale-independent comparison and naming helpers (spec "Pinned comparison helpers", "Pinned name helpers"). */

const ASCII = /^[\0-\x7f]*$/;
/** Unicode's stream-safe format allows 30 marks in a row; normalising a longer run is quadratic in its length. */
const LONG_MARK_RUN = /\p{M}{31}/u;

/** NFC form. Text with an absurd run of combining marks is left as it is. */
export const nfc = (s: string): string => (ASCII.test(s) || LONG_MARK_RUN.test(s) ? s : s.normalize("NFC"));

/** Drop the characters `isEdge` accepts from both ends, in linear time (a `[..]+$` regex is quadratic). */
export function trimWhere(s: string, isEdge: (char: string) => boolean): string {
  let start = 0;
  let end = s.length;
  while (start < end && isEdge(s[start])) start++;
  while (end > start && isEdge(s[end - 1])) end--;
  return s.slice(start, end);
}

export const trimSpaces = (s: string): string => trimWhere(s, (c) => c === " ");

/** For strings that are NFC already. */
export const compareCodeUnits = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** UTF-16 code-unit order of the NFC forms. */
export function compareStrings(a: string, b: string): number {
  return compareCodeUnits(nfc(a), nfc(b));
}

/** Compare two runs of ASCII digits numerically at any length, without float precision loss. */
function compareDigits(a: string, b: string): number {
  const x = a.replace(/^0+(?=\d)/, "");
  const y = b.replace(/^0+(?=\d)/, "");
  return x.length - y.length || compareCodeUnits(x, y) || compareCodeUnits(a, b);
}

const isDigits = (s: string): boolean => /^\d+$/.test(s);

/** Split at the last `-`; no dash means an empty prefix. */
function splitId(s: string): [prefix: string, rest: string] {
  const i = s.lastIndexOf("-");
  return i < 0 ? ["", s] : [s.slice(0, i + 1), s.slice(i + 1)];
}

/** Prefix by code unit, then the part after the last `-`: digits numerically and before anything else. */
function comparePrefixed(a: string, b: string): number {
  const x = nfc(a);
  const y = nfc(b);
  const [ap, ar] = splitId(x);
  const [bp, br] = splitId(y);
  if (ap !== bp) return compareCodeUnits(ap, bp);
  const ad = isDigits(ar);
  const bd = isDigits(br);
  if (ad && bd) return compareDigits(ar, br);
  if (ad !== bd) return ad ? -1 : 1;
  return compareCodeUnits(ar, br);
}

/** Ticket keys: prefix, then number. */
export const compareKeys = (a: string, b: string): number => comparePrefixed(a, b);

/** Comment and attachment ids: prefix, then digits numerically. */
export const compareIds = (a: string, b: string): number => comparePrefixed(a, b);

/** Without its combining marks when it has an absurd run of them; `slug` drops marks anyway. */
function dropMarks(s: string): string {
  if (!LONG_MARK_RUN.test(s)) return s;
  const kept: string[] = [];
  for (const char of s) if (!/\p{M}/u.test(char)) kept.push(char);
  return kept.join("");
}

/** Lowercase kebab slug; an empty result means "drop it". */
export function slug(s: string): string {
  return dropMarks(s)
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const MAX_FILE_NAME = 100;
const MAX_EXTENSION = 16;

/** File name safe on every platform's path syntax: `[A-Za-z0-9._-]`, at most 100 characters, extension kept. */
export function sanitizeFileName(name: string): string {
  const safe = nfc(name).replace(/[^A-Za-z0-9._-]/gu, "_");
  if (safe === "" || safe === "." || safe === "..") return "_";
  if (safe.length <= MAX_FILE_NAME) return safe;
  const dot = safe.lastIndexOf(".");
  const extension = dot > 0 ? safe.slice(dot) : "";
  if (extension.length < 2 || extension.length > MAX_EXTENSION + 1) return safe.slice(0, MAX_FILE_NAME);
  return safe.slice(0, MAX_FILE_NAME - extension.length) + extension;
}
