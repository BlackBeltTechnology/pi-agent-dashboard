// The abstention floor of `context_search` (K9): pure helpers shared by the tool and `eval/calibrate-floor.ts`.
// Relevance is the negated score of a scope's FIRST returned hit (kb: lower score = more relevant), raw or
// divided by the query-term count. A scope abstains when that relevance is below its floor value; a floor
// value of 0 (the default everywhere) never abstains. No I/O here (the config layers are read in config.ts).
// See change: context-manager-kernel (task 10.4).

export type FloorNorm = "raw" | "per-term";

/** A scope's floor, as stored at `retrieval.floor.<scope>` in `context_manager.json`. */
export interface Floor {
  value: number;
  norm: FloorNorm;
}

/** Every scope's default: never abstain. */
export const NO_FLOOR: Floor = { value: 0, norm: "raw" };

/** The result text when every requested scope abstained (json: `[]`). */
export const NO_CONFIDENT_MATCH = "(no confident match)";

/** Query terms: runs of two or more Unicode letters/digits (kb's `rawTokens` shape, without folding or stopwords); at least 1. */
export function termCount(query: string): number {
  return Math.max(1, query.match(/[\p{L}\p{N}]{2,}/gu)?.length ?? 0);
}

/** Relevance of a scope's first hit for `query`: `-score`, divided by the term count under the `per-term` norm. */
export function relevanceOf(firstScore: number, query: string, norm: FloorNorm): number {
  const raw = -firstScore;
  return norm === "per-term" ? raw / termCount(query) : raw;
}

/** True when a scope with a non-empty list must abstain: a positive floor and a first hit strictly below it. */
export function abstains(firstScore: number | undefined, query: string, floor: Floor): boolean {
  if (firstScore === undefined || !(floor.value > 0)) return false;
  return relevanceOf(firstScore, query, floor.norm) < floor.value;
}

/** A well-formed floor from a parsed JSON value, else undefined (`norm` defaults to `raw`). */
export function parseFloor(value: unknown): Floor | undefined {
  if (value === null || typeof value !== "object") return undefined;
  const { value: v, norm } = value as { value?: unknown; norm?: unknown };
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return undefined;
  if (norm !== undefined && norm !== "raw" && norm !== "per-term") return undefined;
  return { value: v, norm: norm ?? "raw" };
}
