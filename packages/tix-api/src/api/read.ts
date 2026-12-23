/** `list`, `show`, and the folder states every reader shares (spec "Querying tickets", "Damaged tickets on read"). */
import { createHash } from "node:crypto";
import { conflictDiagnostic, type Derived, derive, regenerate } from "../format/derive.js";
import { foldWith, parseEvents } from "../format/events.js";
import { comparable, normalizeItem, parseFrontmatter } from "../format/frontmatter.js";
import { nfc } from "../format/helpers.js";
import type { FolderFiles, FolderState } from "../format/index.js";
import type { Diagnostic } from "../format/rules.js";
import { coreKeys } from "../format/schemas.js";
import { invalid, TicketError } from "./errors.js";
import { type CompiledFilter, compileFilters, listFilters, matches } from "./filters.js";
import { commentsOf, derivedKeys, rowsOf, summaryOf } from "./folder.js";
import { checkKey } from "./guards.js";
import { inFolder, type Operation } from "./operation.js";
import { commentText, descriptionOf, secondOf } from "./render.js";
import { loadRules, type Rules } from "./repo.js";
import type { ListOptions, ListResult, ShowResult, TicketAttachment, TicketEventRecord, TicketSummary, TicketWarning } from "./types.js";

/** Covers the window between the append and the renames of a concurrent write. */
export const REREAD_DELAY = 50;

export interface TicketState {
  key: string;
  summary?: TicketSummary;
  /** Frontmatter of `ticket.md` over `relations.md`, plus `has_comments` and `theme` when comments were asked for. */
  state?: FolderState;
  /** Links to other tickets and comments, as the frontmatter of `relations.md` and `comments.md` has them. */
  counts?: { relationCount: number; commentCount: number };
  /** Why the state cannot be read. May quote the file. */
  problem?: string;
  /** As `problem`, but without anything the file holds. */
  reason?: string;
}

/** The comments file too: a damaged one makes the ticket damaged, whether a filter asks for comments or not. */
export const STATE_FILES = ["ticket.md", "relations.md", "comments.md"];

/** What the parser may find wrong with a frontmatter, in words that quote nothing. */
const PLAIN: Partial<Record<Diagnostic["rule"], string>> = {
  "conflict-marker": "git conflict markers",
  "frontmatter-missing": "the file does not start with a `---` frontmatter block",
  "size-limit": "the frontmatter is too large",
  "yaml-profile": "the frontmatter holds a line that is not allowed",
  "schema-value": "the frontmatter holds a value that is not allowed",
};

/** A diagnostic of the frontmatter whose message holds no file content. */
export const withoutContent = (d: Diagnostic): Diagnostic => ({ ...d, message: PLAIN[d.rule] ?? "the frontmatter cannot be parsed" });

/** Frontmatter values of a file as filters see them, or its first problem. */
export function frontmatterOf(files: FolderFiles, name: string): { data: Record<string, unknown>; problem?: Diagnostic } {
  const source = files[name];
  if (source === undefined) return { data: {} };
  const problem = conflictDiagnostic(source, name);
  if (problem) return { data: {}, problem };
  const { data, diagnostics } = parseFrontmatter(source, name);
  if (diagnostics.length > 0) return { data: {}, problem: diagnostics[0] };
  return { data: Object.fromEntries(Object.entries(data ?? {}).map(([k, v]) => [k, v === null ? "" : v])) };
}

const NO_DIRECTION: ReadonlySet<string> = new Set(coreKeys("relations"));

/** The targets of every relation, per direction as `relations.md` names it; the parent first, then the children. */
export function relationsIn(data: Record<string, unknown>): { rel: string; key: string }[] {
  const { parent, children, ...rest } = data;
  const links = Object.entries(rest).filter(([name]) => !NO_DIRECTION.has(name));
  return [["parent", parent ? [parent] : []] as const, ["child", children] as const, ...links].flatMap(([rel, targets]) =>
    Array.isArray(targets) ? targets.map((key) => ({ rel, key: String(key) })) : [],
  );
}

function stateIn(files: FolderFiles, rules: Rules, key: string, withComments: boolean): TicketState {
  if (files["ticket.md"] === undefined) return damaged(key, `tickets/${key} has no ticket.md`);
  const [ticket, relations, comments] = STATE_FILES.map((name) => frontmatterOf(files, name));
  const bad = ticket.problem ?? relations.problem ?? comments.problem;
  if (bad) {
    const at = `tickets/${key}/${bad.file}`;
    return damaged(key, `${at}: ${bad.message}`, `${at}${bad.line === undefined ? "" : `, line ${bad.line}`}: ${withoutContent(bad).message}`);
  }
  const state: FolderState = { ...relations.data, ...ticket.data };
  const commentCount = Number(comments.data.count ?? 0) || 0;
  if (withComments) {
    state.has_comments = commentCount > 0;
    state.theme = comments.data.themes ?? [];
  }
  const counts = { relationCount: relationsIn(relations.data).length, commentCount };
  return { key, state, counts, summary: { ...summaryOf(ticket.data, rules), key } };
}

const damaged = (key: string, problem: string, reason = problem): TicketState => ({ key, problem, reason });

/** A folder that cannot be read, as the state of its ticket. Its message names files only. */
function unreadFolder(key: string, error: unknown): TicketState {
  if (!(error instanceof TicketError) || error.code !== "validation-failed") throw error;
  return damaged(key, error.message);
}

/** The state of one ticket from its derived files; its events are not read. */
export function readState(op: Operation, rules: Rules, key: string, withComments: boolean): TicketState {
  let files: FolderFiles;
  try {
    files = op.readFolder(key, STATE_FILES);
  } catch (error) {
    return unreadFolder(key, error);
  }
  return stateIn(files, rules, key, withComments);
}

/** The system is short of something: no fault of the ticket that happened to be read. */
const SHORTAGE: ReadonlySet<unknown> = new Set(["EMFILE", "ENFILE", "ENOMEM"]);

const BATCH = 200;
/** Tickets read at once. Each has one file open at a time. */
export const PARALLEL_READS = 32;

/** Run for every item, a limited number at a time. The results, and the error if any, are those of one after another. */
async function inParallel<T, R>(op: Operation, items: readonly T[], run: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const failures: { at: number; error: unknown }[] = [];
  const work = async (): Promise<void> => {
    while (next < items.length && failures.length === 0) {
      const at = next++;
      try {
        op.checkpoint();
        if (at % BATCH === BATCH - 1) await op.breathe();
        results[at] = await run(items[at]);
      } catch (error) {
        failures.push({ at, error });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL_READS, items.length) }, work));
  op.checkpoint();
  if (failures.length > 0) throw failures.reduce((a, b) => (b.at < a.at ? b : a)).error;
  return results;
}

export interface StatesOptions {
  /** Default: every ticket. */
  keys?: readonly string[];
  /** Fill `has_comments` and `theme`. */
  withComments?: boolean;
  /** A ticket whose files the system does not let us read is damaged too, instead of an error of the whole call. */
  tolerant?: boolean;
}

/** States of the given tickets, in their order. A damaged one is read a second time after a moment before it counts as damaged. */
export async function readStates(op: Operation, rules: Rules, { keys = op.ticketKeys(), withComments = false, tolerant = false }: StatesOptions = {}): Promise<TicketState[]> {
  const read = async (key: string): Promise<TicketState> => {
    let files: FolderFiles;
    try {
      files = await op.readFolderAsync(key, STATE_FILES);
    } catch (error) {
      if (tolerant && error instanceof TicketError && error.code === "io" && !SHORTAGE.has(error.details.errno)) return damaged(key, `tickets/${key} cannot be read (${error.details.errno ?? "unknown error"})`);
      return unreadFolder(key, error);
    }
    return stateIn(files, rules, key, withComments);
  };
  const states = await inParallel(op, keys, read);
  const again = [...states.entries()].filter(([, s]) => s.problem !== undefined);
  if (again.length > 0) {
    await op.seams.clock.sleep(REREAD_DELAY, op.abortSignal);
    op.checkpoint();
    const second = await inParallel(op, again, ([, { key }]) => read(key));
    for (const [n, [i]] of again.entries()) states[i] = second[n];
  }
  for (const { key, problem } of states) if (problem !== undefined) op.warn(unreadable(key, problem));
  return states;
}

export const unreadable = (key: string, reason: string): TicketWarning => ({
  code: "ticket-unreadable",
  message: `${key} is left out: ${reason}`,
  key,
  reason,
});

const needsComments = (filters: readonly CompiledFilter[]): boolean => filters.some((f) => f.needsComments);

export async function list(op: Operation, options: ListOptions = {}): Promise<ListResult> {
  const filters = listFilters(options);
  const rules = loadRules(op);
  const compiled = compileFilters(op, rules, filters);
  const states = await readStates(op, rules, { withComments: needsComments(compiled) });
  const tickets = states.flatMap(({ state, summary }) => (state && summary && matches(state, compiled) ? [summary] : []));
  return { tickets, warnings: op.warnings };
}

// ── show ─────────────────────────────────────────────────────────────────────

/** Derived files that disagree with what the folder derives, by value. */
function staleFiles(files: FolderFiles, derived: Derived, rules: Rules): string[] {
  const canonical = (v: unknown): string =>
    JSON.stringify(Array.isArray(v) ? v.map((x) => (typeof x === "string" ? normalizeItem(nfc(x)) : x)) : typeof v === "string" ? comparable(v) : (v ?? ""));
  const expected: Record<string, Record<string, unknown> | undefined> = {
    "ticket.md": derived.ticket.frontmatter,
    "relations.md": derived.relations?.frontmatter,
    "comments.md": derived.comments?.frontmatter,
    "attachments.md": derived.attachments?.frontmatter,
  };
  const { roles } = rules.model;
  const hasTags = Object.hasOwn(rules.views.ticket.properties, roles.tags);
  return Object.entries(expected).flatMap(([name, values]) => {
    const source = files[name];
    if (source === undefined || values === undefined) return (source === undefined) === (values === undefined) ? [] : [name];
    const actual = parseFrontmatter(source).data ?? {};
    return Object.entries(values).some(([key, value]) => (key !== roles.tags || hasTags) && canonical(actual[key]) !== canonical(value)) ? [name] : [];
  });
}

interface Reading {
  files: FolderFiles;
  derived?: Derived;
  diagnostics: Diagnostic[];
  stale: string[];
}

function readTicket(op: Operation, rules: Rules, key: string): Reading {
  const files = op.readFolder(key);
  const { derived, diagnostics } = derive(files, rules.config);
  const relations = frontmatterOf(files, "relations.md").problem;
  const all = [...diagnostics, ...(relations ? [relations] : [])];
  // The core derives past these two; for a reader the first is no damage and the second is a half-written line.
  const lineEnd = files["events.jsonl"] && !files["events.jsonl"].endsWith("\n");
  if (lineEnd) all.push(...parseEvents(files["events.jsonl"] ?? "").diagnostics.filter((d) => d.rule === "event-parse" || d.rule === "event-schema"));
  const damaged = all.filter((d) => d.severity === "error" && d.rule !== "event-id-collision");
  const unique = [...new Map(damaged.map((d) => [`${d.rule} ${d.file} ${d.line}`, d])).values()];
  return { files, derived, diagnostics: inFolder(key, unique), stale: derived && unique.length === 0 ? staleFiles(files, derived, rules) : [] };
}

/** Hash of what `edit` may change or depends on: events, static frontmatter and description (design A4). */
export function revisionOf(files: FolderFiles, rules: Rules): string {
  const { data, body } = parseFrontmatter(files["ticket.md"] ?? "");
  const derived = derivedKeys(rules);
  const own = Object.entries(data ?? {}).filter(([key]) => !derived.has(key));
  const parts = [files["events.jsonl"] ?? "", JSON.stringify(own), descriptionOf(body)];
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export async function show(op: Operation, key: string): Promise<ShowResult> {
  checkKey(key);
  const rules = loadRules(op);
  if (!op.hasTicket(key)) throw new TicketError("unknown-key", `there is no ticket ${key}`, { key });
  let reading = attempt(() => readTicket(op, rules, key));
  if (reading instanceof TicketError || reading.diagnostics.length > 0 || reading.stale.length > 0) {
    // It may be a write in progress.
    if (reading instanceof TicketError && !isTransient(reading)) throw reading;
    await op.seams.clock.sleep(REREAD_DELAY, op.abortSignal);
    op.checkpoint();
    reading = attempt(() => readTicket(op, rules, key));
  }
  if (reading instanceof TicketError) throw reading;
  const { files, diagnostics, stale } = reading;
  if (diagnostics.length > 0) throw invalid(diagnostics);
  return shown(files, stale, rules, key);
}

export function attempt<T>(run: () => T): T | TicketError {
  try {
    return run();
  } catch (error) {
    if (error instanceof TicketError && error.code === "validation-failed") return error;
    throw error;
  }
}

/** May the ticket read well in a moment? A symlink is no race. */
export const isTransient = (error: TicketError): boolean => !(error.details.diagnostics as Diagnostic[] | undefined)?.some((d) => d.rule === "symlink");

const attachmentOf = (row: ReturnType<typeof rowsOf>[number]): TicketAttachment => ({
  id: row.id,
  file: row.file,
  location: row.location,
  size: row.size === undefined ? null : Number(row.size),
  type: row.type,
  sha256: row.sha256,
  author: row.author,
  created: secondOf(row.instant),
});

export { attachmentOf };

function shown(files: FolderFiles, stale: readonly string[], rules: Rules, key: string): ShowResult {
  // Regenerated, so that a stale derived file never shows through.
  const current = regenerate(files, rules.config, { schemas: rules.schemas }).files;
  const { data = {}, body } = parseFrontmatter(current["ticket.md"] ?? "");
  const { events } = parseEvents(files["events.jsonl"] ?? "");
  const fold = foldWith(events, rules.model);
  const derived = derivedKeys(rules);
  const warnings = stale.map((name): TicketWarning => {
    const file = `tickets/${key}/${name}`;
    return { code: "derived-stale", message: `${file} does not match the events; \`tix validate --fix-derived\` repairs it`, key, file };
  });
  return {
    ...summaryOf(data, rules),
    description: descriptionOf(body),
    fields: Object.fromEntries(Object.entries(data).filter(([name]) => !derived.has(name) && name !== "schema")),
    events: events.map(({ line: _line, instant: _instant, ...event }) => event as unknown as TicketEventRecord),
    relations: fold.relations.map(({ rel, key: target, url }) => ({ rel, key: target, ...(url === undefined ? {} : { url }) })),
    changes: fold.changes.map(({ change, path }) => ({ change, path })),
    prs: fold.prs,
    commits: fold.commits,
    comments: commentsOf(current).map((comment) => ({
      id: comment.id,
      author: comment.author,
      created: secondOf(comment.instant),
      themes: comment.themes,
      body: commentText(comment),
    })),
    attachments: rowsOf(current).map(attachmentOf),
    revision: revisionOf(files, rules),
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}
