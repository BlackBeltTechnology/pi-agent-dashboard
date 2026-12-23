/** `comment_themes`: literal phrases matched as whole words in linear time, never a regular expression. */
import { nfc, trimSpaces } from "./helpers.js";
import { isObject } from "./schemas.js";

/** Only this many UTF-16 code units of a comment are read. */
const WINDOW = 65_536;
export const MAX_PATTERN_CODE_POINTS = 200;
export const MAX_PHRASES = 32;

const fold = (s: string): string => nfc(s).toLowerCase();

export const themePhrases = (pattern: string): string[] => pattern.split("|").map(trimSpaces);

/** Form in which a theme name written on a comment is compared with the configured ones. */
export const themeKey = fold;

const isWordChar = (s: string | undefined): boolean => s !== undefined && s !== "" && /[\p{L}\p{N}_]/u.test(s);

function codePointBefore(text: string, at: number): string | undefined {
  if (at <= 0) return undefined;
  const low = text.charCodeAt(at - 1);
  const pair = at >= 2 && low >= 0xdc00 && low <= 0xdfff;
  return text.slice(pair ? at - 2 : at - 1, at);
}

function codePointAt(text: string, at: number): string | undefined {
  const code = text.codePointAt(at);
  return code === undefined ? undefined : String.fromCodePoint(code);
}

/** Names of the themes whose pattern holds a phrase occurring in `text` as a whole word. */
export function matchThemes(text: string, commentThemes: unknown): string[] {
  if (!Array.isArray(commentThemes)) return [];
  const haystack = fold(text.slice(0, WINDOW));
  const afterWindow = codePointAt(text, WINDOW);
  const known = new Map<string, boolean>();
  /** Each distinct phrase is searched once, however many themes name it. */
  const occurs = (phrase: string): boolean => {
    let found = known.get(phrase);
    if (found === undefined) {
      found = search(phrase);
      known.set(phrase, found);
    }
    return found;
  };
  const search = (phrase: string): boolean => {
    if (phrase === "") return false;
    for (let at = haystack.indexOf(phrase); at >= 0; at = haystack.indexOf(phrase, at + 1)) {
      const end = at + phrase.length;
      const next = end < haystack.length ? codePointAt(haystack, end) : afterWindow;
      if (!isWordChar(codePointBefore(haystack, at)) && !isWordChar(next)) return true;
    }
    return false;
  };
  return commentThemes
    .filter((t) => isObject(t) && typeof t.theme === "string" && typeof t.pattern === "string")
    .filter((t) => themePhrases(t.pattern).some((phrase) => occurs(fold(phrase))))
    .map((t) => t.theme);
}
