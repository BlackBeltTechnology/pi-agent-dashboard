// Forked from pi-blackhole v0.6.0 src/core/format-recall.ts (MIT, © 2026 k0valik).

import { capRecallBlocks } from "./recall-budget.js";
import type { FileMatch, SearchHit, TouchedFile } from "./search-entries.js";

// ── Path shortening ───────────────────────────────────────────────────────

export const plural = (count: number, singular: string, pluralForm = `${singular}s`): string =>
  `${count} ${count === 1 ? singular : pluralForm}`;

const CWD = process.cwd();

/**
 * Shorten an absolute file path for display:
 * - If within cwd, return `./relative/path`
 * - Otherwise, show last 3 path components with `.../` prefix
 * - Short paths (≤3 components) returned as-is
 */
export function shortPath(fullPath: string): string {
  // Normalize backslashes to forward slashes for cross-platform path handling
  const normalized = fullPath.replace(/\\/g, "/");
  const cwdNormalized = CWD.replace(/\\/g, "/");
  if (normalized.startsWith(`${cwdNormalized}/`)) {
    return `.${normalized.slice(cwdNormalized.length)}`;
  }
  const parts = normalized.split("/");
  if (parts.length > 3) {
    return `.../${parts.slice(-3).join("/")}`;
  }
  return normalized;
}

// ── File indicator formatting ─────────────────────────────────────────────

/** Render one file indicator line with shortened path. */
function formatFileMatch(fm: FileMatch, index: number, isQuery: boolean): string {
  const label = isQuery
    ? fm.lineCount === 1
      ? "match"
      : "matches"
    : fm.lineCount === 1
      ? "line"
      : "lines";
  const displayPath = shortPath(fm.path);
  let line = `  [${fm.toolName}] ${displayPath} — ${fm.lineCount} ${label}    use #${index}:${fm.path}`;
  if (fm.snippet) {
    line += `\n    | ${fm.snippet}`;
  }
  return line;
}

// ── Touched file output ───────────────────────────────────────────────────

const TOUCHED_PAGE_SIZE = 5;

export const formatTouchedFile = (tf: TouchedFile): string => {
  const displayPath = shortPath(tf.path);
  const indices = tf.entries.map((e) => `#${e.index} (${e.toolName})`).join(", ");
  return `  ${displayPath}    ${indices}`;
};

/** Footer hint used when more touched files exist on later pages. */
export const touchedPageFooter = (currentPage: number, totalPages: number): string =>
  currentPage < totalPages ? `Use page:${currentPage + 1} for more results` : "";

/**
 * Format aggregated "files touched" output.
 *
 * When `budget > 0`, per-file lines are capped entry-aware (trailing files
 * dropped first, header kept) with a continuation hint.
 */
export function formatTouchedOutput(
  touched: TouchedFile[],
  page?: number,
  pageSize?: number,
  budget?: number,
): string {
  if (touched.length === 0) {
    return "No file operations found in session history.";
  }

  const ps = pageSize ?? TOUCHED_PAGE_SIZE;
  const totalPages = Math.ceil(touched.length / ps);
  const currentPage = Math.max(1, page ?? 1);
  const start = (currentPage - 1) * ps;
  const pageFiles = touched.slice(start, start + ps);

  const header =
    totalPages > 1
      ? `Page ${currentPage}/${totalPages} (${plural(touched.length, "file", "files")} total)`
      : `${plural(touched.length, "file", "files")} touched`;

  const footer = touchedPageFooter(currentPage, totalPages);

  if (budget !== undefined && budget > 0) {
    const capped = capRecallBlocks({
      header: `${header}:`,
      entryBlocks: pageFiles.map(formatTouchedFile),
      tailBlocks: footer ? [`--- ${footer} ---`] : undefined,
      budget,
    });
    return capped.text;
  }

  const lines = pageFiles.map(formatTouchedFile);
  let result = `${header}:\n\n${lines.join("\n")}`;
  if (footer) result += `\n\n--- ${footer} ---`;
  return result;
}

export const formatRecallEntry = (e: SearchHit, query?: string): string => {
  const rawBody = query && e.snippet ? e.snippet : e.summary;
  const body = rawBody.trim() ? rawBody : "(empty entry)";
  const coverage =
    query && e.matchCount !== undefined && e.termCount !== undefined && e.matchCount < e.termCount
      ? ` (${e.matchCount}/${e.termCount} terms)`
      : "";
  let line = `#${e.index} [${e.role}]${coverage}`;

  // Entry text on next line if it's long or has fileMatches
  if (e.fileMatches?.length) {
    line += `\n  ${body}`;
    // Only show top 3 file matches
    const isQuery = Boolean(query);
    const topFileMatches = e.fileMatches.slice(0, 3);
    for (const fm of topFileMatches) {
      line += `\n${formatFileMatch(fm, e.index, isQuery)}`;
    }
    if (e.fileMatches.length > 3) {
      const more = e.fileMatches.length - 3;
      line += `\n  ...(${more} more ${more === 1 ? "file match" : "file matches"})`;
    }
  } else if (e.files?.length) {
    // Fallback: entries without fileMatches (e.g. expand-only path) still have
    // the legacy .files array from renderMessage — show it in old format.
    const fileSuffix = ` files:[${e.files.join(", ")}]`;
    line += `${fileSuffix} ${body}`;
  } else {
    line += ` ${body}`;
  }

  return line;
};

export const formatRecallOutput = (
  entries: SearchHit[],
  query?: string,
  headerOverride?: string,
): string => {
  if (entries.length === 0) {
    return query
      ? `No matches for "${query}" in session history.`
      : "No entries in session history.";
  }

  const header = headerOverride
    ? `${headerOverride} for "${query}":`
    : query
      ? `Found ${plural(entries.length, "match", "matches")} for "${query}":`
      : `Session history (${plural(entries.length, "entry", "entries")}):`;

  const lines = entries.map((e) => formatRecallEntry(e, query));

  return `${header}\n\n${lines.join("\n\n")}`;
};
