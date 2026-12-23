/** The single write path: lock, checks, journal, fenced writes, restore on failure (design D3). */
import { createHash } from "node:crypto";
import { basename, dirname, join } from "node:path";
import { parseFrontmatter } from "../format/frontmatter.js";
import { LOCAL_KEY } from "../format/shapes.js";
import { MAX_FILE_BYTES } from "../format/source.js";
import { asIo, TicketError, usage } from "./errors.js";
import { summaryOf, TicketFolder } from "./folder.js";
import { checkTimeout } from "./guards.js";
import { resolveWriter, type Writer } from "./identity.js";
import { Lock, retryBusy } from "./lock.js";
import type { Operation } from "./operation.js";
import { sharedDirectory } from "./registry.js";
import { assertUsable, loadRules, type Rules } from "./repo.js";
import type { TicketSummary } from "./types.js";

const LOCK_FILE = "tickets/.lock";

/** Run while holding `tickets/.lock`. */
export async function withLock<T>(op: Operation, run: (lock: Lock) => Promise<T>): Promise<T> {
  checkTimeout(op.tree.options.lockTimeoutMs, "lockTimeoutMs", 0);
  checkTimeout(op.tree.options.lockedGitTimeoutMs, "lockedGitTimeoutMs", 1);
  op.assertNoSymlink(LOCK_FILE);
  const lock = await Lock.acquire(op, op.path(LOCK_FILE), op.isGit ? sharedDirectory(op) : undefined);
  op.locked = true;
  op.forgetCheckedPaths();
  try {
    return await run(lock);
  } finally {
    op.locked = false;
    await lock.release();
  }
}

// ── files ────────────────────────────────────────────────────────────────────

/** One file of a folder: its new text (`null` deletes it), and its bytes before. */
export interface FileChange {
  path: string;
  before?: Uint8Array;
  after: string | Uint8Array | null;
}

const temporaryOf = (path: string): string => join(dirname(path), `.${basename(path)}.tix-tmp`);

/** Replace a file through a temporary one beside it, so that a reader sees the old or the new text. */
export async function replaceFile(op: Operation, relative: string, data: string | Uint8Array): Promise<void> {
  const { fs } = op.seams;
  const path = op.path(relative);
  const temporary = temporaryOf(path);
  try {
    fs.write(temporary, data);
    await retryBusy(op.seams, () => fs.rename(temporary, path));
  } catch (error) {
    if (fs.stat(temporary)) fs.unlink(temporary);
    throw error;
  }
}

/** An error after which files are left that only `validate --fix-derived` can complete. */
const unfinished = (error: TicketError): TicketError => Object.assign(error, { incomplete: true });

function lockLost(written: boolean): TicketError {
  const error = new TicketError("lock-busy", "the write lock was taken over by another writer");
  return written ? unfinished(error) : error;
}

/**
 * Write the changes of several folders, each after a fencing check. A failed call restores every touched file. When
 * the lock was lost nothing more is touched, not even to restore.
 */
export async function writeFolders(op: Operation, lock: Lock, folders: readonly (readonly FileChange[])[]): Promise<void> {
  const { fs } = op.seams;
  const undo: (() => Promise<void>)[] = [];
  const makeDirectory = (relative: string): void => {
    if (op.entry(relative)) return;
    fs.makeDirectory(op.path(relative));
    undo.push(async () => fs.removeDirectory(op.path(relative)));
  };
  const apply = async ({ path, before, after }: FileChange): Promise<void> => {
    const absolute = op.path(path);
    if (after === null) {
      if (!op.entry(path)) return;
      await retryBusy(op.seams, () => fs.unlink(absolute));
      undo.push(() => replaceFile(op, path, before ?? ""));
      return;
    }
    const parent = dirname(path);
    if (dirname(parent) !== "tickets" && parent !== "tickets") makeDirectory(dirname(parent));
    makeDirectory(parent);
    op.assertNoSymlink(path);
    const appended = before && typeof after === "string" && path.endsWith("/events.jsonl") && startsWith(after, before);
    if (appended) {
      undo.push(async () => fs.truncate(absolute, before.length));
      fs.append(absolute, Buffer.from(after).subarray(before.length).toString("utf8"));
      return;
    }
    undo.push(async () => {
      if (before) await replaceFile(op, path, before).catch(() => fs.write(absolute, before));
      else if (fs.stat(absolute)) fs.unlink(absolute);
    });
    await replaceFile(op, path, after);
  };
  try {
    for (const [index, changes] of folders.entries()) {
      if (!lock.isHeld()) throw lockLost(index > 0);
      for (const change of changes) await apply(change);
      await op.breathe();
    }
    removeEmptyDirectories(op, folders);
  } catch (error) {
    if (error instanceof TicketError && error.code === "lock-busy") throw error;
    let failures = 0;
    for (const step of undo.reverse()) {
      // The files are the new holder's now, and the journal completes this write.
      if (!lock.isHeld()) throw lockLost(true);
      await step().catch(() => failures++);
    }
    const failure = asIo(error, "writing the ticket failed");
    if (failures === 0) throw failure;
    const message = `${failure.message}; the files could not all be restored, run \`tix validate --fix-derived\``;
    throw unfinished(new TicketError("io", message, failure.details));
  }
}

/** Git keeps no empty directory, so an attachment or a folder that moved away leaves none either. */
function removeEmptyDirectories(op: Operation, folders: readonly (readonly FileChange[])[]): void {
  const { fs } = op.seams;
  for (const { path, after } of folders.flat()) {
    if (after !== null) continue;
    for (let directory = dirname(path); directory !== "tickets"; directory = dirname(directory)) {
      if (fs.stat(op.path(directory))?.type !== "directory" || fs.list(op.path(directory)).length > 0) break;
      fs.removeDirectory(op.path(directory));
    }
  }
}

const startsWith = (text: string, before: Uint8Array): boolean => {
  const bytes = Buffer.from(text);
  return bytes.length > before.length && bytes.subarray(0, before.length).equals(before);
};

// ── journal ──────────────────────────────────────────────────────────────────

interface JournalFolder {
  key: string;
  /** Lines this write adds to `events.jsonl`. */
  lines: string[];
  /** Other source files this write changes: the text to write, unless the file is neither old nor new. */
  files: Record<string, { text: string; before: string | null }>;
}

export interface Journal {
  /** Git directory of the checkout, or the root of a tree without git. Other checkouts ignore the journal. */
  checkout: string;
  folders: JournalFolder[];
}

export const contentHash = (data: string | Uint8Array): string => createHash("sha256").update(data).digest("hex");

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** It comes from a file, so its shape is checked before a path is built from it. */
function isJournal(value: unknown): value is Journal {
  if (!isRecord(value) || typeof value.checkout !== "string" || !Array.isArray(value.folders)) return false;
  return value.folders.every(
    (f) =>
      isRecord(f) &&
      typeof f.key === "string" &&
      LOCAL_KEY.test(f.key) &&
      Array.isArray(f.lines) &&
      f.lines.every((line) => typeof line === "string") &&
      isRecord(f.files) &&
      Object.entries(f.files).every(([name, file]) => SOURCE_FILES.has(name) && isRecord(file) && typeof file.text === "string"),
  );
}

const SOURCE_FILES = new Set(["ticket.md", "comments.md", "attachments.md"]);

const checkoutOf = (op: Operation): string => op.tree.gitDir ?? op.tree.root;

const journalPlace = (op: Operation): { directory: string; prefix: string } =>
  op.isGit ? { directory: join(op.tree.commonDir as string, "tix"), prefix: "journal-" } : { directory: op.tree.root, prefix: ".tix-journal-" };

/** Journals an interrupted write left in this checkout. Only for a holder of its lock. */
export function leftJournals(op: Operation): { path: string; journal?: Journal }[] {
  const own = checkoutOf(op);
  const { fs } = op.seams;
  const { directory, prefix } = journalPlace(op);
  if (!fs.stat(directory)) return [];
  return fs
    .list(directory)
    .filter((name) => name.startsWith(prefix) && !name.endsWith(".tix-tmp"))
    .map((name) => {
      const path = join(directory, name);
      try {
        const journal: unknown = JSON.parse(fs.read(path).toString("utf8"));
        // Damaged or not, a journal that names another checkout is that one's to repair.
        const isForeign = isRecord(journal) && typeof journal.checkout === "string" && journal.checkout !== own;
        return isForeign ? undefined : isJournal(journal) ? { path, journal } : { path };
      } catch {
        // It is written by a rename, so this is damage. Nobody else would ever clear it.
        return { path };
      }
    })
    .filter((left) => left !== undefined);
}

export function assertNoJournal(op: Operation): void {
  const [left] = leftJournals(op);
  if (!left) return;
  throw new TicketError("conflict", "an earlier write was interrupted; run `tix validate --fix-derived` to complete it", { cause: "journal", journal: left.path });
}

function writeJournal(op: Operation, lock: Lock, folders: JournalFolder[]): string {
  const { fs } = op.seams;
  const { directory, prefix } = journalPlace(op);
  const path = join(directory, `${prefix}${lock.token}`);
  try {
    fs.create(`${path}.tix-tmp`, JSON.stringify({ checkout: checkoutOf(op), folders } satisfies Journal));
    fs.rename(`${path}.tix-tmp`, path);
  } catch (error) {
    if (fs.stat(`${path}.tix-tmp`)) fs.unlink(`${path}.tix-tmp`);
    throw asIo(error, "writing the journal");
  }
  return path;
}

// ── transaction ──────────────────────────────────────────────────────────────

const bytesOf = (text: string | undefined): Buffer | undefined => (text === undefined ? undefined : Buffer.from(text));

export class Transaction {
  readonly op: Operation;
  readonly rules: Rules;
  readonly writer: Writer;
  readonly lock: Lock;
  private readonly folders = new Map<string, TicketFolder>();
  private readonly summaries = new Map<string, TicketSummary>();

  constructor(op: Operation, lock: Lock, rules: Rules, writer: Writer) {
    this.op = op;
    this.lock = lock;
    this.rules = rules;
    this.writer = writer;
  }

  /** The folder of a ticket, read once and checked. */
  folder(key: string): TicketFolder {
    let folder = this.folders.get(key);
    if (!folder) {
      folder = TicketFolder.load(this.op, this.rules, key);
      this.folders.set(key, folder);
    }
    return folder;
  }

  add(folder: TicketFolder): TicketFolder {
    this.folders.set(folder.key, folder);
    return folder;
  }

  addEvent(folder: TicketFolder, fields: Parameters<TicketFolder["addEvent"]>[1]): void {
    folder.addEvent(this.writer.actor, fields);
  }

  /** State of a ticket after `commit`, or as it was when nothing changed. */
  summary(key: string): TicketSummary {
    const done = this.summaries.get(key);
    if (done) return done;
    const files = this.folder(key).render();
    return this.summarize(files);
  }

  private summarize(files: Record<string, string | null>): TicketSummary {
    return summaryOf(parseFrontmatter(files["ticket.md"] ?? "").data ?? {}, this.rules);
  }

  /**
   * Write every changed folder. Nothing is written before all of them are computed. `prepare` runs right before the
   * first write and returns how to take its own effect back.
   */
  async commit(prepare?: () => () => void): Promise<void> {
    const { op } = this;
    const changed: { folder: TicketFolder; changes: FileChange[]; journal: JournalFolder }[] = [];
    for (const folder of this.folders.values()) {
      if (!folder.isNew && folder.newLines.length === 0 && folder.changedSources().length === 0) continue;
      const files = folder.render();
      const changes = Object.entries(files).flatMap(([name, after]): FileChange[] => {
        const before = folder.before[name];
        if (after === (before ?? null)) return [];
        if (after !== null && Buffer.byteLength(after) > MAX_FILE_BYTES) {
          throw usage(`tickets/${folder.key}/${name} would hold more than ${MAX_FILE_BYTES} bytes`);
        }
        return [{ path: `tickets/${folder.key}/${name}`, before: bytesOf(before), after }];
      });
      // Events first: they are the source of truth, everything after them can be derived again.
      changes.sort((a, b) => Number(b.path.endsWith("/events.jsonl")) - Number(a.path.endsWith("/events.jsonl")));
      changed.push({ folder, changes, journal: journalOf(folder) });
      this.summaries.set(folder.key, this.summarize(files));
    }
    op.checkpoint();
    op.writing = true;
    const undo = prepare?.();
    if (changed.length === 0) return;
    let journal: string | undefined;
    try {
      if (changed.length > 1) journal = writeJournal(op, this.lock, changed.map((c) => c.journal));
      await writeFolders(op, this.lock, changed.map((c) => c.changes));
    } catch (error) {
      // Without the lock, or with files that could not be restored, the journal is what completes the write.
      if (!(error instanceof TicketError && "incomplete" in error)) {
        if (journal) op.seams.fs.unlink(journal);
        try {
          undo?.();
        } catch {
          // The registry is another process's by now. What stays is a claim that expires within a day; the caller needs
          // to know why the write failed.
        }
      }
      throw error;
    }
    if (journal) op.seams.fs.unlink(journal);
  }
}

function journalOf(folder: TicketFolder): JournalFolder {
  const files: JournalFolder["files"] = {};
  for (const name of new Set([...(folder.isNew ? ["ticket.md"] : []), ...folder.changedSources()])) {
    const before = folder.before[name];
    files[name] = { text: folder.sources()[name] as string, before: before === undefined ? null : contentHash(before) };
  }
  return { key: folder.key, lines: folder.newLines, files };
}

/** Run a write: identity, lock, current rules, then the operation, which calls `commit` itself. */
export async function write<T>(op: Operation, run: (tx: Transaction) => Promise<T>, blocking: readonly string[] = []): Promise<T> {
  const writer = await resolveWriter(op, loadRules(op));
  return withLock(op, async (lock) => {
    assertNoJournal(op);
    const rules = loadRules(op);
    assertUsable(rules, blocking);
    return run(new Transaction(op, lock, rules, writer));
  });
}
