/** The tree the format core checks: the files of the checkout, or of a commit, behind its synchronous adapter. */
import { MAX_FILE_BYTES, type ReadAdapter, type TreeRef } from "../format/source.js";
import { asIo, TicketError } from "./errors.js";
import type { Operation } from "./operation.js";
import type { EntryStat } from "./seams.js";
import { changeDirectories } from "./submodules.js";

const isToolFile = (path: string): boolean => path === "tickets/.lock" || path.endsWith(".tix-tmp");

/** Every file under a directory, symlinks as they are. */
function walk(op: Operation, directory: string): string[] {
  const { fs } = op.seams;
  const out: string[] = [];
  const visit = (path: string): void => {
    for (const name of fs.list(op.path(path)).sort()) {
      const child = `${path}/${name}`;
      if (fs.stat(op.path(child))?.type === "directory") visit(child);
      else out.push(child);
    }
  };
  op.assertNoSymlink(directory);
  if (fs.stat(op.path(directory))?.type === "directory") visit(directory);
  return out;
}

/**
 * Files under `tickets/` that would be committed: tracked or new, not ignored, and still there (design D3). Tree mode:
 * every file but the tool's own.
 */
async function trackedTicketFiles(op: Operation): Promise<string[]> {
  if (!op.isGit) {
    try {
      return walk(op, "tickets").filter((path) => !isToolFile(path));
    } catch (error) {
      throw asIo(error, "reading tickets/");
    }
  }
  op.assertNoSymlink("tickets");
  const listed = await op.gitList(["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "tickets/"]);
  return [...new Set(listed)].filter((path) => !isToolFile(path) && op.seams.fs.stat(op.path(path)) !== undefined);
}

/** One tracked path per openspec change, so that the check of linked changes finds their directories. */
export async function changeFiles(op: Operation): Promise<string[]> {
  const { active, archived } = await changeDirectories(op);
  return [...active, ...archived].map((path) => `${path}/proposal.md`);
}

const isText = (path: string): boolean => !/^tickets\/[^/]+\/attachments\//.test(path);

/**
 * The checkout as the check sees it. Texts are kept from the first read on, so that a second check after `refresh`
 * reads again only what changed or was named.
 */
export class WorkingTree {
  private readonly op: Operation;
  private readonly stats = new Map<string, EntryStat | undefined>();
  private readonly texts = new Map<string, Uint8Array>();
  files: string[] = [];
  changes: string[] = [];

  constructor(op: Operation) {
    this.op = op;
  }

  async scan(): Promise<void> {
    this.files = await trackedTicketFiles(this.op);
    this.changes = await changeFiles(this.op);
  }

  private stat(path: string): EntryStat | undefined {
    if (!this.stats.has(path)) this.stats.set(path, this.op.seams.fs.stat(this.op.path(path)));
    return this.stats.get(path);
  }

  private text(path: string): Uint8Array {
    let bytes = this.texts.get(path);
    if (!bytes) {
      // The check names the symlink; nothing behind it is opened.
      this.op.assertNoSymlink(path);
      this.stat(path);
      bytes = this.op.seams.fs.read(this.op.path(path));
      this.texts.set(path, bytes);
    }
    return bytes;
  }

  /** Read everything that will be checked, in batches, so that the check itself waits for no disk. */
  async load(): Promise<void> {
    for (const [i, path] of this.files.entries()) {
      if (i % 500 === 499) await this.op.breathe();
      const stat = this.stat(path);
      if (stat?.type !== "file" || !isText(path) || stat.size > MAX_FILE_BYTES) continue;
      try {
        this.text(path);
      } catch {
        // The check asks again and reports it.
      }
    }
  }

  /** Forget the folders named, and every file that changed since it was read. */
  async refresh(folders: ReadonlySet<string>): Promise<void> {
    const known = new Map(this.stats);
    this.stats.clear();
    this.files = await trackedTicketFiles(this.op);
    for (const path of [...this.texts.keys()]) {
      if (folders.has(path.split("/")[1]) || this.stat(path)?.signature !== known.get(path)?.signature) this.texts.delete(path);
    }
    await this.load();
  }

  ref(): TreeRef {
    const adapter: ReadAdapter = {
      read: (path) => this.text(path),
      type: (path) => {
        const type = this.stat(path)?.type;
        if (type === "other") throw new Error("the entry is no regular file");
        return type;
      },
      size: (path) => this.stat(path)?.size ?? 0,
      chunks: (path) => this.op.seams.fs.chunks(this.op.path(path)),
    };
    return { adapter, trackedFiles: [...this.files, ...this.changes] };
  }
}

// ── commits ──────────────────────────────────────────────────────────────────

export interface Blob {
  mode: string;
  sha: string;
  size: number;
}

/** The core's budget: a larger downloaded attachment is not verified. */
export const LARGEST_HASHED = 64 * 1024 * 1024;

/** Files of a commit (or of the index) under the given paths. */
export async function listCommit(op: Operation, commit: string, paths: readonly string[] = ["tickets/"]): Promise<Map<string, Blob>> {
  const entries = await op.gitList(["ls-tree", "-r", "-z", "-l", "--full-tree", commit, "--", ...paths]);
  const blobs = new Map<string, Blob>();
  for (const entry of entries) {
    const tab = entry.indexOf("\t");
    const [mode, type, sha, size] = entry.slice(0, tab).split(/ +/);
    if (type === "blob") blobs.set(entry.slice(tab + 1), { mode, sha, size: Number(size) });
  }
  return blobs;
}

/** Contents by object id. */
export async function readBlobs(op: Operation, shas: Iterable<string>): Promise<Map<string, Buffer>> {
  const wanted = [...new Set(shas)];
  const out = new Map<string, Buffer>();
  if (wanted.length === 0) return out;
  const batch = await op.gitOutput(["cat-file", "--batch"], wanted.map((sha) => `${sha}\n`).join(""));
  let at = 0;
  for (const sha of wanted) {
    const eol = batch.indexOf(10, at);
    const [, type, size] = batch.subarray(at, eol).toString("utf8").split(" ");
    if (type !== "blob") throw new TicketError("external-tool", `git has no object ${sha}; is the clone complete?`, { command: "git cat-file --batch" });
    out.set(sha, batch.subarray(eol + 1, eol + 1 + Number(size)));
    at = eol + 1 + Number(size) + 1;
  }
  return out;
}

/** A tree of blobs. `extra` paths count as tracked without being readable. */
export function blobTree(blobs: ReadonlyMap<string, Blob>, contents: ReadonlyMap<string, Uint8Array>, extra: readonly string[] = []): TreeRef {
  const directories = new Set<string>();
  for (const path of blobs.keys()) for (let i = path.indexOf("/"); i >= 0; i = path.indexOf("/", i + 1)) directories.add(path.slice(0, i));
  return {
    trackedFiles: [...blobs.keys(), ...extra],
    adapter: {
      type: (path) => {
        const blob = blobs.get(path);
        if (blob) return blob.mode === "120000" ? "symlink" : "file";
        return directories.has(path) ? "directory" : undefined;
      },
      size: (path) => blobs.get(path)?.size ?? 0,
      read: (path) => {
        const content = contents.get(blobs.get(path)?.sha ?? "");
        if (!content) throw new Error("the object was not loaded");
        return content;
      },
    },
  };
}

/** The `tickets/` tree of a commit. */
export async function commitTree(op: Operation, commit: string, extra: readonly string[] = []): Promise<TreeRef> {
  const blobs = await listCommit(op, commit);
  const loadable = [...blobs].filter(([path, b]) => b.size <= (isText(path) ? MAX_FILE_BYTES : LARGEST_HASHED)).map(([, b]) => b.sha);
  return blobTree(blobs, await readBlobs(op, loadable), extra);
}

