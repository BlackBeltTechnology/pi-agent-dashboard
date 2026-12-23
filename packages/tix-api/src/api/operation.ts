/** One running operation: its tree, its options, cancellation, and every file read and `git` call it makes. */
import { join } from "node:path";
import { compareKeys, type Diagnostic, type FolderFiles } from "../format/index.js";
import { diag } from "../format/rules.js";
import { LOCAL_KEY } from "../format/shapes.js";
import { decodeLines, decodeUtf8, MAX_FILE_BYTES } from "../format/source.js";
import { asIo, cancelled, invalid, TicketError } from "./errors.js";
import type { ExecResult } from "./exec.js";
import type { EntryStat, Seams } from "./seams.js";
import type { OpenOptions, TicketWarning } from "./types.js";

/** An opened tree. */
export interface Tree {
  root: string;
  mode: "git" | "tree";
  /** Git mode only: the checkout's own git directory, and the one all worktrees share. */
  gitDir?: string;
  commonDir?: string;
  options: OpenOptions;
  seams: Seams;
}

export const FOLDER_FILE_NAMES = ["ticket.md", "events.jsonl", "relations.md", "comments.md", "attachments.md"] as const;

const SYMLINK_MESSAGE = "a symlink at or below tickets/ is not followed";

/** Let timers, signals and other callers run. */
const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** Covers the window between the append and the renames of a concurrent write. */
const REREAD_DELAY = 50;

const DEFAULT_LOCKED_GIT_TIMEOUT = 60_000;

export class Operation {
  readonly tree: Tree;
  readonly seams: Seams;
  readonly warnings: TicketWarning[] = [];
  /** Set while this operation holds the write lock: `git` calls then have a time limit. */
  locked = false;
  /** Set from the first write to a ticket file on: cancelling has no effect any more. */
  writing = false;
  private readonly signal?: AbortSignal;
  private readonly safeDirectories = new Set<string>();

  constructor(tree: Tree, signal?: AbortSignal) {
    this.tree = tree;
    this.seams = tree.seams;
    this.signal = signal;
    this.checkpoint();
  }

  get isGit(): boolean {
    return this.tree.mode === "git";
  }

  /** The signal, as long as cancelling is still possible. */
  get abortSignal(): AbortSignal | undefined {
    return this.writing ? undefined : this.signal;
  }

  /** Reject when the operation was cancelled before its first write. */
  checkpoint(): void {
    if (this.abortSignal?.aborted) throw cancelled();
  }

  /** Between the items of a long loop. */
  async breathe(): Promise<void> {
    await tick();
    this.checkpoint();
  }

  /** Before a second read of a damaged file: a concurrent write may be done by then, and paths may have changed. */
  async waitToReread(): Promise<void> {
    await this.seams.clock.sleep(REREAD_DELAY, this.abortSignal);
    this.checkpoint();
    this.forgetCheckedPaths();
  }

  warn(warning: TicketWarning): void {
    this.warnings.push(warning);
  }

  path(relative: string): string {
    return join(this.tree.root, relative);
  }

  // ── git ────────────────────────────────────────────────────────────────────

  /** Run `git -C <root> …`. The exit code is the caller's to judge; a missing or hung `git` rejects. */
  async git(args: readonly string[], input?: string): Promise<ExecResult> {
    const timeout = this.locked ? (this.tree.options.lockedGitTimeoutMs ?? DEFAULT_LOCKED_GIT_TIMEOUT) : undefined;
    const result = await this.seams.exec(["-C", this.tree.root, ...args], {
      ...(timeout === undefined ? {} : { timeout }),
      ...(this.abortSignal ? { signal: this.abortSignal } : {}),
      ...(input === undefined ? {} : { input }),
    });
    const command = `git ${args.join(" ")}`;
    if (result.aborted) throw cancelled();
    if (result.missing) throw new TicketError("external-tool", `git could not be started: ${result.stderr}`, { command });
    if (result.timedOut) {
      const lock = join(this.tree.gitDir ?? "", "index.lock");
      const left = this.tree.gitDir !== undefined && this.seams.fs.stat(lock) !== undefined;
      const hint = left ? `; ${lock} was left behind, remove it once no git process runs` : "";
      throw new TicketError("external-tool", `\`${command}\` was stopped after ${timeout} ms${hint}`, { command, ...(left ? { indexLock: lock } : {}) });
    }
    return result;
  }

  /** As `git`, but a failure rejects with `external-tool`. */
  async gitOutput(args: readonly string[], input?: string): Promise<Buffer> {
    const result = await this.git(args, input);
    if (result.code !== 0) throw gitFailure(args, result);
    return result.stdout;
  }

  async gitText(args: readonly string[]): Promise<string> {
    return (await this.gitOutput(args)).toString("utf8");
  }

  /** A single value, or `undefined` when the command fails. */
  async gitValue(args: readonly string[]): Promise<string | undefined> {
    const result = await this.git(args);
    return result.code === 0 ? result.stdout.toString("utf8").replace(/\r?\n$/, "") : undefined;
  }

  /** NUL-separated output. */
  async gitList(args: readonly string[]): Promise<string[]> {
    return (await this.gitText(args)).split("\0").filter(Boolean);
  }

  // ── files ──────────────────────────────────────────────────────────────────

  private statOf(relative: string): EntryStat | undefined {
    try {
      return this.seams.fs.stat(this.path(relative));
    } catch (error) {
      throw asIo(error, `reading ${relative}`);
    }
  }

  /** Refuse a symlink in any component of a path below the root (design D4). */
  assertNoSymlink(relative: string): void {
    const segments = relative.split("/");
    for (let i = 1; i <= segments.length; i++) {
      const part = segments.slice(0, i).join("/");
      if (this.safeDirectories.has(part)) continue;
      const type = this.statOf(part)?.type;
      if (type === "symlink") throw invalid([diag("symlink", part, SYMLINK_MESSAGE)]);
      if (type === "directory") this.safeDirectories.add(part);
      if (type === undefined) return;
    }
  }

  /** What was checked before a wait may have changed since. */
  forgetCheckedPaths(): void {
    this.safeDirectories.clear();
  }

  /** The entry, no symlink on the way followed. */
  entry(relative: string): EntryStat | undefined {
    this.assertNoSymlink(relative);
    return this.statOf(relative);
  }

  /** Is there a file to read? Anything but a regular file of an acceptable size is refused. */
  private isReadable(relative: string, limit: number): boolean {
    const stat = this.entry(relative);
    if (!stat) return false;
    if (stat.type !== "file") throw invalid([diag("read-failed", relative, "the entry is no regular file")]);
    if (stat.size > limit) throw invalid([diag("size-limit", relative, `the file holds ${stat.size} bytes, more than ${limit}`)]);
    return true;
  }

  /** A failed read: `undefined` when the file is gone by now. */
  private failedRead(relative: string, error: unknown): undefined {
    const { code } = error as NodeJS.ErrnoException;
    if (code === "ENOENT") return undefined;
    if (code === "ELOOP") throw invalid([diag("symlink", relative, SYMLINK_MESSAGE)]);
    throw asIo(error, `reading ${relative}`);
  }

  /** Bytes of a file, `undefined` when there is none. */
  readBytes(relative: string, limit = MAX_FILE_BYTES): Buffer | undefined {
    if (!this.isReadable(relative, limit)) return undefined;
    try {
      return this.seams.fs.read(this.path(relative));
    } catch (error) {
      return this.failedRead(relative, error);
    }
  }

  readText(relative: string, limit = MAX_FILE_BYTES): string | undefined {
    const bytes = this.readBytes(relative, limit);
    return bytes && this.decode(relative, bytes);
  }

  private decode(relative: string, bytes: Buffer): string {
    if (relative.endsWith("/events.jsonl")) return decodeLines(bytes);
    const text = decodeUtf8(bytes);
    if (text === undefined) throw invalid([diag("frontmatter-parse", relative, "the file is no valid UTF-8")]);
    return text;
  }

  /** Text files of a ticket folder that exist. */
  readFolder(key: string, names: readonly string[] = FOLDER_FILE_NAMES): FolderFiles {
    const files: FolderFiles = {};
    for (const name of names) {
      const text = this.readText(`tickets/${key}/${name}`);
      if (text !== undefined) files[name] = text;
    }
    return files;
  }

  /** As `readFolder`, without holding up other reads. */
  async readFolderAsync(key: string, names: readonly string[]): Promise<FolderFiles> {
    const files: FolderFiles = {};
    for (const name of names) {
      const relative = `tickets/${key}/${name}`;
      this.forgetCheckedPaths();
      if (!this.isReadable(relative, MAX_FILE_BYTES)) continue;
      const bytes = await this.seams.fs
        .readAsync(this.path(relative))
        .finally(() => this.forgetCheckedPaths())
        .catch((error: unknown) => this.failedRead(relative, error));
      if (bytes) files[name] = this.decode(relative, bytes);
    }
    return files;
  }

  /** Does the ticket have a folder? A symlink in its place is refused. */
  hasTicket(key: string): boolean {
    return this.entry(`tickets/${key}`)?.type === "directory";
  }

  /** Every ticket key with an entry of that name, in key order. A symlink among them is left to its reader. */
  ticketKeys(): string[] {
    this.assertNoSymlink("tickets");
    try {
      return this.seams.fs.list(this.path("tickets")).filter((name) => LOCAL_KEY.test(name)).sort(compareKeys);
    } catch (error) {
      throw asIo(error, "reading tickets/");
    }
  }
}

export function gitFailure(args: readonly string[], { stderr, code }: ExecResult): TicketError {
  const command = `git ${args.join(" ")}`;
  const reason = stderr.trim().split("\n").slice(-5).join("\n");
  return new TicketError("external-tool", `\`${command}\` failed (exit ${code})${reason ? `: ${reason}` : ""}`, { command });
}

/** Diagnostics of the folder API name the file only. */
export const inFolder = (key: string, list: readonly Diagnostic[]): Diagnostic[] =>
  list.map((d) => ({ ...d, file: d.file.startsWith("tickets/") ? d.file : `tickets/${key}/${d.file}` }));
