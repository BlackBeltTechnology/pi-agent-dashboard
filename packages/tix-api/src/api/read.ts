/** `list`, `show`, and the folder states every reader shares (spec "Querying tickets", "Damaged tickets on read"). */
import { createHash } from "node:crypto";
import { derive, type Derived, regenerate } from "../format/derive.js";
import { foldWith, parseEvents } from "../format/events.js";
import { comparable, normalizeItem, parseFrontmatter } from "../format/frontmatter.js";
import { nfc } from "../format/helpers.js";
import { conflictDiagnostic } from "../format/derive.js";
import type { FolderFiles, FolderState } from "../format/index.js";
import type { Diagnostic } from "../format/rules.js";
import { invalid, TicketError } from "./errors.js";
import { compileFilters, type CompiledFilter, listFilters, matches } from "./filters.js";
import { commentsOf, derivedKeys, rowsOf, summaryOf } from "./folder.js";
import { checkKey, checkOptions } from "./guards.js";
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
  /** Why the state cannot be read. */
  problem?: string;
}

const STATE_FILES = ["ticket.md", "relations.md"];

/** Frontmatter values of a file as filters see them, or its first problem. */
function frontmatterOf(files: FolderFiles, name: string): { data: Record<string, unknown>; problem?: Diagnostic } {
  const source = files[name];
  if (source === undefined) return { data: {} };
  const problem = conflictDiagnostic(source, name);
  if (problem) return { data: {}, problem };
  const { data, diagnostics } = parseFrontmatter(source, name);
  if (diagnostics.length > 0) return { data: {}, problem: diagnostics[0] };
  return { data: Object.fromEntries(Object.entries(data ?? {}).map(([k, v]) => [k, v === null ? "" : v])) };
}

/** The state of one ticket from its derived files; its events are not read. */
export function readState(op: Operation, rules: Rules, key: string, withComments: boolean): TicketState {
  let files: FolderFiles;
  try {
    files = op.readFolder(key, withComments ? [...STATE_FILES, "comments.md"] : STATE_FILES);
  } catch (error) {
    if (!(error instanceof TicketError) || error.code !== "validation-failed") throw error;
    return { key, problem: error.message };
  }
  if (files["ticket.md"] === undefined) return { key, problem: `tickets/${key} has no ticket.md` };
  const [ticket, relations, comments] = ["ticket.md", "relations.md", "comments.md"].map((name) => frontmatterOf(files, name));
  const bad = ticket.problem ?? relations.problem ?? comments.problem;
  if (bad) return { key, problem: `tickets/${key}/${bad.file}: ${bad.message}` };
  const state: FolderState = { ...relations.data, ...ticket.data };
  if (withComments) {
    state.has_comments = Number(comments.data.count ?? 0) > 0;
    state.theme = comments.data.themes ?? [];
  }
  return { key, state, summary: { ...summaryOf(ticket.data, rules), key } };
}

const BATCH = 200;

/** States of the given tickets (default: all). A damaged one is read a second time after a moment before it counts as damaged. */
export async function readStates(op: Operation, rules: Rules, withComments: boolean, keys = op.ticketKeys()): Promise<TicketState[]> {
  const states: TicketState[] = [];
  for (const [i, key] of keys.entries()) {
    if (i % BATCH === BATCH - 1) await op.breathe();
    states.push(readState(op, rules, key, withComments));
  }
  if (states.some((s) => s.problem !== undefined)) {
    await op.seams.clock.sleep(REREAD_DELAY, op.abortSignal);
    op.checkpoint();
    for (const [i, { key, problem }] of states.entries()) if (problem !== undefined) states[i] = readState(op, rules, key, withComments);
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
  const states = await readStates(op, rules, needsComments(compiled));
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
    // A symlink is no race. Everything else may be a write in progress.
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

function attempt<T>(run: () => T): T | TicketError {
  try {
    return run();
  } catch (error) {
    if (error instanceof TicketError && error.code === "validation-failed") return error;
    throw error;
  }
}

const isTransient = (error: TicketError): boolean => !(error.details.diagnostics as Diagnostic[] | undefined)?.some((d) => d.rule === "symlink");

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

export function checkShowOptions(options: unknown): void {
  checkOptions(options, ["signal"], "the call");
}
