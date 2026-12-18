/**
 * Package-scoped models store for the server runtime (D1).
 *
 * Applied global package providers (`isShared(id)`) read and write pi's own
 * `models-store.json`, so a list the server fetched reaches every pi session.
 * Every other id stays in an in-memory map, exactly like pi's
 * `InMemoryCodingAgentModelsStore` (built-in serving is unchanged).
 *
 * File access mirrors pi's `FileModelsStore`: a `proper-lockfile` lock on the
 * path (`realpath: true`, `stale: 30_000`, retried with backoff up to 30 s), a
 * read under the lock, per-key read-modify-write, 2-space JSON written in place.
 *
 * See change: refresh-session-models-on-provider-change.
 */
import { existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, resolve } from "node:path";

/** pi-ai `ModelsStoreEntry` (structural; the server does not depend on pi-ai directly). */
export interface ModelsStoreEntry {
  models: readonly unknown[];
  lastModified?: number;
  checkedAt?: number;
  etag?: string;
}

interface ModelsStoreOperationOptions {
  signal?: AbortSignal;
}

const lockfile = createRequire(import.meta.url)("proper-lockfile") as typeof import("proper-lockfile");

const STALE_MS = 30_000;
const MAX_DELAY_MS = 2_000;
const FILE_MODE = { encoding: "utf-8", mode: 0o600 } as const;

export interface PackageSharedModelsStoreOptions {
  isShared: (providerId: string) => boolean;
  path: string;
  log?: (line: string) => void;
}

type StoreData = Record<string, ModelsStoreEntry>;

/** Implements pi-ai `ModelsStore` (`read` / `write` / `delete`). */
export class PackageSharedModelsStore {
  private readonly memory = new Map<string, ModelsStoreEntry>();
  private readonly isShared: (id: string) => boolean;
  readonly path: string;
  private readonly log: (line: string) => void;
  private corruptLogged = false;

  constructor(opts: PackageSharedModelsStoreOptions) {
    this.isShared = opts.isShared;
    this.path = opts.path;
    this.log = opts.log ?? ((line) => console.warn(line));
  }

  async read(providerId: string, options?: ModelsStoreOperationOptions): Promise<ModelsStoreEntry | undefined> {
    options?.signal?.throwIfAborted();
    if (!this.isShared(providerId)) {
      const e = this.memory.get(providerId);
      return e ? structuredClone(e) : undefined;
    }
    if (!existsSync(this.path)) return undefined;
    const data = await this.withLock((content) => ({ result: this.parse(content) }), options);
    const e = data?.[providerId];
    return e ? structuredClone(e) : undefined;
  }

  async write(providerId: string, entry: ModelsStoreEntry, options?: ModelsStoreOperationOptions): Promise<void> {
    options?.signal?.throwIfAborted();
    if (!this.isShared(providerId)) {
      this.memory.set(providerId, structuredClone(entry));
      return;
    }
    await this.update((data) => {
      data[providerId] = structuredClone(entry);
    }, options);
  }

  async delete(providerId: string, options?: ModelsStoreOperationOptions): Promise<void> {
    options?.signal?.throwIfAborted();
    if (!this.isShared(providerId)) {
      this.memory.delete(providerId);
      return;
    }
    if (!existsSync(this.path)) return;
    await this.update((data) => {
      delete data[providerId];
    }, options);
  }

  private async update(mutate: (data: StoreData) => void, options?: ModelsStoreOperationOptions): Promise<void> {
    await this.withLock((content) => {
      const data = this.parse(content);
      if (!data) throw new Error(`${basename(this.path)} is not valid JSON; not writing`);
      mutate(data);
      return { result: undefined, next: JSON.stringify(data, null, 2) };
    }, options);
  }

  /** `undefined` = unparsable (logged once). A missing / empty file is `{}`. */
  private parse(content: string | undefined): StoreData | undefined {
    if (!content) return {};
    try {
      const data = JSON.parse(content.replace(/^\uFEFF/, "")) as unknown;
      if (data && typeof data === "object" && !Array.isArray(data)) return data as StoreData;
    } catch {
      // fall through
    }
    if (!this.corruptLogged) {
      this.corruptLogged = true;
      this.log(`[shared-models-store] ${this.path} is not valid JSON; package model lists are not persisted`);
    }
    return undefined;
  }

  private async withLock<T>(
    fn: (content: string | undefined) => { result: T; next?: string },
    options?: ModelsStoreOperationOptions,
  ): Promise<T> {
    if (!existsSync(this.path)) {
      mkdirSync(dirname(this.path), { recursive: true });
      // Exclusive create: never truncate a file another process created after the check.
      // A dangling symlink (EEXIST yet still missing) gets its final target created the same way.
      createExclusive(this.path);
      if (!existsSync(this.path)) createExclusive(danglingTarget(this.path));
    }
    const release = await acquireLock(this.path, options?.signal);
    try {
      options?.signal?.throwIfAborted();
      const content = existsSync(this.path) ? readFileSync(this.path, "utf-8") : undefined;
      const { result, next } = fn(content);
      if (next !== undefined) writeFileSync(this.path, next, FILE_MODE);
      return result;
    } finally {
      await release().catch(() => {});
    }
  }
}

/** Follow a symlink chain (real parent dirs, ≤ 40 hops) to the first missing path. */
function danglingTarget(path: string): string {
  let p = path;
  for (let hop = 0; hop < 40; hop++) {
    let link: string;
    try {
      if (!lstatSync(p).isSymbolicLink()) return p;
      link = readlinkSync(p);
    } catch {
      return p; // missing: this is the file to create
    }
    p = resolve(realpathSync(dirname(p)), link);
  }
  return p;
}

function createExclusive(path: string): void {
  try {
    writeFileSync(path, "{}", { ...FILE_MODE, flag: "wx" });
  } catch (err) {
    if ((err as { code?: string }).code !== "EEXIST") throw err;
  }
}

/** pi's `acquireLockAsync`: retries ELOCKED with backoff until a 30 s deadline. */
async function acquireLock(path: string, signal?: AbortSignal): Promise<() => Promise<void>> {
  const deadline = Date.now() + STALE_MS;
  let retry = 0;
  for (;;) {
    signal?.throwIfAborted();
    try {
      return await lockfile.lock(path, { retries: 0, stale: STALE_MS, realpath: true });
    } catch (err) {
      const code = (err as { code?: string }).code;
      const remaining = deadline - Date.now();
      if (code !== "ELOCKED" || remaining <= 0) throw err;
      const base = Math.min(10 * 2 ** retry, MAX_DELAY_MS / 2);
      retry++;
      await new Promise((r) => setTimeout(r, Math.min(Math.round(base * (1 + Math.random())), remaining)));
    }
  }
}
