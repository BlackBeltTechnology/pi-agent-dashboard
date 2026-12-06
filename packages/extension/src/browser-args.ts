/**
 * Quote-aware word splitter for the `browser` tool's `command` string.
 *
 * POSIX-like and deliberately tiny: whitespace separates words, `'…'` is
 * literal, `"…"` honours only the `\"` and `\\` escapes, and a backslash
 * anywhere else (including before any other character inside double quotes) is
 * literal, so Windows paths, `\d+` regexes and `\n` in `eval` bodies pass
 * verbatim. No globbing, no variable/command expansion, no operators: `;`, `|`
 * and `$(…)` are ordinary characters. The result is an argument vector for an
 * exec without a shell.
 *
 * See change: add-dashboard-browser-tool (D3).
 */

export class UnterminatedQuoteError extends Error {
  readonly quote: string;
  readonly offset: number;
  constructor(quote: string, offset: number) {
    super(`Unterminated ${quote} quote starting at offset ${offset}`);
    this.name = "UnterminatedQuoteError";
    this.quote = quote;
    this.offset = offset;
  }
}

const isSpace = (ch: string): boolean => ch === " " || ch === "\t" || ch === "\n" || ch === "\r";

/** `'…'` starting at `start`: returns the literal text and the index after the closing quote. */
function readSingleQuoted(input: string, start: number): { text: string; next: number } {
  const end = input.indexOf("'", start + 1);
  if (end === -1) throw new UnterminatedQuoteError("'", start);
  return { text: input.slice(start + 1, end), next: end + 1 };
}

/** `"…"` starting at `start`: only `\"` and `\\` are escapes. */
function readDoubleQuoted(input: string, start: number): { text: string; next: number } {
  let text = "";
  let i = start + 1;
  while (i < input.length) {
    const c = input[i] as string;
    const after = input[i + 1];
    if (c === "\\" && (after === '"' || after === "\\")) {
      text += after;
      i += 2;
    } else if (c === '"') {
      return { text, next: i + 1 };
    } else {
      text += c;
      i++;
    }
  }
  throw new UnterminatedQuoteError('"', start);
}

export function splitCommand(input: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inWord = false;
  let i = 0;
  while (i < input.length) {
    const ch = input[i] as string;
    if (isSpace(ch)) {
      if (inWord) out.push(cur);
      cur = "";
      inWord = false;
      i++;
      continue;
    }
    inWord = true;
    if (ch === "'" || ch === '"') {
      const r = ch === "'" ? readSingleQuoted(input, i) : readDoubleQuoted(input, i);
      cur += r.text;
      i = r.next;
    } else {
      cur += ch;
      i++;
    }
  }
  if (inWord) out.push(cur);
  return out;
}
