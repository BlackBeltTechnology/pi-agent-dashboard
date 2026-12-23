/** What the producer writes itself: ids, event lines, the sources of `ticket.md`, comments and attachment rows (design D5, D9). */
import type { AttachmentRow } from "../format/attachments.js";
import type { Comment } from "../format/comments.js";
import { splitTicketBody } from "../format/derive.js";
import { emitFrontmatter, type Frontmatter } from "../format/frontmatter.js";
import { nfc, trimWhere } from "../format/helpers.js";
import { demoteHeadings, missingFence } from "../format/text.js";
import type { Seams } from "./seams.js";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** A new id of six Crockford base32 characters that `isTaken` does not know. */
export function newId(seams: Seams, isTaken: (id: string) => boolean): string {
  for (;;) {
    const id = Array.from({ length: 6 }, () => ALPHABET[seams.random(ALPHABET.length)]).join("");
    if (!isTaken(id)) return id;
  }
}

/** Without blank lines at either end. */
export const trimBlankLines = (text: string): string => {
  const end = trimWhere(text, (c) => /\s/.test(c));
  if (end === "") return "";
  // Leading spaces of the first line may be code; only whole blank lines go.
  const start = text.indexOf(end);
  return text.slice(text.lastIndexOf("\n", start) + 1, start + end.length);
};

const CHARACTERS = new Intl.Segmenter("en", { granularity: "grapheme" });

/** The last place at or before `end` where a cut splits no character, an emoji of several code points included. */
export const wholeCharacters = (text: string, end: number): number =>
  end < text.length ? (CHARACTERS.segment(text).containing(end)?.index ?? end) : text.length;

/** The description of a `ticket.md` body, as callers see it. */
export const descriptionOf = (body: string): string => trimBlankLines(splitTicketBody(body).description);

/** Stands for the derived line, so that a description starting with a similar one is not taken for it. */
const FACTS = "Created 2000-01-01";

/** `ticket.md` as a source for `regenerate`: static content right, derived content a placeholder. */
export function ticketSource(data: Frontmatter, titleLine: string | undefined, description: string): string {
  // Right below a facts line a `Parent:` line counts as derived; one of the description must not stand there.
  const gap = description === "" || description.startsWith("\n") ? "" : "\n";
  return `${emitFrontmatter(data)}${titleLine ?? `# ${data.title ?? ""}`}\n\n${FACTS}\n${gap}${description}`;
}

export const instantOf = (ms: number): string => new Date(ms).toISOString();
/** `YYYY-MM-DDTHH:MM:SSZ`. */
export const secondOf = (ms: number): string => `${new Date(ms).toISOString().slice(0, 19)}Z`;
const MINUTE = 60_000;

export interface NewComment {
  id: string;
  author: string;
  instant: number;
  themes: readonly string[];
  text: string;
}

/** Close a fence the text leaves open: it would swallow the comments after it. */
function closeFence(text: string): string {
  const closing = missingFence(text.split("\n"));
  return closing === undefined ? text : `${text}\n${closing}`;
}

/** A comment block: heading, optional themes line, blank line, body with its headings demoted. */
export function commentBlock({ id, author, instant, themes, text }: NewComment): string {
  const minute = new Date(instant).toISOString().slice(0, 16).replace("T", " ");
  const heading = `### ${minute} · ${author} · ${id}`;
  const body = closeFence(trimBlankLines(demoteHeadings(text)));
  return `${heading}\n${themes.length > 0 ? `themes: ${themes.join(", ")}\n` : ""}\n${body}`;
}

export const minuteOf = (ms: number): number => Math.floor(ms / MINUTE) * MINUTE;

/** The text of a comment without its heading and themes line. */
export function commentText({ block, themes }: Comment): string {
  const lines = block.split("\n").slice(1);
  return trimBlankLines((themes.length > 0 || lines[0]?.startsWith("themes:") ? lines.slice(1) : lines).join("\n"));
}

const cell = (value: string): string => nfc(value).replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ").trim().replaceAll("|", "\\|");

export function attachmentRow(row: Omit<AttachmentRow, "raw" | "line" | "stored">): string {
  const cells = [row.id, cell(row.file), row.location, row.size === undefined ? "" : String(row.size), cell(row.type), row.sha256, cell(row.author), secondOf(row.instant)];
  return `| ${cells.join(" | ")} |`;
}

export const emptyComments = (key: string): string => `${emitFrontmatter({ schema: "comments", key })}# Comments on ${key}\n`;
export const emptyAttachments = (key: string): string =>
  `${emitFrontmatter({ schema: "attachments", key })}# Attachments of ${key}\n\n| id | file | location | size | type | sha256 | author | created |\n|---|---|---|---|---|---|---|---|\n`;

/** `text` with one more block at its end; `regenerate` puts it in its place. */
export const appendBlock = (text: string, block: string): string => `${text}${text.endsWith("\n") ? "" : "\n"}\n${block}\n`;
export const appendRow = (text: string, row: string): string => `${text}${text.endsWith("\n") ? "" : "\n"}${row}\n`;
