/**
 * The cards of every ticket folder in use: built on first need, kept current by a watch with a re-scan behind it, and
 * dropped after ten unused minutes. Holds what the ticket API returned; opens no file itself.
 * See change: add-ticket-boardui (design D3).
 */
import { compareKeys, MAX_KEYS, TICKET_KEY } from "../shared/keys.js";
import { BOARD_CHANGED, type BoardChangedMessage, type Card, type Diagnostic } from "../shared/types.js";
import type { BoardConfig, BoardRead, BoardSource, Prints } from "./board-source.js";
import { WorkerCallError, WorkerGone } from "./worker-host.js";

const DEBOUNCE_MS = 250;
/** Continuous writes are still shown within a second. */
const MAX_WAIT_MS = 750;
export const IDLE_MS = 10 * 60_000;
export const RESCAN_WATCHED_MS = 5 * 60_000;
export const RESCAN_UNWATCHED_MS = 60_000;
const MAX_WATCHED = 3;
/** Admission could not be decided: ask again after this. */
const ADMISSION_RETRY_MS = 1_000;

export interface IndexLogger {
  info(message: string): void;
  warn(message: string): void;
}

export interface BoardIndexOptions {
  source: BoardSource;
  /** `undefined`: cannot be decided now. */
  admit: (cwd: string) => Promise<boolean | undefined>;
  broadcast: (message: BoardChangedMessage) => void;
  log: IndexLogger;
}

/** The index of a folder cannot be built now; the next request tries again. */
export class IndexUnavailable extends Error {}
/** `tickets/config.yaml` went away. */
export class NotATicketRepo extends Error {}

/** What the board knows of one ticket. Neither: it had no folder when it was read. */
interface Entry {
  /** The ticket's change number when it was read. */
  seq: number;
  card?: Card;
  message?: string;
}

export interface FolderView {
  config?: BoardConfig;
  configError?: string;
  cards: Card[];
  /** In key order. */
  diagnostics: Diagnostic[];
}

type WatchState = "none" | "attaching" | "on" | "failed";

class Folder {
  readonly root: string;
  /** The spelling admitted last; background work is admitted under it. */
  cwd: string;
  entries = new Map<string, Entry>();
  config: BoardConfig | undefined;
  configError: string | undefined;
  built = false;
  building: Promise<void> | undefined;
  prints = new Map<string, string>();
  other: string | undefined;
  /** Changes seen per ticket since the folder is indexed. */
  readonly seqs = new Map<string, number>();
  watch: WatchState = "none";
  attaching: Promise<void> | undefined;
  readonly dirty = new Set<string>();
  dirtyAll = false;
  dirtySince = 0;
  flushTimer: NodeJS.Timeout | undefined;
  rescanTimer: NodeJS.Timeout | undefined;
  idleTimer: NodeJS.Timeout | undefined;
  dropped = false;

  constructor(root: string, cwd: string) {
    this.root = root;
    this.cwd = cwd;
  }
}

const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const codeOf = (error: unknown): string | undefined => (error instanceof WorkerCallError ? error.code : undefined);
const SAFE_NAME = /^[a-z][a-z0-9_-]{0,63}$/;

function statusProblem(status: string): string {
  const named = SAFE_NAME.test(status) ? `status \`${status}\`` : "the status";
  return `${named} is no active state of the workflow; run \`tix validate\``;
}

export const currentStatus = (config: BoardConfig, status: string): string =>
  Object.hasOwn(config.formerNames.status, status) ? config.formerNames.status[status] : status;

export class BoardIndex {
  private readonly o: BoardIndexOptions;
  private readonly folders = new Map<string, Folder>();
  private readonly counts = new Map<string, number>();
  /** One build or re-scan at a time in the whole server. */
  private queue: Promise<unknown> = Promise.resolve();
  private closed = false;

  constructor(options: BoardIndexOptions) {
    this.o = options;
  }

  /** Tickets not in a `done`-category state, as last counted. Never builds. */
  openCount(root: string): number | undefined {
    const folder = this.folders.get(root);
    if (folder?.built && folder.config) this.counts.set(root, countOpen(folder, folder.config));
    return this.counts.get(root);
  }

  /** The folder's board, built when there is none. */
  async view(root: string, cwd: string): Promise<FolderView> {
    let folder = this.folders.get(root);
    if (!folder) {
      folder = new Folder(root, cwd);
      this.folders.set(root, folder);
    }
    this.touch(folder, cwd);
    if (!folder.built) await this.build(folder);
    return viewOf(folder);
  }

  /** Are changes shown as they happen? `undefined` while the folder has no index. Counts as use of the folder. */
  async liveUpdates(root: string, cwd: string): Promise<boolean | undefined> {
    const folder = this.folders.get(root);
    if (!folder?.built) return undefined;
    this.touch(folder, cwd);
    await folder.attaching;
    return folder.watch === "on";
  }

  /** Number of folders with an index. */
  get size(): number {
    return this.folders.size;
  }

  close(): void {
    this.closed = true;
    for (const folder of [...this.folders.values()]) this.drop(folder);
    this.o.source.close();
  }

  // ── use ────────────────────────────────────────────────────────────────────

  private touch(folder: Folder, cwd: string): void {
    folder.cwd = cwd;
    clearTimeout(folder.idleTimer);
    folder.idleTimer = later(() => this.drop(folder), IDLE_MS);
    if (folder.watch === "none" && [...this.folders.values()].filter((f) => f.watch === "on" || f.watch === "attaching").length < MAX_WATCHED) {
      folder.attaching = this.attach(folder);
    }
  }

  private drop(folder: Folder): void {
    if (folder.dropped) return;
    folder.dropped = true;
    if (folder.built && folder.config) this.counts.set(folder.root, countOpen(folder, folder.config));
    this.folders.delete(folder.root);
    for (const timer of [folder.idleTimer, folder.rescanTimer, folder.flushTimer]) clearTimeout(timer);
    if (folder.watch === "on" || folder.watch === "attaching") this.o.source.unwatch(folder.root);
  }

  // ── watch ──────────────────────────────────────────────────────────────────

  private async attach(folder: Folder): Promise<void> {
    folder.watch = "attaching";
    try {
      await this.o.source.watch(folder.root, {
        onChange: (file) => this.changed(folder, file),
        onDown: (reason, retry) => {
          this.o.log.warn(`watch lost folder=${folder.root}: ${reason}; live updates off`);
          this.watchDown(folder, retry ? "none" : "failed");
        },
      });
    } catch (error) {
      if (folder.dropped) return;
      this.o.log.warn(`watch attach failed folder=${folder.root}: ${reasonOf(error)}; live updates off`);
      // With a new worker the next request may try again.
      this.watchDown(folder, error instanceof WorkerGone ? "none" : "failed");
      return;
    }
    if (folder.dropped) {
      this.o.source.unwatch(folder.root);
      return;
    }
    folder.watch = "on";
    // Changes made before the watch stood would else wait for the next re-scan.
    if (folder.built) this.scheduleRescan(folder, 0);
  }

  private watchDown(folder: Folder, state: WatchState): void {
    folder.watch = state;
    if (folder.built && !folder.dropped) this.scheduleRescan(folder);
  }

  private changed(folder: Folder, file: string | null): void {
    if (folder.dropped) return;
    const parts = file?.split(/[\\/]/) ?? [];
    const name = parts.at(-1);
    if (file === ".lock" || name?.endsWith(".tix-tmp")) return;
    if (TICKET_KEY.test(parts[0] ?? "")) this.markDirty(folder, parts[0]);
    else folder.dirtyAll = true;
    this.armFlush(folder);
  }

  private markDirty(folder: Folder, key: string): void {
    folder.seqs.set(key, (folder.seqs.get(key) ?? 0) + 1);
    folder.dirty.add(key);
  }

  private armFlush(folder: Folder): void {
    const now = Date.now();
    if (!folder.flushTimer) folder.dirtySince = now;
    clearTimeout(folder.flushTimer);
    const wait = Math.min(DEBOUNCE_MS, folder.dirtySince + MAX_WAIT_MS - now);
    folder.flushTimer = later(() => void this.flush(folder), Math.max(0, wait));
  }

  private async flush(folder: Folder): Promise<void> {
    folder.flushTimer = undefined;
    const keys = [...folder.dirty].sort(compareKeys);
    const all = folder.dirtyAll || keys.length > MAX_KEYS;
    folder.dirty.clear();
    folder.dirtyAll = false;
    const admitted = await this.admitted(folder);
    if (folder.dropped) return;
    if (!admitted) {
      for (const key of keys) folder.dirty.add(key);
      folder.dirtyAll ||= all;
      folder.flushTimer ??= later(() => void this.flush(folder), ADMISSION_RETRY_MS);
      return;
    }
    try {
      if (all) await this.exclusive(async () => folder.dropped || this.readAll(folder));
      else await this.readKeys(folder, keys);
    } catch (error) {
      if (folder.dropped) return;
      this.o.log.warn(`re-read failed folder=${folder.root}: ${reasonOf(error)}`);
      // The next re-scan finds them changed again.
      if (all) folder.other = undefined;
      for (const key of keys) folder.prints.delete(key);
      return;
    }
    this.announce(folder, all ? "*" : keys);
  }

  /** Is the folder still admitted? A refused one is dropped. */
  private async admitted(folder: Folder): Promise<boolean> {
    const answer = await this.o.admit(folder.cwd);
    if (answer === false) this.drop(folder);
    return answer === true;
  }

  private announce(folder: Folder, keys: string[] | "*"): void {
    if (folder.dropped || !folder.built) return;
    this.o.broadcast({ type: BOARD_CHANGED, cwd: folder.root, keys });
  }

  // ── build and re-scan ──────────────────────────────────────────────────────

  private exclusive<T>(run: () => Promise<T>): Promise<T> {
    const result = this.queue.then(run);
    this.queue = result.catch(() => {});
    return result;
  }

  private build(folder: Folder): Promise<void> {
    folder.building ??= (async () => {
      try {
        await folder.attaching;
        await this.exclusive(() => this.readAll(folder));
        folder.built = true;
        if (!folder.dropped) this.scheduleRescan(folder);
      } catch (error) {
        this.drop(folder);
        if (codeOf(error) === "not-a-ticket-repo") throw new NotATicketRepo(reasonOf(error));
        this.o.log.warn(`index build failed folder=${folder.root}: ${reasonOf(error)}`);
        throw new IndexUnavailable(reasonOf(error));
      } finally {
        folder.building = undefined;
      }
    })();
    return folder.building;
  }

  private async readAll(folder: Folder): Promise<void> {
    const started = Date.now();
    const seqs = new Map(folder.seqs);
    let read: BoardRead;
    try {
      read = await this.o.source.read(folder.root);
    } catch (error) {
      if (codeOf(error) !== "validation-failed") throw error;
      folder.configError = `${reasonOf(error).slice(0, 500)}. Run \`tix validate\` to see every problem.`;
      folder.config = undefined;
      folder.entries.clear();
      folder.prints.clear();
      folder.other = undefined;
      this.o.log.info(`index has a config error folder=${folder.root} ms=${Date.now() - started}`);
      return;
    }
    folder.configError = undefined;
    folder.config = read.config;
    // A ticket that is gone has no entry in the result.
    for (const [key, entry] of folder.entries) if (entry.seq <= (seqs.get(key) ?? 0)) folder.entries.delete(key);
    store(folder, read, seqs);
    folder.prints = new Map(read.prints.tickets);
    folder.other = read.prints.other;
    this.o.log.info(`index built folder=${folder.root} tickets=${folder.entries.size} ms=${Date.now() - started}`);
  }

  /** Read some tickets again. Never waits for a build, so that a change is shown at once. */
  private async readKeys(folder: Folder, keys: readonly string[]): Promise<void> {
    if (keys.length === 0) return;
    const seqs = new Map(folder.seqs);
    let read: BoardRead;
    try {
      read = await this.o.source.read(folder.root, keys);
    } catch (error) {
      // The config broke. Its own change event or the next re-scan rebuilds the board.
      if (codeOf(error) === "validation-failed") return;
      throw error;
    }
    store(folder, read, seqs);
    for (const key of keys) folder.prints.delete(key);
    for (const [key, print] of read.prints.tickets) folder.prints.set(key, print);
  }

  private scheduleRescan(folder: Folder, ms = folder.watch === "on" ? RESCAN_WATCHED_MS : RESCAN_UNWATCHED_MS): void {
    clearTimeout(folder.rescanTimer);
    folder.rescanTimer = later(() => void this.rescan(folder), ms);
  }

  private async rescan(folder: Folder): Promise<void> {
    const started = Date.now();
    try {
      const admitted = await this.admitted(folder);
      if (folder.dropped || !admitted) return;
      const changed = await this.exclusive(() => this.readChanged(folder));
      if (folder.dropped) return;
      this.o.log.info(`re-scan folder=${folder.root} tickets=${folder.entries.size} changed=${changed === "*" ? "all" : changed.length} ms=${Date.now() - started}`);
      if (changed === "*" || changed.length > 0) this.announce(folder, changed);
    } catch (error) {
      if (!folder.dropped) this.o.log.warn(`re-scan failed folder=${folder.root}: ${reasonOf(error)}; the index is kept`);
    } finally {
      if (!folder.dropped && !this.closed) this.scheduleRescan(folder);
    }
  }

  private async readChanged(folder: Folder): Promise<string[] | "*"> {
    if (folder.dropped) return [];
    const prints: Prints = await this.o.source.scan(folder.root);
    if (prints.other !== folder.other) {
      const broken = folder.configError;
      await this.readAll(folder);
      // A config that stays broken in the same way is no news.
      return broken !== undefined && broken === folder.configError ? [] : "*";
    }
    const now = new Map(prints.tickets);
    const gone = [...folder.prints.keys()].filter((key) => !now.has(key));
    const keys = [...prints.tickets.flatMap(([key, print]) => (folder.prints.get(key) === print ? [] : [key])), ...gone];
    await this.readKeys(folder, keys);
    return keys.length > MAX_KEYS ? "*" : keys.sort(compareKeys);
  }
}

/** A timer that keeps no process alive. */
function later(run: () => void, ms: number): NodeJS.Timeout {
  const timer = setTimeout(run, ms);
  timer.unref();
  return timer;
}

/** Take over what was read, except where a newer read is stored. */
function store(folder: Folder, read: BoardRead, seqs: ReadonlyMap<string, number>): void {
  const states = new Set(read.config.states.map((s) => s.name));
  const put = (key: string, entry: Omit<Entry, "seq">) => {
    const seq = seqs.get(key) ?? 0;
    if (seq >= (folder.entries.get(key)?.seq ?? 0)) folder.entries.set(key, { ...entry, seq });
  };
  for (const card of read.cards) put(card.key, states.has(currentStatus(read.config, card.status)) ? { card } : { message: statusProblem(card.status) });
  for (const { key, reason } of read.unreadable) put(key, { message: reason });
  for (const key of read.missing) put(key, {});
}

const countOpen = (folder: Folder, config: BoardConfig): number => {
  const done = new Set(config.states.filter((s) => s.category === "done").map((s) => s.name));
  let open = 0;
  for (const { card } of folder.entries.values()) if (card && !done.has(currentStatus(config, card.status))) open++;
  return open;
};

function viewOf(folder: Folder): FolderView {
  const entries = [...folder.entries];
  return {
    ...(folder.config ? { config: folder.config } : {}),
    ...(folder.configError === undefined ? {} : { configError: folder.configError }),
    cards: entries.flatMap(([, { card }]) => (card ? [card] : [])),
    diagnostics: entries.flatMap(([key, { message }]) => (message === undefined ? [] : [{ key, message }])).sort((a, b) => compareKeys(a.key, b.key)),
  };
}
