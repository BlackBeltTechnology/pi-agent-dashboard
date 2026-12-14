/**
 * The shared failure record: a size-rotated JSONL file in the folder's OWN CodeGraph directory.
 *
 * The extension (one per pi session) and the dashboard plugin are separate processes, so in-memory failure
 * counters cannot be shared; this file is the cross-process truth. One entry per line, written with ONE
 * `O_APPEND` write (atomic enough for a bounded line); bounding renames the file to `<file>.1` (one rotated
 * file kept) and never rewrites in place. The record is created ONLY when the CodeGraph directory already
 * exists, so a failed `init` never leaves a stray untracked directory behind.
 *
 * Entries: `failure`, `success`, `heal-attempt` (one automatic heal per failure is counted from them) and
 * `busy-timeout`. A failure is shown only while it is newer than the latest `success` and `lastIndexed`.
 *
 * See change: codegraph-project-config-wizard (tasks 6.1, 6.4, 6.5, 6.11, 6.12).
 */
import { closeSync, existsSync, openSync, readFileSync, renameSync, statSync, writeSync } from "node:fs";
import path from "node:path";
import { codegraphDir } from "./codegraph-dir.js";

export const FAILURE_RECORD_FILE = "failure-record.jsonl";
/** Rotate when an append would take the file past this size (64 KiB). */
export const FAILURE_RECORD_MAX_BYTES = 65_536;
/** Stderr tail kept per entry — keeps a line well inside what one `O_APPEND` write keeps atomic. */
export const MAX_STDERR_CHARS = 800;
const MAX_FIELD_CHARS = 400;

export type RecordEntryType = "failure" | "success" | "heal-attempt" | "busy-timeout";

export interface RecordEntry {
  type: RecordEntryType;
  /** ISO timestamp. */
  at: string;
  cwd: string;
  /** Writer operation: `init` | `index` | `sync` | `heal`. */
  op?: string;
  /** Driver error code (`exit-nonzero`, `timeout`, ...). */
  code?: string;
  exitCode?: number | null;
  /** Last stderr lines. */
  stderr?: string;
  reason?: string;
  /** `busy-timeout`: the holder's pid. */
  pid?: number;
}

export interface RecordOptions {
  env?: NodeJS.ProcessEnv;
  /** Rotation threshold (test seam; default 65,536). */
  maxBytes?: number;
  now?: () => Date;
}

export function recordPath(cwd: string, env: NodeJS.ProcessEnv = process.env): string {
  return path.join(codegraphDir(cwd, env), FAILURE_RECORD_FILE);
}

const tail = (s: string | undefined, n: number): string | undefined => (s && s.length > n ? s.slice(-n) : s);

/** One bounded line: free-text fields are clipped so a line never grows unbounded. */
function serialize(entry: RecordEntry): string {
  const clipped: RecordEntry = {
    ...entry,
    ...(entry.stderr !== undefined ? { stderr: tail(entry.stderr, MAX_STDERR_CHARS) } : {}),
    ...(entry.reason !== undefined ? { reason: tail(entry.reason, MAX_FIELD_CHARS) } : {}),
  };
  return `${JSON.stringify(clipped)}\n`;
}

function isDirectory(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Append `entry` to the folder's record. Returns false (and writes nothing) when the CodeGraph directory does
 * not exist or the write fails — a record problem never fails a writer.
 */
export function appendRecord(cwd: string, entry: Omit<RecordEntry, "at" | "cwd"> & { at?: string; cwd?: string }, options: RecordOptions = {}): boolean {
  const env = options.env ?? process.env;
  const dir = codegraphDir(cwd, env);
  if (!isDirectory(dir)) return false;
  const file = path.join(dir, FAILURE_RECORD_FILE);
  const full: RecordEntry = { ...entry, at: entry.at ?? (options.now?.() ?? new Date()).toISOString(), cwd: entry.cwd ?? cwd };
  const line = Buffer.from(serialize(full), "utf8");
  const max = options.maxBytes ?? FAILURE_RECORD_MAX_BYTES;
  try {
    let size = 0;
    try {
      size = statSync(file).size;
    } catch {
      /* absent: nothing to rotate */
    }
    if (size > 0 && size + line.length > max) {
      try {
        renameSync(file, `${file}.1`); // replaces any older rotated file; never rewrites in place
      } catch {
        /* another process rotated first */
      }
    }
    const fd = openSync(file, "a");
    try {
      writeSync(fd, line);
    } finally {
      closeSync(fd);
    }
    return true;
  } catch {
    return false;
  }
}

function parseLines(text: string): RecordEntry[] {
  const out: RecordEntry[] = [];
  for (const raw of text.split("\n")) {
    if (!raw) continue;
    try {
      const v = JSON.parse(raw) as Partial<RecordEntry>;
      if (v && typeof v === "object" && typeof v.type === "string" && typeof v.at === "string") out.push(v as RecordEntry);
    } catch {
      /* a torn / foreign line is skipped, never fatal */
    }
  }
  return out;
}

/** All entries, oldest first (the rotated file, then the live one). Unreadable files read as empty. */
export function readRecord(cwd: string, env: NodeJS.ProcessEnv = process.env): RecordEntry[] {
  const file = recordPath(cwd, env);
  const read = (f: string): RecordEntry[] => {
    if (!existsSync(f)) return [];
    try {
      return parseLines(readFileSync(f, "utf8"));
    } catch {
      return [];
    }
  };
  return [...read(`${file}.1`), ...read(file)];
}

const ms = (iso: string | null | undefined): number => {
  const t = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(t) ? t : Number.NEGATIVE_INFINITY;
};

/**
 * The latest failure that is still current: newer than the latest `success` entry and, when given, than
 * `lastIndexed` (a build that finished in another process clears it). Same-millisecond ties go to the
 * later LINE (entries are in append order), so a `success` written right after a failure clears it.
 */
export function latestFailure(entries: RecordEntry[], lastIndexed?: string | null): RecordEntry | undefined {
  let failureIdx = -1;
  let successIdx = -1;
  for (let i = 0; i < entries.length; i++) {
    if (entries[i]!.type === "failure") failureIdx = i;
    else if (entries[i]!.type === "success") successIdx = i;
  }
  if (failureIdx < 0 || successIdx > failureIdx) return undefined;
  const failure = entries[failureIdx]!;
  if (lastIndexed && ms(lastIndexed) >= ms(failure.at)) return undefined;
  return failure;
}

/** Convenience: read the record and return the current failure (see `latestFailure`). */
export function readLatestFailure(cwd: string, lastIndexed?: string | null, env: NodeJS.ProcessEnv = process.env): RecordEntry | undefined {
  return latestFailure(readRecord(cwd, env), lastIndexed);
}

/** `heal-attempt` entries since the latest `success`: one automatic heal per run of failures. */
export function healAttemptsSinceSuccess(entries: RecordEntry[]): number {
  let n = 0;
  for (const e of entries) {
    if (e.type === "success") n = 0;
    else if (e.type === "heal-attempt") n++;
  }
  return n;
}

/** ISO time of the latest `success` entry, if any. */
export function latestSuccessAt(entries: RecordEntry[]): string | undefined {
  for (let i = entries.length - 1; i >= 0; i--) if (entries[i]!.type === "success") return entries[i]!.at;
  return undefined;
}
