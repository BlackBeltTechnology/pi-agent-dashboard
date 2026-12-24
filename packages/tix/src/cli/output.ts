/**
 * Text for people. Titles, comments and descriptions come from whoever could write to the repository, so nothing that
 * a terminal obeys or that hides text gets through.
 */
import { stripVTControlCharacters } from "node:util";
import type {
  BoardTicket,
  FollowUp,
  ResolveConflict,
  SearchHit,
  ShowResult,
  TicketDiagnostic,
  TicketError,
  TicketSummary,
  TicketWarningOrDiagnostic,
} from "@blackbelt-technology/tix-api/api";

/**
 * Strings a terminal acts on (title, hyperlink, clipboard, …), from their introducer to their end. Node 22's
 * `stripVTControlCharacters` leaves parts of them behind.
 */
const CONTROL_STRING = /(?:\u001B[\]PX^_]|[\u0090\u0098\u009D-\u009F])[^\u0007\u001B\u0080-\u009F]*(?:\u0007|\u001B\\|\u009C)/g;

const withoutSequences = (text: string): string => stripVTControlCharacters(text.replace(CONTROL_STRING, ""));

/** One line without escape sequences, control characters and invisible characters. */
export const plainLine = (text: string): string => withoutSequences(text).replace(/[\s\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ").trim();

/** As `plainLine` for each line of a longer text; indentation and the joiners of emoji and scripts are kept. */
const plainText = (text: string): string =>
  withoutSequences(text)
    .replaceAll("\r\n", "\n")
    .replace(/[^\S\n\t ]|(?![\n\t])\p{Cc}|(?![\u200C\u200D])\p{Cf}/gu, " ")
    .trimEnd();

/** At most `length` code points, the last one `…` when something was cut. */
function cut(text: string, length: number): string {
  const points = [...text];
  return points.length <= length ? text : `${points.slice(0, length - 1).join("")}…`;
}

const orDash = (text: string): string => plainLine(text) || "-";

export const ticketLine = (t: TicketSummary | BoardTicket): string => [t.key, orDash(t.status), orDash(t.priority), orDash(t.assignee), plainLine(t.title)].join("  ");

export function ticketTable(tickets: readonly TicketSummary[]): string {
  if (tickets.length === 0) return "no ticket found";
  const rows = tickets.map((t) => [t.key, orDash(t.status), orDash(t.priority), orDash(t.assignee), plainLine(t.title)]);
  const widths = [0, 1, 2, 3].map((column) => rows.reduce((widest, row) => Math.max(widest, row[column].length), 0));
  return rows.map((row) => row.map((cell, i) => cell.padEnd(widths[i] ?? 0)).join("  ")).join("\n");
}

/** One line per hit (spec "Search text cleaned for output"). */
export function hitLines(hits: readonly SearchHit[]): string {
  if (hits.length === 0) return "no ticket found";
  return hits.map((h) => [plainLine(h.key), orDash(h.status), orDash(h.assignee), cut(plainLine(h.title), 200), cut(plainLine(h.snippet), 300)].join("  ")).join("\n");
}

export function ticketPage(t: ShowResult): string {
  const facts: [string, string][] = [
    ["type", t.type],
    ["priority", t.priority],
    ["status", t.resolution ? `${t.status} (${t.resolution})` : t.status],
    ["assignee", t.assignee],
    ["reporter", t.reporter],
    ["parent", t.parent],
    ["rank", t.rank === null ? "" : String(t.rank)],
    ["components", t.components.join(", ")],
    ["modules", t.modules.join(", ")],
    ["labels", t.labels.join(", ")],
    ["fix versions", t.fixVersions.join(", ")],
    ["created", t.created],
    ["updated", t.updated],
  ];
  const section = (title: string, lines: readonly string[]): string[] => (lines.length === 0 ? [] : ["", `${title}:`, ...lines.map((l) => `  ${l}`)]);
  return [
    `${t.key}  ${plainLine(t.title)}`,
    ...facts.filter(([, value]) => value !== "").map(([name, value]) => `${`${name}:`.padEnd(14)}${plainLine(value)}`),
    ...(t.description.trim() === "" ? [] : ["", plainText(t.description)]),
    ...section("relations", t.relations.map((r) => plainLine([r.rel, r.key, r.url ?? ""].join(" ")))),
    ...section("changes", t.changes.map((c) => plainLine(c.path))),
    ...section("pull requests", t.prs.map(plainLine)),
    ...section("commits", t.commits.map((c) => plainLine(`${c.commit} ${c.url}`))),
    ...section("attachments", t.attachments.map((a) => plainLine(`${a.id} ${a.file} ${a.location}`))),
    ...t.comments.flatMap((c) => ["", plainLine(`${c.id}  ${c.author}  ${c.created}${c.themes.length > 0 ? `  [${c.themes.join(", ")}]` : ""}`), plainText(c.body)]),
  ].join("\n");
}

const diagnosticLine = (d: TicketDiagnostic): string => plainLine(`${d.file}${d.line === undefined ? "" : `:${d.line}`}  ${d.rule}  ${d.message}`);

export const diagnosticLines = (diagnostics: readonly TicketDiagnostic[]): string[] => diagnostics.map((d) => `${d.severity}: ${diagnosticLine(d)}`);

export function warningLine(warning: TicketWarningOrDiagnostic): string {
  if ("rule" in warning && warning.rule !== undefined) return `warning: ${diagnosticLine(warning as TicketDiagnostic)}`;
  const { code, key, message, ...rest } = warning as { code: string; key?: string; message?: string };
  const about = message ?? Object.entries(rest).map(([name, value]) => `${name}: ${String(value)}`).join(", ");
  return `warning: ${plainLine([key, code, about].filter(Boolean).join("  "))}`;
}

export const followUpLines = (followUps: readonly FollowUp[]): string[] => followUps.map((f) => `to do: ${plainLine(`${f.message}: ${f.value}`)}`);

const conflictLine = (c: ResolveConflict): string => `conflict: ${plainLine([c.key, c.file, c.eventId ?? c.id ?? c.field, c.rule, c.message].filter(Boolean).join("  "))}`;

/** What stderr says about a failure: the message, then every detail a person can act on. */
export function errorLines({ message, code, details }: TicketError): string[] {
  const { diagnostics = [], conflicts = [], warnings = [], followUps = [], paths = [], retry, unstage, indexLock } = details;
  return [
    `error: ${plainLine(message)} (${code})`,
    ...diagnosticLines(diagnostics),
    ...conflicts.map(conflictLine),
    ...warnings.map(warningLine),
    ...followUpLines(followUps),
    ...paths.map((path) => `written: ${plainLine(path)}`),
    ...(unstage === undefined ? [] : [`to unstage: ${plainLine(unstage)}`]),
    ...(retry === undefined ? [] : [`to finish: ${plainLine(retry)}`]),
    ...(indexLock === undefined ? [] : [`left behind: ${plainLine(indexLock)} (remove it once no git process runs)`]),
  ];
}
