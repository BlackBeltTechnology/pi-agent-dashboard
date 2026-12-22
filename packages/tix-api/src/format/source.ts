/** One tree seen through its read adapter: every read, and every failure of one, goes through here. */
import { type Diagnostic, diag } from "./rules.js";
import { LOCAL_KEY } from "./shapes.js";

export type EntryType = "file" | "directory" | "symlink";

/**
 * How the format core reads a tree. Synchronous: a method that throws, or returns a promise, counts as a failed read.
 * Paths are repo-relative with `/`.
 */
export interface ReadAdapter {
  /** The file's bytes. */
  read(path: string): Uint8Array;
  /** The entry's own type, a symlink not followed; `undefined` when there is no such entry. */
  type(path: string): EntryType | undefined;
  /** Byte size, so large files need not be read to be refused. Optional. */
  size?(path: string): number;
  /** The bytes in chunks, so large attachments are hashed without being held in memory. Optional. */
  chunks?(path: string): Iterable<Uint8Array>;
}

/** A tree to compare with: its adapter and its tracked files. */
export interface TreeRef {
  adapter: ReadAdapter;
  trackedFiles: readonly string[];
}

export const MAX_FILE_BYTES = 8 * 1024 * 1024;

const isThenable = (v: unknown): v is PromiseLike<unknown> => typeof (v as { then?: unknown } | null)?.then === "function";

export interface FolderEntry {
  /** Names of the tracked files directly in the folder. */
  files: Set<string>;
  /** Paths of tracked entries under `attachments/`, relative to the folder. */
  attachments: string[];
}

export class Source {
  /** Tracked files, `/`-separated. */
  readonly tracked: ReadonlySet<string>;
  /** Tracked paths under `tickets/`, sorted. */
  readonly ticketPaths: string[];
  private readonly failed = new Set<string>();
  private readonly ref: TreeRef;
  private readonly report: (d: Diagnostic) => void;

  constructor(ref: TreeRef, report: (d: Diagnostic) => void) {
    this.ref = ref;
    this.report = report;
    this.tracked = new Set(ref.trackedFiles.map((p) => p.replaceAll("\\", "/")));
    this.ticketPaths = [...this.tracked].filter((p) => p.startsWith("tickets/") || p === "tickets").sort();
  }

  /** Has a read of this path failed (and been reported)? */
  hasFailed(path: string): boolean {
    return this.failed.has(path);
  }

  fail(path: string, message: string): undefined {
    if (!this.failed.has(path)) this.report(diag("read-failed", path, message));
    this.failed.add(path);
    return undefined;
  }

  /** Run one adapter call; any failure is one `read-failed` per path. */
  private attempt<T>(path: string, call: () => T): T | undefined {
    if (this.failed.has(path)) return undefined;
    try {
      const value = call();
      if (!isThenable(value)) return value;
      value.then(undefined, () => {});
      return this.fail(path, "the read adapter returned a promise; it must be synchronous");
    } catch (error) {
      return this.fail(path, `the read failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  type(path: string): EntryType | undefined {
    return this.attempt(path, () => this.ref.adapter.type(path));
  }

  size(path: string): number | undefined {
    const { adapter } = this.ref;
    return adapter.size ? this.attempt(path, () => adapter.size?.(path)) : undefined;
  }

  bytes(path: string): Uint8Array | undefined {
    return this.attempt(path, () => {
      const value = this.ref.adapter.read(path);
      if (isThenable(value)) return value as never;
      if (!(value instanceof Uint8Array)) throw new Error("the adapter returned no bytes");
      return value;
    });
  }

  /**
   * Feed the file's bytes to `each` until it returns `false`. Returns `false` when the read failed, now or mid-way.
   */
  stream(path: string, each: (chunk: Uint8Array) => boolean): boolean {
    const { adapter } = this.ref;
    if (!adapter.chunks) {
      const whole = this.bytes(path);
      if (whole) each(whole);
      return whole !== undefined;
    }
    const done = this.attempt(path, () => {
      for (const chunk of adapter.chunks?.(path) ?? []) {
        if (isThenable(chunk)) throw new Error("the adapter streams promises; it must be synchronous");
        if (!each(chunk)) break;
      }
      return true;
    });
    return done === true;
  }

  /** The ticket folders, by name; names that are no ticket key included. */
  folders(paths = this.ticketPaths): Map<string, FolderEntry> {
    const folders = new Map<string, FolderEntry>();
    for (const path of paths) {
      const [, key, ...rest] = path.split("/");
      if (rest.length === 0 || key === ".schema") continue;
      let folder = folders.get(key);
      if (!folder) {
        folder = { files: new Set(), attachments: [] };
        folders.set(key, folder);
      }
      if (rest.length === 1) folder.files.add(rest[0]);
      else if (rest[0] === "attachments") folder.attachments.push(rest.join("/"));
    }
    return folders;
  }

  /** As `folders`, only those named by a well-formed key. For a comparison base, whose own layout is not judged. */
  ticketFolders(): Map<string, FolderEntry> {
    return new Map([...this.folders()].filter(([key]) => LOCAL_KEY.test(key)));
  }
}

const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const looseDecoder = new TextDecoder("utf-8", { ignoreBOM: true });

/** Strict UTF-8; `undefined` for invalid bytes. A byte order mark is kept, so it is seen as content. */
export function decodeUtf8(bytes: Uint8Array): string | undefined {
  try {
    return decoder.decode(bytes);
  } catch {
    return undefined;
  }
}

/**
 * Decode a JSONL file. A line with invalid bytes becomes text no JSON parser accepts, so it is reported with its
 * number and the other lines are still read.
 */
export function decodeLines(bytes: Uint8Array): string {
  const whole = decodeUtf8(bytes);
  if (whole !== undefined) return whole;
  const lines: string[] = [];
  let start = 0;
  while (start <= bytes.length) {
    const next = bytes.indexOf(10, start);
    const end = next < 0 ? bytes.length : next;
    const line = bytes.subarray(start, end);
    lines.push(decodeUtf8(line) ?? `invalid UTF-8: ${looseDecoder.decode(line.subarray(0, 40))}`);
    start = end + 1;
  }
  return lines.join("\n");
}
