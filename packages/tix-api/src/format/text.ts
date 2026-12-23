/** Line-level reading of the Markdown files: line ends, frontmatter block, fenced code, conflict markers. */

export const toLf = (s: string): string => (s.includes("\r") ? s.replaceAll("\r\n", "\n") : s);

export interface SplitDocument {
  /** Text between the `---` lines (exclusive), each line with its `\n`. `undefined` when there is no block. */
  frontmatter?: string;
  /** The opening `---` has no closing line. */
  unclosed: boolean;
  body: string;
  /** 1-based file line of the first body line. */
  bodyLine: number;
}

/** Split LF text into frontmatter and body. */
export function splitDocument(text: string): SplitDocument {
  if (!text.startsWith("---\n")) return { unclosed: text === "---", body: text, bodyLine: 1 };
  for (let at = text.indexOf("\n---", 3); at >= 0; at = text.indexOf("\n---", at + 1)) {
    const end = at + 4;
    if (end !== text.length && text[end] !== "\n") continue;
    const frontmatter = text.slice(4, at + 1);
    return {
      frontmatter,
      unclosed: false,
      body: text.slice(end + 1),
      bodyLine: 3 + countNewlines(frontmatter),
    };
  }
  return { unclosed: true, body: "", bodyLine: 1 };
}

function countNewlines(s: string): number {
  let n = 0;
  for (let i = s.indexOf("\n"); i >= 0; i = s.indexOf("\n", i + 1)) n++;
  return n;
}

/** CommonMark fenced code in LF lines: `true` for every line inside a fence, its delimiter lines included. */
export const fencedLines = (lines: readonly string[]): boolean[] => scanFences(lines).fenced;

/** The delimiter that closes a fence the lines leave open. */
export function missingFence(lines: readonly string[]): string | undefined {
  const { open } = scanFences(lines);
  return open && open.char.repeat(open.size);
}

function scanFences(lines: readonly string[]): { fenced: boolean[]; open?: { char: string; size: number } } {
  const fenced: boolean[] = new Array(lines.length).fill(false);
  let open: { char: string; size: number } | undefined;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].length < 3 ? null : /^ {0,3}(`{3,}|~{3,})([^]*)$/.exec(lines[i]);
    if (open) {
      fenced[i] = true;
      if (m && m[1][0] === open.char && m[1].length >= open.size && /^[ \t]*$/.test(m[2])) open = undefined;
    } else if (m && !(m[1][0] === "`" && m[2].includes("`"))) {
      fenced[i] = true;
      open = { char: m[1][0], size: m[1].length };
    }
  }
  return { fenced, open };
}

/** Indexes of the three marker lines of a full git conflict sequence, or `undefined`. */
export function findConflict(
  lines: readonly string[],
  fenced?: readonly boolean[],
): [ours: number, middle: number, theirs: number] | undefined {
  const next = (from: number, match: (line: string) => boolean): number => {
    for (let i = from; i < lines.length; i++) if (!fenced?.[i] && match(lines[i])) return i;
    return -1;
  };
  const ours = next(0, (l) => l.startsWith("<<<<<<< "));
  const middle = ours < 0 ? -1 : next(ours + 1, (l) => l === "=======");
  const theirs = middle < 0 ? -1 : next(middle + 1, (l) => l.startsWith(">>>>>>> "));
  return theirs < 0 ? undefined : [ours, middle, theirs];
}

const HEADING_UP_TO_3 = /^( {0,3})(#{1,3})(?=[ \t]|$)/;

export const isHeadingUpTo3 = (line: string): boolean => HEADING_UP_TO_3.test(line);

/** Demote ATX headings of level 1–3 outside fenced code to level 4, for a comment body about to be appended. Returns LF text. */
export function demoteHeadings(body: string): string {
  const lines = toLf(body).split("\n");
  const fenced = fencedLines(lines);
  return lines.map((line, i) => (fenced[i] ? line : line.replace(HEADING_UP_TO_3, "$1####"))).join("\n");
}
