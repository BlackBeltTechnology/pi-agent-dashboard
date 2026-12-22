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

/**
 * Limit of `config.yaml`, `.frontmatter.yaml` and each repo schema. Their parsers need milliseconds per KiB of hostile
 * text; this keeps any one of them within the 1 s a single file may take.
 */
export const MAX_PARSED_BYTES = 64 * 1024;

const isThenable = (v: unknown): v is PromiseLike<unknown> => typeof (v as { then?: unknown } | null)?.then === "function";

const ENTRY_TYPES: ReadonlySet<unknown> = new Set<EntryType>(["file", "directory", "symlink"]);

/** The message of whatever an adapter threw, even when it cannot be printed. */
function reasonOf(error: unknown): string {
  try {
    return error instanceof Error ? String(error.message) : String(error);
  } catch {
    return "unknown reason";
  }
}

export interface FolderEntry {
  /** Names of the tracked files directly in the folder. */
  files: Set<string>;
  /** Paths of tracked entries under `attachments/`, relative to the folder. */
  attachments: string[];
}

/** `tickets/<KEY>/attachments/<file>`: nothing the format reads lies deeper. */
const MAX_SEGMENTS = 4;

export class Source {
  /** Tracked files, `/`-separated, without those whose path is no plain relative path. */
  readonly tracked: ReadonlySet<string>;
  /** Tracked paths under `tickets/`, sorted. */
  readonly ticketPaths: string[];
  /** Tracked paths under `tickets/` with an empty, `.` or `..` segment. Never handed to the adapter. */
  readonly malformedPaths: string[];
  private readonly failed = new Set<string>();
  private readonly types = new Map<string, EntryType | undefined>();
  private byFolder?: Map<string, string[]>;
  private readonly ref: TreeRef;
  private readonly report: (d: Diagnostic) => void;

  constructor(ref: TreeRef, report: (d: Diagnostic) => void) {
    this.ref = ref;
    this.report = report;
    const isPlain = (path: string) => !path.split("/").some((s) => s === "" || s === "." || s === "..");
    const paths = [...new Set(ref.trackedFiles.map((p) => p.replaceAll("\\", "/")))];
    this.tracked = new Set(paths.filter(isPlain));
    const underTickets = (path: string) => path.startsWith("tickets/") || path === "tickets";
    this.ticketPaths = [...this.tracked].filter(underTickets).sort();
    this.malformedPaths = paths.filter((p) => underTickets(p) && !isPlain(p)).sort();
  }

  /** Has a read of this path failed (and been reported)? */
  hasFailed(path: string): boolean {
    return this.failed.has(path);
  }

  private fail(path: string, message: string, rule: "read-failed" | "size-limit" = "read-failed"): undefined {
    if (!this.failed.has(path)) this.report(diag(rule, path, message));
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
      return this.fail(path, `the read failed: ${reasonOf(error)}`);
    }
  }

  /** The entry's own type, asked once. */
  private typeOf(path: string): EntryType | undefined {
    if (!this.types.has(path)) {
      const ask = (): EntryType | undefined => {
        const type = this.ref.adapter.type(path);
        if (type === undefined || isThenable(type) || ENTRY_TYPES.has(type)) return type;
        throw new Error("the adapter returned no entry type");
      };
      this.types.set(path, this.attempt(path, ask));
    }
    return this.types.get(path);
  }

  /** The topmost directory above the path that is none, or cannot be asked. Nothing below it is ever asked for. */
  brokenDirectory(path: string): { path: string; type: "symlink" | "file" | "unreadable" } | undefined {
    const segments = path.split("/");
    for (let i = 1; i < Math.min(segments.length, MAX_SEGMENTS); i++) {
      const parent = segments.slice(0, i).join("/");
      const type = this.typeOf(parent);
      if (this.failed.has(parent)) return { path: parent, type: "unreadable" };
      if (type === "symlink" || type === "file") return { path: parent, type };
    }
    return undefined;
  }

  /** What the path itself is, without following a symlink anywhere on the way. */
  entryType(path: string): EntryType | undefined {
    return this.brokenDirectory(path) ? undefined : this.typeOf(path);
  }

  /**
   * May the content of a tracked path be read? A symlink may not: `checkTree` reports one of the checked tree, and one
   * of a base is no content to compare with. A missing entry or a directory is a failed read.
   */
  isFile(path: string): boolean {
    if (path.split("/").length > MAX_SEGMENTS || this.brokenDirectory(path)) return false;
    const type = this.typeOf(path);
    if (type === "directory") this.fail(path, "the tracked file is a directory");
    else if (type === undefined) this.fail(path, "the tracked file does not exist");
    return type === "file" && !this.failed.has(path);
  }

  size(path: string): number | undefined {
    const { adapter } = this.ref;
    if (!adapter.size || !this.isFile(path)) return undefined;
    return this.attempt(path, () => {
      const size: unknown = adapter.size?.(path);
      if (isThenable(size)) return size as never;
      if (typeof size !== "number" || !(size >= 0)) throw new Error("the adapter returned no size");
      return size;
    });
  }

  bytes(path: string): Uint8Array | undefined {
    if (!this.isFile(path)) return undefined;
    return this.attempt(path, () => {
      const value = this.ref.adapter.read(path);
      if (isThenable(value)) return value as never;
      if (!(value instanceof Uint8Array)) throw new Error("the adapter returned no bytes");
      return value;
    });
  }

  /** As `bytes`, but a file of a base over the limit counts as a failed read, so nothing is concluded from it. */
  boundedBytes(path: string, limit: number): Uint8Array | undefined {
    const tooLarge = () => this.fail(path, `the file of the comparison base is over ${limit / 1024} KiB, so it is not compared`, "size-limit");
    if ((this.size(path) ?? 0) > limit) return tooLarge();
    const bytes = this.bytes(path);
    return bytes && bytes.length > limit ? tooLarge() : bytes;
  }

  /** Feed the file's bytes to `each` until it returns `false`. Returns `false` when the file could not be read. */
  stream(path: string, each: (chunk: Uint8Array) => boolean): boolean {
    const { adapter } = this.ref;
    if (!this.isFile(path)) return false;
    if (!adapter.chunks) {
      const whole = this.bytes(path);
      if (whole) each(whole);
      return whole !== undefined;
    }
    const done = this.attempt(path, () => {
      for (const chunk of adapter.chunks?.(path) ?? []) {
        if (isThenable(chunk)) throw new Error("the adapter streams promises; it must be synchronous");
        if (!(chunk instanceof Uint8Array)) throw new Error("the adapter streams no bytes");
        if (!each(chunk)) break;
      }
      return true;
    });
    return done === true;
  }

  /** Tracked paths of one ticket folder, sorted. */
  pathsOf(key: string): readonly string[] {
    if (!this.byFolder) {
      this.byFolder = new Map();
      for (const path of this.ticketPaths) {
        const name = path.split("/", 2)[1];
        const paths = this.byFolder.get(name);
        if (paths) paths.push(path);
        else this.byFolder.set(name, [path]);
      }
    }
    return this.byFolder.get(key) ?? [];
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
  const lines = looseDecoder.decode(bytes).split("\n");
  return lines.map((line) => (line.includes("\uFFFD") ? "invalid UTF-8" : line)).join("\n");
}
