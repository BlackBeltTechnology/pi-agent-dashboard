/**
 * Seeds the 45k-message Hermes replica DB shared by `retrievers-perf.test.ts` (blocking: functional
 * outcomes at scale) and `retrievers-perf.budget.test.ts` (timed copy). See change: migrate-budget-assertions
 * (B-memeval-01, B-memeval-02).
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { searchSessionsReplica } from "../../retrievers/hermes-session-search.js";
import { HERMES_SCHEMA_SQL } from "./hermes-db.js";

export const PERF_BASE = Date.parse("2026-01-01T00:00:00.000Z");

/** One session, `n` messages: 8 old long rows rank last in BM25; every later row is short and ranks first. */
export function seedHermesPerfDb(n = 45_000): DatabaseSync {
  const dir = mkdtempSync(join(tmpdir(), "perf-"));
  const db = new DatabaseSync(join(dir, "sessions.db"));
  db.exec(HERMES_SCHEMA_SQL);
  db.prepare("INSERT INTO sessions (id, project, cwd, started_at) VALUES ('s1', 'synth', '/x', '2026-01-01T00:00:00.000Z')").run();
  const ins = db.prepare("INSERT INTO messages (id, session_id, role, content, timestamp) VALUES (?, 's1', 'user', ?, ?)");
  db.exec("BEGIN");
  for (let i = 0; i < n; i++) {
    const content = i < 8 ? `kaboomx ${"padding words that dilute the match ".repeat(20)} ${i}` : "kaboomx";
    ins.run(`m${i}`, content, new Date(PERF_BASE + i * 60_000).toISOString());
  }
  db.exec("COMMIT");
  return db;
}

/** First query (all rows eligible) and the widening query (only the 8 old rows eligible). */
export const Q1_AS_OF = "3000-01-01T00:00:00.000Z";
export const q2AsOf = (): string => new Date(PERF_BASE + 8 * 60_000).toISOString();

export function runQuery(db: DatabaseSync, asOf: string) {
  return searchSessionsReplica(db, "kaboomx", { project: "synth", asOf, limit: 10 }, "bm25");
}
