/**
 * The ticket index: one entry per ticket in SQLite FTS5, one database per checkout in its git directory (design A5).
 * Derived data: whatever is wrong with the file, it is built again.
 */
import { join } from "node:path";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { conflictDiagnostic } from "../format/derive.js";
import { parseFrontmatter } from "../format/frontmatter.js";
import { TicketError } from "./errors.js";
import { commentsOf } from "./folder.js";
import type { Operation } from "./operation.js";
import { commentText, descriptionOf } from "./render.js";

/** Raise it with every change of the tables or of what goes into them. */
const LAYOUT = 1;
const RETRY = 25;
const BUSY_LIMIT = 2_000;
const BATCH = 100;

const TABLES = `
  CREATE TABLE ticket (id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, signature TEXT NOT NULL, title TEXT NOT NULL, problem TEXT);
  CREATE INDEX ticket_title ON ticket (title);
  CREATE VIRTUAL TABLE stemmed USING fts5(key, title, description, comments, tokenize = 'porter unicode61 remove_diacritics 2');
  CREATE VIRTUAL TABLE typed USING fts5(key, title, description, comments, content = '', contentless_delete = 1, prefix = '2 3', tokenize = 'unicode61 remove_diacritics 2');
`;

/** Lower case, no accents, single spaces: the form in which whole titles are compared. */
export const foldTitle = (text: string): string =>
  text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

const errorCode = (error: unknown): number => ((error as { errcode?: number }).errcode ?? 0) & 0xff;
const isBusy = (error: unknown): boolean => [5, 6].includes(errorCode(error));
/** `SQLITE_CORRUPT`, `SQLITE_NOTADB`, or a table that is not as this layout has it (`SQLITE_ERROR`). */
const isDamaged = (error: unknown): boolean => [1, 11, 26].includes(errorCode(error));

const isEnvironmental = (error: unknown): boolean => typeof (error as { errcode?: unknown }).errcode === "number" || typeof (error as { syscall?: unknown }).syscall === "string";

export interface TicketIndex {
  database: DatabaseSync;
  /** The index does not show the files as they are now. */
  stale: boolean;
  close(): void;
}

type Open = (path: string) => DatabaseSync;

/** Loaded by the first search, so that a write never needs it. */
async function sqlite(): Promise<Open> {
  const { DatabaseSync } = await import("node:sqlite");
  return (path) => new DatabaseSync(path);
}

/** Run with an index of the current files. A query that finds the file damaged is run again on a new one. */
export async function withIndex<T>(op: Operation, run: (index: TicketIndex) => Promise<T>): Promise<T> {
  for (const attempt of [0, 1]) {
    const index = await openIndex(op);
    try {
      // One snapshot from ranking to snippets, whatever other searches write meanwhile.
      index.database.exec("BEGIN");
      return await run(index);
    } catch (error) {
      if (attempt === 1 || error instanceof TicketError || !isDamaged(error)) throw error;
    } finally {
      index.close();
    }
    if (op.tree.gitDir !== undefined) removeFile(op, databasePath(op.tree.gitDir));
  }
  throw new Error("unreachable");
}

const databasePath = (gitDir: string): string => join(gitDir, "tix", "search.db");

async function openIndex(op: Operation): Promise<TicketIndex> {
  const open = await sqlite();
  if (op.tree.gitDir !== undefined) {
    const path = databasePath(op.tree.gitDir);
    for (const attempt of [0, 1]) {
      const index = await openFile(op, open, path).catch((error: unknown) => {
        // Anything but a failure of SQLite or the file system is a bug, not a reason to do without the file.
        if (!isEnvironmental(error)) throw error;
        if (attempt === 0 && isDamaged(error) && removeFile(op, path)) return "again" as const;
        // Not writable, full or damaged beyond repair: a private index gives the same answer.
        return undefined;
      });
      if (index === undefined) break;
      if (index !== "again") return index;
    }
  }
  const database = open(":memory:");
  try {
    database.exec(`${TABLES}PRAGMA user_version = ${LAYOUT}`);
    const stale = await bringUpToDate(op, database);
    return { database, stale, close: () => database.close() };
  } catch (error) {
    database.close();
    throw error;
  }
}

function removeFile(op: Operation, path: string): boolean {
  try {
    for (const suffix of ["", "-wal", "-shm"]) if (op.seams.fs.stat(`${path}${suffix}`)) op.seams.fs.unlink(`${path}${suffix}`);
    return true;
  } catch {
    return false;
  }
}

const versionOf = (database: DatabaseSync): number => Number((database.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);

/** `undefined` when there is no index yet and another process holds the file for too long. */
async function openFile(op: Operation, open: Open, path: string): Promise<TicketIndex | undefined> {
  const { fs, clock } = op.seams;
  fs.makeDirectory(join(path, ".."));
  const database = open(path);
  const deadline = clock.now() + BUSY_LIMIT;
  /** SQLite's own wait would block the thread, so a busy database is asked again from a timer. */
  const whenFree = async (run: () => void): Promise<boolean> => {
    for (;;) {
      op.checkpoint();
      try {
        run();
        return true;
      } catch (error) {
        if (!isBusy(error)) throw error;
        if (clock.now() >= deadline) return false;
      }
      await clock.sleep(RETRY, op.abortSignal);
    }
  };
  const close = () => database.close();
  try {
    database.exec("PRAGMA busy_timeout = 0");
    let version = -1;
    // Another version's index: start over in a new file.
    if (!(await whenFree(() => (version = versionOf(database))))) return void close();
    if (version !== LAYOUT) {
      if (version !== 0) throw Object.assign(new Error("another index layout"), { errcode: 26 });
      const ready = await whenFree(() => {
        database.exec("PRAGMA journal_mode = WAL");
        database.exec("BEGIN IMMEDIATE");
        try {
          if (versionOf(database) === 0) database.exec(`${TABLES}PRAGMA user_version = ${LAYOUT}`);
          database.exec("COMMIT");
        } catch (error) {
          database.exec("ROLLBACK");
          throw error;
        }
      });
      if (!ready) return void close();
    }
    let stale = false;
    if (needsUpdate(op, database)) {
      const begun = await whenFree(() => database.exec("BEGIN IMMEDIATE"));
      if (begun) stale = await inTransaction(database, () => bringUpToDate(op, database));
      else if (isEmpty(database) && op.ticketKeys().length > 0) return void close();
      else stale = true;
    }
    return { database, stale, close };
  } catch (error) {
    close();
    throw error;
  }
}

const isEmpty = (database: DatabaseSync): boolean => database.prepare("SELECT 1 FROM ticket LIMIT 1").get() === undefined;

async function inTransaction<T>(database: DatabaseSync, run: () => Promise<T>): Promise<T> {
  try {
    const result = await run();
    database.exec("COMMIT");
    return result;
  } catch (error) {
    if (database.isTransaction) database.exec("ROLLBACK");
    throw error;
  }
}

// ── update ───────────────────────────────────────────────────────────────────

const SOURCES = ["ticket.md", "comments.md"];

/** Changes whenever one of the indexed files of the ticket does. */
function signatureOf(op: Operation, key: string): string {
  const { fs } = op.seams;
  const folder = fs.stat(op.path(`tickets/${key}`));
  if (folder?.type !== "directory") return folder ? `no-directory ${folder.signature}` : "gone";
  return SOURCES.map((name) => fs.stat(op.path(`tickets/${key}/${name}`))?.signature ?? "-").join(" ");
}

const indexed = (database: DatabaseSync): Map<string, { id: number; signature: string }> =>
  new Map((database.prepare("SELECT id, key, signature FROM ticket").all() as { id: number; key: string; signature: string }[]).map((r) => [r.key, r]));

function needsUpdate(op: Operation, database: DatabaseSync): boolean {
  const known = indexed(database);
  const keys = op.ticketKeys();
  return keys.length !== known.size || keys.some((key) => known.get(key)?.signature !== signatureOf(op, key));
}

/** What a branch switch changes, whichever tickets it touches. */
function checkoutSignature(op: Operation): string {
  const { fs } = op.seams;
  const index = op.tree.gitDir === undefined ? undefined : fs.stat(join(op.tree.gitDir, "index"));
  return `${index?.signature} ${fs.stat(op.path("tickets"))?.signature}`;
}

/** Index every ticket whose files changed. Returns whether they kept changing meanwhile. */
async function bringUpToDate(op: Operation, database: DatabaseSync): Promise<boolean> {
  for (let round = 0; round < 2; round++) {
    const before = checkoutSignature(op);
    await update(op, database);
    if (checkoutSignature(op) === before) return false;
  }
  return true;
}

async function update(op: Operation, database: DatabaseSync): Promise<void> {
  const known = indexed(database);
  const statement = (sql: string) => {
    const prepared = database.prepare(sql);
    // Deleting from an FTS table reports an internal row id above 2^53, which would throw as a plain number.
    prepared.setReadBigInts(true);
    return (...values: SQLInputValue[]) => prepared.run(...values);
  };
  const remove = ["ticket WHERE id", "stemmed WHERE rowid", "typed WHERE rowid"].map((where) => statement(`DELETE FROM ${where} = ?`));
  const insert = statement("INSERT INTO ticket (key, signature, title, problem) VALUES (?, ?, ?, ?)");
  const texts = ["stemmed", "typed"].map((table) => statement(`INSERT INTO ${table} (rowid, key, title, description, comments) VALUES (?, ?, ?, ?, ?)`));
  let done = 0;
  for (const key of op.ticketKeys()) {
    const signature = signatureOf(op, key);
    const old = known.get(key);
    known.delete(key);
    if (old?.signature === signature) continue;
    if (++done % BATCH === 0) await op.breathe();
    if (old) for (const run of remove) run(old.id);
    const entry = entryOf(op, key);
    if (typeof entry === "string") {
      insert(key, signature, "", entry);
      continue;
    }
    const { lastInsertRowid } = insert(key, signature, foldTitle(entry.title), null);
    for (const run of texts) run(lastInsertRowid, key, entry.title, entry.description, entry.comments);
  }
  for (const { id } of known.values()) for (const run of remove) run(id);
}

/** The texts of a ticket, or why they cannot be read. */
function entryOf(op: Operation, key: string): { title: string; description: string; comments: string } | string {
  try {
    const files = op.readFolder(key, SOURCES);
    const source = files["ticket.md"];
    if (source === undefined) return `tickets/${key} has no ticket.md`;
    const { data, body, diagnostics } = parseFrontmatter(source, `tickets/${key}/ticket.md`);
    const problem = conflictDiagnostic(source, `tickets/${key}/ticket.md`) ?? diagnostics[0];
    if (problem || !data) return `${problem?.file}: ${problem?.message}`;
    // Author and date of a comment are no text of it.
    return { title: String(data.title ?? ""), description: descriptionOf(body), comments: commentsOf(files).map(commentText).join("\n\n") };
  } catch (error) {
    if (error instanceof TicketError && error.code === "validation-failed") return error.message;
    throw error;
  }
}

