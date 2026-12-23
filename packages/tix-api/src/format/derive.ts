/**
 * Derivation of a ticket folder: events + static content + `config.yaml` → derived keys and files
 * (spec "Derived files agree with their folder"). Reads nothing but its arguments, never a neighbour folder.
 */
import { type AttachmentRow, type ParsedAttachments, parseAttachments, renderAttachments } from "./attachments.js";
import { type ParsedComments, parseComments, renderComments } from "./comments.js";
import type { FolderState } from "./conditions.js";
import { type ConfigModel, configModel, sortedUnique, strings, type TicketConfig } from "./config.js";
import { type Fold, foldWith, type ParsedEvents, parseEvents } from "./events.js";
import {
  comparable,
  emitFrontmatter,
  type FmValue,
  type Frontmatter,
  normalizeItem,
  type ParsedFrontmatter,
  parseFrontmatter,
} from "./frontmatter.js";
import { compareKeys, nfc, slug } from "./helpers.js";
import { type Diagnostic, diag } from "./rules.js";
import { bundledSchema, coreKeys, type JsonObject, type Kind, propertiesOf } from "./schemas.js";
import { formatDate, formatInstant, isCalendarDate, RELATION_NAME } from "./shapes.js";
import { MAX_FILE_BYTES } from "./source.js";
import { fencedLines, findConflict, toLf } from "./text.js";
import { checkFrontmatter, schemaView } from "./validate.js";

/** The text files of one ticket folder, by file name. */
export type FolderFiles = Partial<Record<string, string>>;

export interface DeriveOptions {
  /** The repo's own schemas, compiled once per object, so do not change one after passing it in; they place derived keys among repo-owned ones. Default: the bundled templates. */
  schemas?: Partial<Record<Kind, unknown>>;
}

export const MAX_INTEGER = 9_007_199_254_740_991n;

/** The derived parts of a folder. `relations` / `comments` / `attachments` are absent when the file must not exist. */
export interface Derived {
  ticket: { frontmatter: Frontmatter; facts: string; parentLine?: string };
  relations?: { frontmatter: Frontmatter; body: string };
  comments?: { frontmatter: Frontmatter };
  attachments?: { frontmatter: Frontmatter };
}

/** A parsed folder: what both derivation and the tree check start from. */
export interface Folder {
  key: string;
  ticket: ParsedFrontmatter;
  events: ParsedEvents;
  /** Only compared with, never derived from. */
  relations?: ParsedFrontmatter;
  comments?: { fm: ParsedFrontmatter; body: ParsedComments };
  attachments?: { fm: ParsedFrontmatter; body: ParsedAttachments };
}

/** Values of the static list roles, which are sets: the folder must hold them sorted and unique. */
export const SET_ROLES = ["components", "referenced_modules", "labels", "fix_versions", "aliases"] as const;

const items = (values: Iterable<string>): string[] => [...values].map((v) => normalizeItem(nfc(v))).filter(Boolean);
const tags = (prefix: string, values: readonly string[]): string[] =>
  sortedUnique(values.map(slug).filter(Boolean)).map((s) => `${prefix}:${s}`);

export function deriveFolder(folder: Folder, fold: Fold, model: ConfigModel): Derived {
  const { key } = folder;
  const comments = folder.comments?.body.comments ?? [];
  const rows = folder.attachments?.body.rows ?? [];
  const instants = [fold.latest, ...comments.map((c) => c.instant), ...rows.map((r) => r.instant)];
  const latest = instants.reduce<number | undefined>((a, b) => (b === undefined ? a : Math.max(a ?? b, b)), undefined);

  const staticValue = (name: string): unknown => folder.ticket.data?.[name];
  const { roles } = model;
  const mirrored = [
    ...tags("component", strings(staticValue(roles.components))),
    ...tags("module", strings(staticValue(roles.referenced_modules))),
    ...tags("label", strings(staticValue(roles.labels))),
  ];
  const created = fold.create ? formatInstant(fold.create.instant) : staticValue("created");
  const facts = [
    created && `Created ${created}`,
    latest !== undefined && `Updated ${formatInstant(latest)}`,
    fold.resolvedAt !== undefined && `Resolved ${formatInstant(fold.resolvedAt)}`,
  ];

  return {
    ticket: {
      frontmatter: {
        [roles.tags]: mirrored,
        ...(fold.create ? { created: formatDate(fold.create.instant) } : {}),
        parent: fold.parent,
        status: fold.status,
        status_category: fold.status_category,
        resolution: comparable(fold.resolution),
        assignee: comparable(fold.assignee),
        updated: latest === undefined ? "" : formatDate(latest),
        resolved: fold.resolvedAt === undefined ? "" : formatDate(fold.resolvedAt),
      },
      facts: facts.filter(Boolean).join(" · "),
      ...(fold.parent ? { parentLine: `Parent: [${fold.parent}](../${fold.parent}/ticket.md)` } : {}),
    },
    ...deriveRelations(key, fold, model),
    ...(comments.length > 0 ? { comments: { frontmatter: deriveComments(key, comments) } } : {}),
    ...(rows.length > 0 ? { attachments: { frontmatter: deriveAttachments(key, rows) } } : {}),
  };
}

function deriveRelations(key: string, fold: Fold, model: ConfigModel): Pick<Derived, "relations"> {
  const { relations, changes, prs, commits } = fold;
  if (relations.length + changes.length + prs.length + commits.length === 0) return {};
  const link = (k: string, url?: string) => `[${k}](${model.isLocal(k) || !url ? `../${k}/ticket.md` : url})`;
  const parent = relations.find((r) => r.rel === "parent");
  const children = relations.filter((r) => r.rel === "child");
  const links = relations.filter((r) => r.rel !== "parent" && r.rel !== "child");
  const byDirection = new Map<string, string[]>();
  for (const { rel, key: target } of links) {
    const targets = byDirection.get(rel);
    if (targets) targets.push(target);
    else byDirection.set(rel, [target]);
  }
  const sections: [title: string, lines: string[]][] = [
    ["Parent", parent ? [link(parent.key, parent.url)] : []],
    ["Children", children.map((c) => `- ${link(c.key, c.url)}`)],
    ["Links", table("relation | key", links.map((l) => `| ${l.rel} | ${link(l.key, l.url)} |`))],
    [
      "Changes",
      table("change | proposal", changes.map((c) => `| ${cell(c.change)} | [${c.path}/proposal.md](../../${c.path}/proposal.md) |`)),
    ],
    ["Pull requests", prs.map((pr) => `- ${pr}`)],
    ["Commits", commits.map((c) => `- [${c.commit}](${c.url})`)],
  ];
  const body = [`# Relations of ${key}`];
  for (const [title, lines] of sections) if (lines.length > 0) body.push("", `## ${title}`, lines.join("\n"));
  return {
    relations: {
      frontmatter: {
        schema: "relations",
        key,
        parent: fold.parent,
        children: children.map((c) => c.key),
        changes: items(changes.map((c) => c.path)),
        prs: items(prs),
        commits: commits.map((c) => c.commit),
        ...Object.fromEntries(byDirection),
      },
      body: `${body.join("\n")}\n`,
    },
  };
}

const table = (header: string, rows: string[]): string[] => (rows.length > 0 ? [`| ${header} |`, "|---|---|", ...rows] : []);

/** A change name is free text in an event. Escape all punctuation that Markdown, HTML or autolinking could act on. */
const cell = (s: string): string =>
  s.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ").replace(/[!-,:;<=>?@[\\\]^`{|}~]/g, "\\$&");

function deriveComments(key: string, comments: ParsedComments["comments"]): Frontmatter {
  const themes = sortedUnique(items(comments.flatMap((c) => c.themes)));
  const dates = comments.map((c) => c.instant).sort((a, b) => a - b);
  return {
    schema: "comments",
    key,
    title: `Comments on ${key}`,
    count: comments.length,
    authors: sortedUnique(items(comments.map((c) => c.author))),
    themes,
    tags: tags("theme", themes),
    first: formatDate(dates[0]),
    last: formatDate(dates[dates.length - 1]),
  };
}

export const totalBytes = (rows: readonly AttachmentRow[]): bigint => rows.reduce((sum, r) => sum + (r.size ?? 0n), 0n);

function deriveAttachments(key: string, rows: readonly AttachmentRow[]): Frontmatter {
  return {
    schema: "attachments",
    key,
    count: rows.length,
    mimes: sortedUnique(items(rows.map((r) => r.type))),
    total_bytes: Number(totalBytes(rows)),
  };
}

// ── folder API ───────────────────────────────────────────────────────────────

/** Conflict markers in frontmatter or outside fenced code, as a diagnostic. */
export function conflictDiagnostic(text: string, file: string): Diagnostic | undefined {
  if (!text.includes("<<<<<<< ")) return undefined;
  const lines = toLf(text).split("\n");
  const close = lines[0] === "---" ? lines.indexOf("---", 1) : -1;
  const fenced = [...new Array(close + 1).fill(false), ...fencedLines(lines.slice(close + 1))];
  const at = findConflict(lines, fenced);
  return at && diag("conflict-marker", file, "git conflict markers", { line: at[0] + 1 });
}

export const DERIVED_TICKET_KEYS = "parent status status_category resolution assignee updated resolved".split(" ");
/** `push(...items)` passes every item as an argument, which overflows the stack for long lists. */
function append<T>(list: T[], items: readonly T[]): void {
  for (const item of items) list.push(item);
}

const BLOCKING = new Set(["frontmatter-parse", "frontmatter-missing", "size-limit", "conflict-marker"]);

interface LoadedFolder {
  folder?: Folder;
  fold?: Fold;
  derived?: Derived;
  diagnostics: Diagnostic[];
}

function loadAndDerive(files: FolderFiles, config: TicketConfig): LoadedFolder {
  const diagnostics: Diagnostic[] = [];
  const names = ["ticket.md", "events.jsonl", "comments.md", "attachments.md"];
  const texts = names.map((name) => files[name]);
  const [ticketText, eventsText, commentsText, attachmentsText] = texts;
  const tooLong = names.find((_, i) => (texts[i]?.length ?? 0) > MAX_FILE_BYTES);
  if (tooLong) return { diagnostics: [diag("size-limit", tooLong, `the file is longer than ${MAX_FILE_BYTES} characters`)] };
  if (ticketText === undefined || eventsText === undefined) {
    const missing = ticketText === undefined ? "ticket.md" : "events.jsonl";
    return { diagnostics: [diag("layout-missing-entry", missing, `the folder has no ${missing}`)] };
  }
  const model = configModel(config);
  const load = (text: string, file: string, derivedKeys: ReadonlySet<string>): ParsedFrontmatter => {
    const conflict = conflictDiagnostic(text, file);
    const parsed = parseFrontmatter(text, file);
    // A derived value that cannot be read is written anew. A static one would be lost, so it stops derivation.
    const bad = parsed.entries.filter((e) => e.bad);
    const replaceable = bad.length > 0 && bad.every((e) => derivedKeys.has(e.key));
    append(diagnostics, conflict ? [conflict] : parsed.diagnostics.filter((d) => !replaceable || BLOCKING.has(d.rule)));
    return parsed;
  };
  const ticket = load(ticketText, "ticket.md", new Set([...DERIVED_TICKET_KEYS, model.roles.tags]));
  const events = parseEvents(eventsText);
  append(diagnostics, events.diagnostics.filter((d) => !events.complete || d.rule === "event-id-collision"));
  const folder: Folder = { key: String(ticket.data?.key ?? ""), ticket, events };
  const created = ticket.data?.created ?? "";
  if (!events.events.some((e) => e.op === "create") && created !== "" && !isCalendarDate(String(created))) {
    diagnostics.push(diag("schema-value", "ticket.md", `\`created: ${created}\` is no date`));
  }
  if (folder.key === "") diagnostics.push(diag("schema-missing-key", "ticket.md", "`key` is required"));
  if (commentsText !== undefined) {
    const fm = load(commentsText, "comments.md", new Set(coreKeys("comments")));
    const body = parseComments(fm.body, fm.bodyLine);
    folder.comments = { fm, body };
    if (body.strayLine !== undefined) {
      const message = "text before the first comment would be lost";
      diagnostics.push(diag("derived-mismatch", "comments.md", message, { line: body.strayLine }));
    }
  }
  if (attachmentsText !== undefined) {
    const fm = load(attachmentsText, "attachments.md", new Set(coreKeys("attachments")));
    const body = parseAttachments(fm.body, fm.bodyLine);
    folder.attachments = { fm, body };
    append(diagnostics, body.diagnostics);
    if (totalBytes(body.rows) > MAX_INTEGER) diagnostics.push(totalBytesDiagnostic(body.rows, "attachments.md"));
  }
  const stop = diagnostics.some((d) => d.severity === "error" && d.rule !== "event-id-collision");
  if (stop) return { diagnostics };
  const fold = foldWith(events.events, model);
  // An unresolved name is kept as written, and a relation name becomes a frontmatter key.
  const unsafe = fold.relations.find((r) => !RELATION_NAME.test(r.rel));
  if (unsafe) {
    const message = `${JSON.stringify(unsafe.rel)} is no relation name`;
    return { diagnostics: [...diagnostics, diag("name-unknown", "events.jsonl", message, { eventId: unsafe.eventId })] };
  }
  return { folder, fold, derived: deriveFolder(folder, fold, model), diagnostics };
}

export const totalBytesDiagnostic = (rows: readonly AttachmentRow[], file: string): Diagnostic =>
  diag("schema-value", file, `\`total_bytes\` is ${totalBytes(rows)}, more than ${MAX_INTEGER}`);

/** Derived values of a folder, or diagnostics alone when a source cannot be read. Never throws. */
export function derive(files: FolderFiles, config: TicketConfig): { derived?: Derived; diagnostics: Diagnostic[] } {
  const { derived, diagnostics } = loadAndDerive(files, config);
  return { ...(derived ? { derived } : {}), diagnostics };
}

/** Order frontmatter by the schema's `properties`; keys it does not know go last, in `rest` order. */
function orderKeys(data: Frontmatter, schema: unknown, kind: Kind): Frontmatter {
  const properties = Object.keys(propertiesOf(schema));
  const order = properties.length > 0 ? properties : coreKeys(kind);
  const rank = new Map(order.map((key, i) => [key, i]));
  const keys = Object.keys(data);
  keys.sort((a, b) => (rank.get(a) ?? order.length) - (rank.get(b) ?? order.length));
  return Object.fromEntries(keys.map((key) => [key, data[key]]));
}

/**
 * The canonical text of every Markdown file of a folder, derived parts recomputed and static content kept. A file
 * mapped to `null` must not exist. No files at all when a source cannot be read. Never throws.
 */
export function regenerate(
  files: FolderFiles,
  config: TicketConfig,
  options: DeriveOptions = {},
): { files: Record<string, string | null>; diagnostics: Diagnostic[] } {
  const { folder, derived, diagnostics } = loadAndDerive(files, config);
  if (!folder || !derived) return { files: {}, diagnostics };
  // A schema the checks refuse does not decide the key order either.
  const schemaOf = (kind: Kind): unknown => {
    const own = options.schemas?.[kind];
    return own !== undefined && schemaView(kind, own).trusted ? own : bundledSchema(kind);
  };
  const { roles } = configModel(config);

  const write = (kind: Kind, existing: Frontmatter, own: Frontmatter, body: string): string =>
    emitFrontmatter(orderKeys({ ...existing, ...own }, schemaOf(kind), kind)) + body;

  const staticData: Frontmatter = { ...folder.ticket.data };
  for (const role of SET_ROLES) {
    const value = staticData[roles[role]];
    if (isStringList(value)) staticData[roles[role]] = sortedUnique(items(value));
  }
  const ticketKeys = propertiesOf(schemaOf("ticket"));
  const own = { ...derived.ticket.frontmatter };
  // A repo may drop the `tags` role altogether.
  if (!Object.hasOwn(ticketKeys, roles.tags)) delete own[roles.tags];

  const out: Record<string, string | null> = {
    "ticket.md": write("ticket", staticData, own, renderTicketBody(folder.ticket, derived.ticket)),
    "relations.md": derived.relations
      ? emitFrontmatter(derived.relations.frontmatter) + derived.relations.body
      : null,
    "comments.md": null,
    "attachments.md": null,
  };
  if (folder.comments && derived.comments) {
    const body = renderComments(folder.key, folder.comments.body.comments);
    out["comments.md"] = write("comments", folder.comments.fm.data ?? {}, derived.comments.frontmatter, body);
  }
  if (folder.attachments && derived.attachments) {
    const body = renderAttachments(folder.attachments.body);
    out["attachments.md"] = write("attachments", folder.attachments.fm.data ?? {}, derived.attachments.frontmatter, body);
  }
  return { files: out, diagnostics };
}

const isStringList = (v: FmValue | undefined): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

/** A whole facts line, so that prose starting with one of its words is not taken for one. */
const FACTS_LINE =
  /^(?:Created \d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}Z)?(?: · Updated \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)?|Updated \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)(?: · Resolved \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)?$/;
const PARENT_LINE = /^Parent: \[[^\]]*\]\([^)]*\)$/;

/** The title line of a `ticket.md` body, if it has one, and the description below the derived lines. */
export function splitTicketBody(body: string): { titleLine?: string; description: string } {
  const lines = body.split("\n");
  let at = 0;
  const skipBlank = () => {
    while (at < lines.length && lines[at].trim() === "") at++;
  };
  skipBlank();
  const titled = lines[at]?.startsWith("# ") || lines[at] === "#";
  const titleLine = titled ? lines[at++] : undefined;
  skipBlank();
  // Only right below a facts line is a Parent line the derived one; elsewhere it is part of the description.
  if (FACTS_LINE.test((lines[at] ?? "").trimEnd())) {
    at++;
    if (PARENT_LINE.test((lines[at] ?? "").trimEnd())) at++;
  }
  return { titleLine, description: lines.slice(at).join("\n") };
}

/** `# <title>`, blank, facts, optional `Parent:` line, then the description as it was. */
function renderTicketBody(ticket: ParsedFrontmatter, derived: Derived["ticket"]): string {
  const { titleLine, description: rest } = splitTicketBody(ticket.body);
  const title = titleLine ?? `# ${ticket.data?.title ?? ""}`;
  const head = [title, "", derived.facts, ...(derived.parentLine ? [derived.parentLine] : [])].join("\n");
  if (rest.trim() === "") return `${head}\n`;
  return `${head}\n${rest.startsWith("\n") ? "" : "\n"}${rest}${rest.endsWith("\n") ? "" : "\n"}`;
}

/** Problems of the derived body lines of `ticket.md`, at most one per line kind. */
export function ticketBodyProblems(body: string, title: unknown, derived: Derived["ticket"]): string[] {
  const lines = body.split("\n");
  const problems: string[] = [];
  const heading = /^#(?: ([^]*))?$/.exec(lines[0]);
  const expectedTitle = typeof title === "string" ? title : "";
  const written = heading?.[1] ?? "";
  if (!heading || (written && expectedTitle && comparable(written) !== comparable(expectedTitle))) {
    problems.push("the first body line must be `# <title>`");
  }
  if (lines[1] !== "" || lines[2] !== derived.facts) {
    problems.push(`the facts line must stand after the title and one blank line and read \`${derived.facts}\``);
    return problems;
  }
  const at = derived.parentLine ? 4 : 3;
  if (derived.parentLine ? lines[3] !== derived.parentLine : PARENT_LINE.test(lines[3] ?? "")) {
    problems.push(derived.parentLine ? `the Parent line must read \`${derived.parentLine}\`` : "the Parent line must not exist");
  } else if ((lines[at] ?? "") !== "") problems.push("a blank line must follow the facts and Parent lines");
  return problems;
}

/**
 * The committed state of a folder, as filters and search weights see it: `ticket.md` frontmatter over `relations.md`
 * keys, not a fold. `undefined` with diagnostics when a block or a value cannot be read. Never throws.
 */
export function readFolderState(
  files: FolderFiles,
  _config: TicketConfig,
  options: DeriveOptions = {},
): { state?: FolderState; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = [];
  const read = (name: string, kind: Kind): JsonObject => {
    const text = files[name];
    if (text === undefined) return {};
    const parsed = parseFrontmatter(text, name);
    append(diagnostics, parsed.diagnostics);
    append(diagnostics, checkFrontmatter(kind, parsed, name, { schema: options.schemas?.[kind] }));
    return Object.fromEntries(Object.entries(parsed.data ?? {}).map(([k, v]) => [k, v === null ? "" : v]));
  };
  if (files["ticket.md"] === undefined) diagnostics.push(diag("layout-missing-entry", "ticket.md", "the folder has no ticket.md"));
  const relations = read("relations.md", "relations");
  const ticket = read("ticket.md", "ticket");
  if (diagnostics.length > 0) return { diagnostics };
  return { state: { ...relations, ...ticket }, diagnostics };
}
