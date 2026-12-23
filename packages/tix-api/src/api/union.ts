/** Three-way merge of one ticket folder in memory: union by id, static fields per key (design D8). */
import { type AttachmentRow, parseAttachments } from "../format/attachments.js";
import { type Comment, parseComments } from "../format/comments.js";
import { conflictDiagnostic } from "../format/derive.js";
import { parseEvents, type TicketEvent } from "../format/events.js";
import type { FmValue, Frontmatter } from "../format/frontmatter.js";
import { parseFrontmatter } from "../format/frontmatter.js";
import type { FolderFiles } from "../format/index.js";
import type { Diagnostic } from "../format/rules.js";
import { inFolder } from "./operation.js";
import { descriptionOf } from "./render.js";
import type { ResolveConflict } from "./types.js";

/** One version of a folder: a side, or the merge base. */
export interface Version {
  exists: boolean;
  data: Frontmatter;
  description: string;
  /** Lines of `events.jsonl`, without their `\n`. */
  lines: { id: string; raw: string; event: TicketEvent }[];
  comments: Comment[];
  rows: AttachmentRow[];
}

const NOTHING: Version = { exists: false, data: {}, description: "", lines: [], comments: [], rows: [] };

/** Parse a version from its blobs. Any damage is a diagnostic: `resolve` cannot merge what it cannot read. */
export function parseVersion(key: string, files: FolderFiles | undefined): { version: Version; diagnostics: Diagnostic[] } {
  if (!files || Object.keys(files).length === 0) return { version: NOTHING, diagnostics: [] };
  const diagnostics: Diagnostic[] = [];
  const markdown = (name: string) => {
    const source = files[name];
    if (source === undefined) return undefined;
    const conflict = conflictDiagnostic(source, name);
    const parsed = parseFrontmatter(source, name);
    diagnostics.push(...(conflict ? [conflict] : parsed.diagnostics));
    return parsed;
  };
  const ticket = markdown("ticket.md");
  const commentsFile = markdown("comments.md");
  const attachmentsFile = markdown("attachments.md");
  const source = files["events.jsonl"] ?? "";
  const events = parseEvents(source);
  if (!events.complete) diagnostics.push(...events.diagnostics.filter((d) => d.rule !== "event-id-collision"));
  const comments = commentsFile ? parseComments(commentsFile.body, commentsFile.bodyLine) : undefined;
  const attachments = attachmentsFile ? parseAttachments(attachmentsFile.body, attachmentsFile.bodyLine) : undefined;
  diagnostics.push(...(comments?.diagnostics ?? []), ...(attachments?.diagnostics ?? []));
  const raw = source.split(/\r?\n/);
  return {
    version: {
      exists: true,
      data: ticket?.data ?? {},
      description: descriptionOf(ticket?.body ?? ""),
      lines: events.events.map((event) => ({ id: event.id, raw: raw[event.line - 1], event })),
      comments: comments?.comments ?? [],
      rows: attachments?.rows ?? [],
    },
    diagnostics: inFolder(key, diagnostics.filter((d) => d.severity === "error")),
  };
}

const canonicalLine = ({ line: _line, instant: _instant, ...fields }: TicketEvent): string =>
  JSON.stringify(Object.entries(fields).sort(([a], [b]) => (a < b ? -1 : 1)));

export interface Clash {
  id: string;
  kind: "event" | "comment" | "attachment";
}

export interface UnionResult {
  /** Items only the branch has. */
  lines: Version["lines"];
  comments: Comment[];
  rows: AttachmentRow[];
  /** Branch items whose id a different default-side item of the same kind has. */
  clashes: Clash[];
}

/** What the branch adds to the default side. A clashing item is part of the result, to be renamed or reported. */
export function branchOnly(defaultSide: Version, branch: Version): UnionResult {
  const clashes: Clash[] = [];
  const pick = <T extends { id: string }>(kind: Clash["kind"], theirs: readonly T[], ours: readonly T[], content: (item: T) => string): T[] => {
    const known = new Map<string, Set<string>>();
    for (const item of theirs) known.set(item.id, (known.get(item.id) ?? new Set()).add(content(item)));
    return ours.filter((item) => {
      const contents = known.get(item.id);
      if (!contents) return true;
      if (contents.has(content(item))) return false;
      clashes.push({ id: item.id, kind });
      return true;
    });
  };
  return {
    lines: pick("event", defaultSide.lines, branch.lines, (l) => canonicalLine(l.event)),
    comments: pick("comment", defaultSide.comments, branch.comments, (c) => c.block),
    rows: pick("attachment", defaultSide.rows, branch.rows, (r) => r.raw),
    clashes,
  };
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null) && (a === undefined) === (b === undefined);

/**
 * Merge the static keys and the description. `settled` is a version a human staged for this file: it decides a key
 * that both sides changed differently.
 */
export function mergeStatic(
  key: string,
  versions: Record<"base" | "defaultSide" | "branch", Pick<Version, "exists" | "data" | "description">>,
  derived: ReadonlySet<string>,
  settled: Pick<Version, "data" | "description"> | undefined,
): { data: Frontmatter; description: string; conflicts: ResolveConflict[] } {
  const { base, defaultSide, branch } = versions;
  if (!defaultSide.exists || !branch.exists) {
    const only = defaultSide.exists ? defaultSide : branch;
    return { data: { ...only.data }, description: only.description, conflicts: [] };
  }
  const conflicts: ResolveConflict[] = [];
  const merge = <T>(field: string, before: T | undefined, theirs: T | undefined, ours: T | undefined, staged: T | undefined): T | undefined => {
    if (same(theirs, ours) || same(ours, before)) return theirs;
    if (same(theirs, before)) return ours;
    if (settled) return staged;
    const file = `tickets/${key}/ticket.md`;
    conflicts.push({ key, file, field, message: `both sides changed \`${field}\` of ${file} differently; settle it in the file, stage it and run resolve again` });
    return theirs;
  };
  const data: Frontmatter = { ...defaultSide.data };
  for (const name of new Set([...Object.keys(defaultSide.data), ...Object.keys(branch.data), ...Object.keys(base.data)])) {
    if (derived.has(name)) continue;
    const value = merge<FmValue>(name, base.data[name], defaultSide.data[name], branch.data[name], settled?.data[name]);
    if (value === undefined) delete data[name];
    else data[name] = value;
  }
  const description = merge("description", base.exists ? base.description : undefined, defaultSide.description, branch.description, settled?.description) ?? "";
  return { data, description, conflicts };
}
