/** `attachments.md` body: one table, a row per attachment; and the Git LFS pointer format. */
import { compareIds, nfc, sanitizeFileName } from "./helpers.js";
import { type Diagnostic, diag, type RuleId } from "./rules.js";
import { ATTACHMENT_ID, parseInstant, urlProblem } from "./shapes.js";
import { toLf } from "./text.js";

const COLUMNS = ["id", "file", "location", "size", "type", "sha256", "author", "created"] as const;

export interface AttachmentRow {
  id: string;
  file: string;
  location: string;
  /** `undefined` when the cell is empty. */
  size?: bigint;
  type: string;
  sha256: string;
  author: string;
  instant: number;
  /** The file lives in the ticket folder (`attachments/…`), not at a URL or `repo:` reference. */
  stored: boolean;
  /** The row as written, without edge whitespace. */
  raw: string;
  /** 1-based file line. */
  line: number;
}

const REPO_LOCATION = /^repo:[^\s@|]+@[0-9a-f]{7,40}$/;

function cellsOf(row: string): string[] | undefined {
  if (!row.startsWith("|") || !/(?:^|[^\\])\|$/.test(row) || row.length < 2) return undefined;
  return row.slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim().replaceAll("\\|", "|"));
}

export interface ParsedAttachments {
  rows: AttachmentRow[];
  /** Body lines before the first row, table header included. */
  head: string[];
  diagnostics: Diagnostic[];
}

/** `body` is LF text whose first line is file line `bodyLine`. A malformed row is reported and left out. */
export function parseAttachments(body: string, bodyLine = 1, file = "attachments.md"): ParsedAttachments {
  const lines = body.split("\n");
  const diagnostics: Diagnostic[] = [];
  const rows: AttachmentRow[] = [];
  const isHeader = (line: string) => cellsOf(line.trim())?.join() === COLUMNS.join();
  const header = lines.findIndex(isHeader);
  const report = (rule: RuleId, index: number, message: string) =>
    diagnostics.push(diag(rule, file, message, { line: bodyLine + index }));

  const separator = lines[header + 1]?.trim() ?? "";
  if (header < 0 || cellsOf(separator)?.length !== COLUMNS.length || !/^[|\s:-]+$/.test(separator)) {
    report("attachment-row", Math.max(header, 0), `the table \`| ${COLUMNS.join(" | ")} |\` with its separator line is missing`);
    return { rows, head: lines, diagnostics };
  }
  const stray = lines.findIndex((l, i) => i < header && l.trim() !== "" && !(i === 0 && l.startsWith("# ")));
  if (stray >= 0) report("attachment-row", stray, "only a `# ` title may stand before the table");

  const seen = new Set<string>();
  for (let i = header + 2; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (raw === "") continue;
    const parsed = parseRow(raw);
    if ("rule" in parsed) {
      report(parsed.rule, i, parsed.message);
      continue;
    }
    if (seen.has(parsed.id)) report("id-duplicate", i, `the attachment id ${parsed.id} is used twice`);
    seen.add(parsed.id);
    rows.push({ ...parsed, raw, line: bodyLine + i });
  }
  return { rows, head: lines.slice(0, header + 2), diagnostics };
}

function parseRow(raw: string): Omit<AttachmentRow, "raw" | "line"> | { rule: RuleId; message: string } {
  const cells = cellsOf(raw);
  if (cells?.length !== COLUMNS.length) {
    return { rule: "attachment-row", message: `the row needs ${COLUMNS.length} cells between \`|\` (write \`|\` in a cell as \`\\|\`)` };
  }
  const [id, file, location, size, type, sha256, author, created] = cells.map(nfc);
  const bad = (message: string, rule: RuleId = "attachment-row") => ({ rule, message: `attachment ${id}: ${message}` });
  if (!ATTACHMENT_ID.test(id)) return bad("the id must be a-<6 Crockford base32> or digits", "id-invalid");
  if (file === "" || type === "" || author === "") return bad("`file`, `type` and `author` must be filled");
  const stored = location.startsWith("attachments/");
  if (stored) {
    const expected = `attachments/${id}-${sanitizeFileName(file)}`;
    if (location !== expected) return bad(`the location must be ${expected}`, "attachment-location");
  } else if (/^https?:/i.test(location) || (/^[a-z][a-z0-9+.-]*:/i.test(location) && !location.startsWith("repo:"))) {
    const url = urlProblem(location, true);
    if (url) return bad(`the location URL ${url}`, "url-invalid");
  } else if (!REPO_LOCATION.test(location) || location.slice(5).split("/").includes("..")) {
    return bad("the location must be attachments/<id>-<name>, repo:<path>@<sha> or an http(s) URL", "attachment-location");
  }
  if (!/^(?:0|[1-9]\d*)?$/.test(size)) return bad("`size` must be a byte count");
  if (!/^(?:[0-9a-f]{64})?$/.test(sha256)) return bad("`sha256` must be 64 lower-case hex digits");
  if (stored && (size === "" || sha256 === "")) return bad("a stored file needs `size` and `sha256`");
  const instant = parseInstant(created);
  if (instant === undefined || created.includes(".")) return bad("`created` must be YYYY-MM-DDTHH:MM:SSZ");
  return { id, file, location, ...(size === "" ? {} : { size: BigInt(size) }), type, sha256, author, instant, stored };
}

/** The body with its rows in canonical order; every other byte is kept. */
export function renderAttachments({ head, rows }: ParsedAttachments): string {
  const sorted = [...rows].sort((a, b) => a.instant - b.instant || compareIds(a.id, b.id));
  return `${[...head, ...sorted.map((r) => r.raw)].join("\n")}\n`;
}

export const MAX_POINTER_BYTES = 1024;

/** The oid and size of a Git LFS pointer, or `undefined` when the text is no pointer (so it is content). */
export function parseLfsPointer(source: string): { oid: string; size: bigint } | undefined {
  const lines = toLf(source).split("\n");
  if (!/^version https?:\/\/\S+$/.test(lines[0])) return undefined;
  const value = (key: string) => lines.find((l) => l.startsWith(`${key} `))?.slice(key.length + 1);
  const oid = /^sha256:([0-9a-f]{64})$/.exec(value("oid") ?? "")?.[1];
  const size = value("size");
  return oid && size && /^\d+$/.test(size) ? { oid, size: BigInt(size) } : undefined;
}
