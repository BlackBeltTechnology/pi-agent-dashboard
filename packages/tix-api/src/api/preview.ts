/** `preview`: a shortened ticket, for one whose `show` result is too large (spec "Ticket preview"). */
import { compareDated } from "../format/comments.js";
import { parseFrontmatter } from "../format/frontmatter.js";
import type { FolderFiles } from "../format/index.js";
import { diag } from "../format/rules.js";
import { missingFence } from "../format/text.js";
import { invalid, TicketError } from "./errors.js";
import { commentsOf } from "./folder.js";
import { checkKey } from "./guards.js";
import { inFolder, type Operation } from "./operation.js";
import { attempt, frontmatterOf, isTransient, REREAD_DELAY, relationsIn, STATE_FILES, withoutContent } from "./read.js";
import { commentText, descriptionOf, secondOf, wholeCharacters } from "./render.js";
import type { PreviewResult, TicketRelation } from "./types.js";

const MAX_DESCRIPTION = 16_000;
const MAX_COMMENTS = 20;
const MAX_COMMENT = 4_000;

export async function preview(op: Operation, key: string): Promise<PreviewResult> {
  checkKey(key);
  if (!op.hasTicket(key)) throw new TicketError("unknown-key", `there is no ticket ${key}`, { key });
  let found = attempt(() => previewOf(op, key));
  if (found instanceof TicketError && isTransient(found)) {
    await op.seams.clock.sleep(REREAD_DELAY, op.abortSignal);
    op.checkpoint();
    found = attempt(() => previewOf(op, key));
  }
  if (found instanceof TicketError) throw found;
  return found;
}

function previewOf(op: Operation, key: string): PreviewResult {
  const files = op.readFolder(key, STATE_FILES);
  const source = files["ticket.md"];
  if (source === undefined) throw invalid([diag("layout-missing-entry", `tickets/${key}/ticket.md`, "the folder has no ticket.md")]);
  const problems = STATE_FILES.flatMap((name) => frontmatterOf(files, name).problem ?? []);
  if (problems.length > 0) throw invalid(inFolder(key, problems.map(withoutContent)));

  const description = shorten(descriptionOf(parseFrontmatter(source).body), MAX_DESCRIPTION);
  const comments = commentsOf(files).sort(compareDated);
  const latest = comments.slice(-MAX_COMMENTS);
  return {
    show: {
      description: description.text,
      relations: relationsOf(files),
      comments: latest.map((comment) => {
        const body = shorten(commentText(comment), MAX_COMMENT);
        return {
          id: comment.id,
          author: comment.author,
          created: secondOf(comment.instant),
          themes: comment.themes,
          body: body.text,
          ...(body.shown < body.total ? { shortened: true as const } : {}),
        };
      }),
    },
    partial: {
      ...(description.shown < description.total ? { description: { shown: description.shown, total: description.total } } : {}),
      comments: { shown: latest.length, total: comments.length },
      omitted: ["history", "changes", "prs", "commits", "attachments"],
    },
  };
}

/** `[key](url)` as `relations.md` writes it: a table row for a named direction, a list item for a child, alone for the parent. */
const ADDRESS = /^(?:\| (\S+) \| |(- ))?\[([^\]\n]+)\]\((https:[^()\s]+)\)/gim;

/** Only a ticket of another repository has an address, and only the body of the file holds it. */
function relationsOf(files: FolderFiles): TicketRelation[] {
  const { data } = frontmatterOf(files, "relations.md");
  const urls = new Map([...(files["relations.md"] ?? "").matchAll(ADDRESS)].map(([, rel, item, key, url]) => [`${rel ?? (item ? "child" : "parent")} ${key}`, url]));
  return relationsIn(data).map(({ rel, key }) => {
    const url = urls.get(`${rel} ${key}`);
    return { rel, key, ...(url === undefined ? {} : { url }) };
  });
}

/**
 * Cut at the last line break before `limit` characters, or at `limit` when there is none, and close a code fence the
 * cut leaves open. The closing line counts too, so a cut may have to move up for it.
 */
function shorten(text: string, limit: number): { text: string; shown: number; total: number } {
  const total = text.length;
  if (total <= limit) return { text, shown: total, total };
  for (let room = limit; ; ) {
    const line = text.lastIndexOf("\n", room - 1);
    const shown = line > 0 ? line : wholeCharacters(text, room);
    const cut = text.slice(0, shown);
    const fence = missingFence(cut.split("\n"));
    const closed = fence === undefined ? cut : `${cut}\n${fence}`;
    if (closed.length <= limit) return { text: closed, shown, total };
    room = shown - (closed.length - limit);
    // A fence longer than the text around it.
    if (room <= 0) return { text: "", shown: 0, total };
  }
}
