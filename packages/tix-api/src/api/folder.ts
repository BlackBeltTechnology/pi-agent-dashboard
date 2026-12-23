/** One ticket folder: read, judged, changed in memory, and rendered through the format core. */
import { type AttachmentRow, parseAttachments } from "../format/attachments.js";
import { type Comment, parseComments } from "../format/comments.js";
import { DERIVED_TICKET_KEYS, regenerate, splitTicketBody } from "../format/derive.js";
import { type Fold, foldWith, parseEvents, type TicketEvent } from "../format/events.js";
import { type FmValue, type Frontmatter, type ParsedFrontmatter, parseFrontmatter } from "../format/frontmatter.js";
import type { FolderFiles } from "../format/index.js";
import { type Diagnostic, diag } from "../format/rules.js";
import { matchThemes } from "../format/themes.js";
import { invalid, TicketError, usage } from "./errors.js";
import { inFolder, type Operation } from "./operation.js";
import {
  appendBlock,
  appendRow,
  attachmentRow,
  commentBlock,
  emptyAttachments,
  emptyComments,
  instantOf,
  minuteOf,
  newId,
  ticketSource,
  trimBlankLines,
} from "./render.js";
import type { Rules } from "./repo.js";
import type { TicketSummary } from "./types.js";

const DAY = 86_400_000;

export interface EventFields {
  op: TicketEvent["op"];
  [field: string]: unknown;
}

/** Why the last line of an `events.jsonl` stops a write, with the command that repairs it. */
function eventsProblem(key: string, text: string, diagnostics: readonly Diagnostic[], complete: boolean): TicketError | undefined {
  const file = `tickets/${key}/events.jsonl`;
  if (text === "") return invalid([diag("layout-missing-entry", file, "the file is empty, so the ticket has no `create` event")]);
  const last = text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
  const relevant = diagnostics.filter((d) => d.rule !== "event-id-collision" && d.rule !== "person-email");
  const torn = relevant.filter((d) => d.line === last && d.rule === "event-parse");
  if (torn.length > 0 && !text.endsWith("\n")) {
    return invalid(relevant, `the last line of ${file} is torn; \`tix validate --fix-derived --drop-torn-line ${key}\` drops it`);
  }
  if (!complete) return invalid(relevant);
  if (relevant.some((d) => d.rule === "event-line-end")) {
    return invalid(relevant, `the last line of ${file} does not end in a newline; run \`tix validate --fix-derived\``);
  }
  return undefined;
}

/** Keys of `ticket.md` that `regenerate` writes. */
export const derivedKeys = (rules: Rules): ReadonlySet<string> => new Set([...DERIVED_TICKET_KEYS, "created", rules.model.roles.tags]);

const text = (v: unknown): string => (v === null || v === undefined || Array.isArray(v) ? "" : String(v));
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

export function summaryOf(data: Record<string, unknown>, { model: { roles } }: Pick<Rules, "model">): TicketSummary {
  const rank = data[roles.rank];
  return {
    key: text(data.key),
    title: text(data.title),
    type: text(data[roles.type]),
    priority: text(data[roles.priority]),
    status: text(data.status),
    statusCategory: text(data.status_category),
    resolution: text(data.resolution),
    assignee: text(data.assignee),
    reporter: text(data[roles.reporter]),
    parent: text(data.parent),
    rank: typeof rank === "number" ? rank : null,
    components: list(data[roles.components]),
    modules: list(data[roles.referenced_modules]),
    labels: list(data[roles.labels]),
    fixVersions: list(data[roles.fix_versions]),
    created: text(data.created),
    updated: text(data.updated),
    resolved: text(data.resolved),
  };
}

export class TicketFolder {
  readonly key: string;
  readonly isNew: boolean;
  /** The state before this operation. */
  readonly fold: Fold;
  readonly events: readonly TicketEvent[];
  readonly comments: readonly Comment[];
  readonly rows: readonly AttachmentRow[];
  /** Files as they are on disk. */
  readonly before: FolderFiles;
  /** Frontmatter of `ticket.md`; static keys may be changed. */
  readonly data: Frontmatter;
  /** New lines of `events.jsonl`, without their `\n`. */
  readonly newLines: string[] = [];
  private readonly op: Operation;
  private readonly rules: Rules;
  private titleLine: string | undefined;
  private description: string;
  private commentsText: string | undefined;
  private attachmentsText: string | undefined;
  private readonly newComments: string[] = [];
  private readonly touched = new Set<string>();
  private readonly taken: Set<string>;
  /** Instant of everything this operation adds to the folder. */
  readonly instant: number;

  private constructor(op: Operation, rules: Rules, key: string, before: FolderFiles, isNew: boolean, data?: Frontmatter) {
    this.op = op;
    this.rules = rules;
    this.key = key;
    this.before = before;
    this.isNew = isNew;
    const ticket: ParsedFrontmatter | undefined = isNew ? undefined : parseFrontmatter(before["ticket.md"] ?? "", "ticket.md");
    this.data = data ?? { ...ticket?.data };
    const body = splitTicketBody(ticket?.body ?? "");
    this.titleLine = body.titleLine;
    this.description = body.description;
    this.events = parseEvents(before["events.jsonl"] ?? "").events;
    this.fold = foldWith(this.events, rules.model);
    this.commentsText = before["comments.md"];
    this.attachmentsText = before["attachments.md"];
    this.comments = commentsOf(before);
    this.rows = rowsOf(before);
    const instants = [...this.events, ...this.comments, ...this.rows].map((e) => e.instant);
    const newest = instants.reduce((a, b) => Math.max(a, b), Number.NEGATIVE_INFINITY);
    this.instant = Math.max(op.seams.clock.now(), newest + 1);
    this.taken = new Set([...this.events, ...this.comments, ...this.rows].map((e) => e.id));
  }

  /** Read a folder a write will touch, and refuse one whose committed data is damaged (design D3 step 3). */
  static load(op: Operation, rules: Rules, key: string): TicketFolder {
    if (!op.hasTicket(key)) throw new TicketError("unknown-key", `there is no ticket ${key}`, { key });
    const before = op.readFolder(key);
    const events = before["events.jsonl"];
    if (events !== undefined) {
      const parsed = parseEvents(events, `tickets/${key}/events.jsonl`);
      const problem = eventsProblem(key, events, parsed.diagnostics, parsed.complete);
      if (problem) throw problem;
    }
    // Everything else that cannot be read stops derivation.
    const { diagnostics } = regenerate(before, rules.config, { schemas: rules.schemas });
    const errors = diagnostics.filter((d) => d.severity === "error" && d.rule !== "event-id-collision");
    if (errors.length > 0) throw invalid(inFolder(key, errors));
    const folder = new TicketFolder(op, rules, key, before, false);
    if (folder.instant - op.seams.clock.now() > DAY + 1) {
      const message = `the newest entry of ${key} is dated more than one day ahead of this machine's clock; check the clock, and when it is right revert the commit that added the entry`;
      throw invalid([{ severity: "error", file: `tickets/${key}/events.jsonl`, rule: "event-future", message }], message);
    }
    return folder;
  }

  static create(op: Operation, rules: Rules, key: string, data: Frontmatter): TicketFolder {
    return new TicketFolder(op, rules, key, {}, true, data);
  }

  // ── changes ────────────────────────────────────────────────────────────────

  addEvent(actor: string, { op, ...fields }: EventFields): void {
    const id = newId(this.op.seams, (candidate) => this.taken.has(candidate));
    const line = JSON.stringify({ id, ts: instantOf(this.instant), actor, op, ...fields });
    const [problem] = parseEvents(`${line}\n`).diagnostics;
    if (problem) throw usage(`${this.key}: ${problem.message}`);
    this.taken.add(id);
    this.newLines.push(line);
  }

  /** Does this operation or the ticket itself have the link? */
  hasRelation(rel: string, key: string): boolean {
    return this.fold.relations.some((r) => r.rel === rel && r.key === key);
  }

  set(field: string, value: FmValue): void {
    this.touched.add("ticket.md");
    this.data[field] = value;
    if (field === "title") this.titleLine = undefined;
  }

  setDescription(description: string): void {
    this.touched.add("ticket.md");
    const trimmed = trimBlankLines(description);
    this.description = trimmed === "" ? "" : `\n${trimmed}\n`;
  }

  /** Add a comment; its themes are the matching configured ones and the given ones. */
  addComment(author: string, body: string, themes: readonly string[] = []): string {
    const instant = minuteOf(this.instant);
    const id = `n-${newId(this.op.seams, (candidate) => this.taken.has(`n-${candidate}`))}`;
    this.taken.add(id);
    const all = [...new Set([...matchThemes(body, this.rules.config.comment_themes), ...themes])];
    this.commentsText = appendBlock(this.commentsText ?? emptyComments(this.key), commentBlock({ id, author, instant, themes: all, text: body }));
    this.newComments.push(id);
    this.touched.add("comments.md");
    return id;
  }

  addAttachment(row: Omit<AttachmentRow, "raw" | "line" | "stored" | "instant">): void {
    this.attachmentsText = appendRow(this.attachmentsText ?? emptyAttachments(this.key), attachmentRow({ ...row, instant: this.instant }));
    this.touched.add("attachments.md");
  }

  /** Remove a static key. */
  unset(field: string): void {
    this.touched.add("ticket.md");
    delete this.data[field];
  }

  hasAttachment(id: string): boolean {
    return this.rows.some((r) => r.id === id);
  }

  /** Names of the source files besides `events.jsonl` that this operation changed. */
  changedSources(): string[] {
    return [...this.touched];
  }

  // ── result ─────────────────────────────────────────────────────────────────

  /** The sources of the folder after the changes, derived parts not yet right. */
  sources(): FolderFiles {
    const events = `${this.before["events.jsonl"] ?? ""}${this.newLines.map((l) => `${l}\n`).join("")}`;
    return {
      "ticket.md": ticketSource(this.data, this.titleLine, this.description),
      "events.jsonl": events,
      ...(this.commentsText === undefined ? {} : { "comments.md": this.commentsText }),
      ...(this.attachmentsText === undefined ? {} : { "attachments.md": this.attachmentsText }),
    };
  }

  /** Every file of the folder after the changes; `null` when it must not exist. */
  render(): Record<string, string | null> {
    const sources = this.sources();
    const { files, diagnostics } = regenerate(sources, this.rules.config, { schemas: this.rules.schemas });
    if (Object.keys(files).length === 0) throw invalid(inFolder(this.key, diagnostics));
    const comments = commentsOf(files);
    const lost = this.newComments.find((id) => !comments.some((c) => c.id === id));
    if (lost) {
      const message = "a comment leaves a code fence open, which would hide the new one; close it by hand";
      throw invalid([diag("comment-heading-invalid", `tickets/${this.key}/comments.md`, message)]);
    }
    return { "events.jsonl": sources["events.jsonl"] ?? "", ...files };
  }
}

const bodyOf = (files: Partial<Record<string, string | null>>, name: string): ParsedFrontmatter | undefined => {
  const source = files[name];
  return typeof source === "string" ? parseFrontmatter(source, name) : undefined;
};

export function commentsOf(files: Partial<Record<string, string | null>>): Comment[] {
  const parsed = bodyOf(files, "comments.md");
  return parsed ? parseComments(parsed.body, parsed.bodyLine).comments : [];
}

export function rowsOf(files: Partial<Record<string, string | null>>): AttachmentRow[] {
  const parsed = bodyOf(files, "attachments.md");
  return parsed ? parseAttachments(parsed.body, parsed.bodyLine).rows : [];
}
