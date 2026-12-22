/** `comments.md` body: one `### <minute> · <author> · <id>` heading per comment, append-only. */
import { compareIds, nfc } from "./helpers.js";
import { type Diagnostic, diag } from "./rules.js";
import { COMMENT_ID, isCalendarDate } from "./shapes.js";
import { fencedLines, isHeadingUpTo3 } from "./text.js";

export interface Comment {
  id: string;
  author: string;
  /** Instant of the heading's minute, in milliseconds. */
  instant: number;
  themes: string[];
  /** Heading through last non-blank line, `\n`-joined. */
  block: string;
  /** 1-based file line of the heading. */
  line: number;
}

const HEADING = /^### (\d{4}-\d{2}-\d{2}) ((?:[01]\d|2[0-3]):[0-5]\d) · (.+)$/;
const SEPARATOR = " · ";

function parseHeading(text: string): Pick<Comment, "id" | "author" | "instant"> | undefined {
  const m = HEADING.exec(text);
  if (!m || !isCalendarDate(m[1])) return undefined;
  const cut = m[3].lastIndexOf(SEPARATOR);
  const author = m[3].slice(0, Math.max(cut, 0));
  const id = m[3].slice(cut + SEPARATOR.length);
  if (author.trim() === "" || !COMMENT_ID.test(id)) return undefined;
  return { id, author: nfc(author), instant: Date.parse(`${m[1]}T${m[2]}:00Z`) };
}

/** Enough to act on; a hostile file could otherwise yield a million diagnostics. */
const MAX_HEADING_PROBLEMS = 1000;

export interface ParsedComments {
  /** First line of the body, the `# Comments on <KEY>` title. */
  title: string;
  comments: Comment[];
  /** Line of the first text between the title and the first comment, which no renderer keeps. */
  strayLine?: number;
  diagnostics: Diagnostic[];
}

/** `body` is LF text whose first line is file line `bodyLine`. */
export function parseComments(body: string, bodyLine = 1, file = "comments.md"): ParsedComments {
  const lines = body.split("\n");
  const fenced = fencedLines(lines);
  const diagnostics: Diagnostic[] = [];
  const starts: { at: number; heading: Pick<Comment, "id" | "author" | "instant"> }[] = [];
  let strayLine: number | undefined;
  for (let i = 1; i < lines.length; i++) {
    const heading = !fenced[i] && isHeadingUpTo3(lines[i]);
    const parsed = heading ? parseHeading(lines[i]) : undefined;
    if (parsed) starts.push({ at: i, heading: parsed });
    else if (heading) {
      if (diagnostics.length === MAX_HEADING_PROBLEMS) continue;
      const message = "a heading of level 1–3 must be `### YYYY-MM-DD HH:MM · <author> · <id>`; demote it to level 4 or fence it";
      diagnostics.push(diag("comment-heading-invalid", file, message, { line: bodyLine + i }));
    } else if (starts.length === 0 && strayLine === undefined && lines[i].trim() !== "") strayLine = bodyLine + i;
  }
  const comments = starts.map(({ at, heading }, n) => {
    let end = starts[n + 1]?.at ?? lines.length;
    while (end > at + 1 && lines[end - 1].trim() === "") end--;
    const themesLine = end > at + 1 ? /^themes:(.*)$/.exec(lines[at + 1])?.[1] : undefined;
    return {
      ...heading,
      themes: (themesLine ?? "").split(",").map((t) => nfc(t.trim())).filter(Boolean),
      block: lines.slice(at, end).join("\n"),
      line: bodyLine + at,
    };
  });
  return { title: lines[0], comments, strayLine, diagnostics };
}

export const compareDated = (a: { instant: number; id: string }, b: { instant: number; id: string }): number =>
  a.instant - b.instant || compareIds(a.id, b.id);

/** Title and blocks in canonical order, one blank line between them; block bytes are kept. */
export function renderComments(key: string, comments: readonly Comment[]): string {
  const blocks = [...comments].sort(compareDated).map((c) => `\n${c.block}\n`);
  return `# Comments on ${key}\n${blocks.join("")}`;
}
