/**
 * Query-text validation for `codegraph explore`. argv-only spawning stops shell
 * metacharacters but NOT a query that starts with `-`/`--` (the CLI would consume it
 * as its own flag) — so the driver also puts a `--` before the query, bounds its
 * length and rejects NUL.
 *
 * See change: add-codegraph-code-plane (task 2.2).
 */
export const MAX_QUERY_LENGTH = 2_000;

export type QueryCheck = { ok: true; query: string } | { ok: false; reason: string };

export function validateQuery(query: unknown): QueryCheck {
  if (typeof query !== "string") return { ok: false, reason: "query must be a string" };
  if (query.includes("\0")) return { ok: false, reason: "query contains a NUL byte" };
  const q = query.trim();
  if (!q) return { ok: false, reason: "query is empty" };
  if (q.length > MAX_QUERY_LENGTH) return { ok: false, reason: `query exceeds ${MAX_QUERY_LENGTH} characters` };
  return { ok: true, query: q };
}
