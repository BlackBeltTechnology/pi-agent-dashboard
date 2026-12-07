/**
 * E18 — existing-only open is side-effect free (change:
 * improve-kb-settings-sources-and-search, D8 spike). It must work on a WAL file
 * after the writer closed (no -shm sidecar) and on a DELETE-mode file, without
 * changing journal mode, size or mtime.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { indexSource } from "../indexer.js";
import { SqliteFtsStore } from "../sqlite-store.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "kb-open-existing-"));
  dirs.push(d);
  return d;
};

function journalMode(path: string): string {
  const db = new DatabaseSync(path);
  try {
    return String((db.prepare("PRAGMA journal_mode").get() as { journal_mode: string }).journal_mode);
  } finally {
    db.close();
  }
}

describe("SqliteFtsStore.openExisting", () => {
  it("returns null for a missing file and creates nothing", () => {
    const p = join(tmp(), "nope", "index.db");
    expect(SqliteFtsStore.openExisting(p)).toBeNull();
    expect(existsSync(p)).toBe(false);
  });

  it("a path that disappears between the final stat and the open is not created (null, no file)", () => {
    const p = join(tmp(), "vanish.db");
    const w = new SqliteFtsStore(p);
    w.init();
    w.checkpointAndClose();
    let failed = 0;
    const s = SqliteFtsStore.openExisting(p, {
      beforeOpen: (attempt) => {
        if (attempt === 1) for (const ext of ["", "-wal", "-shm"]) rmSync(p + ext, { force: true });
      },
      afterOpenFailed: () => { failed++; }, // no republication: the retry's stat finds nothing
    });
    expect(s).toBeNull();
    expect(failed).toBe(1);
    expect(existsSync(p)).toBe(false); // a read-write open would have created an empty schema-less file here
  });

  // B2 (review r10): a worktree can be removed and re-created under the shared query worker, so the
  // open can fail while the path exists again a moment later. One bounded reopen picks it up.
  it("B2: a path republished after the first open failed is opened by the second attempt", () => {
    const p = join(tmp(), "republish.db");
    const w = new SqliteFtsStore(p);
    w.init();
    w.checkpointAndClose();
    const attempts: number[] = [];
    let failed = 0;
    const s = SqliteFtsStore.openExisting(p, {
      beforeOpen: (attempt) => {
        attempts.push(attempt);
        if (attempt === 1) for (const ext of ["", "-wal", "-shm"]) rmSync(p + ext, { force: true });
      },
      afterOpenFailed: () => {
        failed++;
        const r = new SqliteFtsStore(p); // the republished, valid db
        r.init();
        r.checkpointAndClose();
      },
    });
    expect(s).not.toBeNull();
    expect(attempts).toEqual([1, 2]);
    expect(failed).toBe(1);
    expect(s?.counts()).toMatchObject({ files: 0, chunks: 0 });
    s?.close();
  });

  it("B2: a path that stays unopenable (a directory) propagates the error after one retry", () => {
    const p = join(tmp(), "a-directory.db");
    mkdirSync(p);
    const attempts: number[] = [];
    let failed = 0;
    expect(() => SqliteFtsStore.openExisting(p, { beforeOpen: (a) => { attempts.push(a); }, afterOpenFailed: () => { failed++; } })).toThrow();
    expect(attempts).toEqual([1, 2]); // exactly one bounded reopen
    expect(failed).toBe(1);
  });

  it("opens a path holding URI metacharacters (space, ?, #, %) as that literal file", () => {
    const d = tmp();
    const p = join(d, "a b?c#d%e.db");
    const w = new SqliteFtsStore(p);
    w.init();
    w.checkpointAndClose();
    const s = SqliteFtsStore.openExisting(p);
    expect(s?.counts()).toMatchObject({ files: 0, chunks: 0 });
    s?.close();
  });

  it("returns null for a 0-byte file", () => {
    const p = join(tmp(), "empty.db");
    writeFileSync(p, "");
    expect(SqliteFtsStore.openExisting(p)).toBeNull();
  });

  it("WAL file after writer close(): reads work, mode/size/mtime unchanged", () => {
    const p = join(tmp(), "wal.db");
    const w = new SqliteFtsStore(p);
    w.init();
    w.close();
    const size = statSync(p).size;
    const mtime = statSync(p).mtimeMs;
    const s = SqliteFtsStore.openExisting(p);
    expect(s).not.toBeNull();
    expect(s?.counts()).toMatchObject({ files: 0, chunks: 0 });
    expect(s?.hasCurrentSchema()).toEqual({ table: true, current: true });
    s?.close();
    expect(statSync(p).size).toBe(size);
    expect(statSync(p).mtimeMs).toBe(mtime);
    expect(journalMode(p)).toBe("wal");
  });

  it("DELETE-mode file: opened without switching to WAL", () => {
    const p = join(tmp(), "delete.db");
    const raw = new DatabaseSync(p);
    raw.exec("PRAGMA journal_mode=DELETE");
    raw.close();
    const w = new SqliteFtsStore(p, { existingOnly: true });
    w.init();
    w.close();
    const size = statSync(p).size;
    const s = SqliteFtsStore.openExisting(p);
    expect(s?.counts()).toMatchObject({ files: 0, chunks: 0 });
    s?.close();
    expect(statSync(p).size).toBe(size);
    expect(journalMode(p)).toBe("delete");
  });

  // B2 (review r1): coverage rerank reads term document-frequencies through an
  // fts5vocab view. The persistent `CREATE VIRTUAL TABLE chunks_vocab` DDL would
  // WRITE to the saved index from a "read-only" search.
  it("B2 search with coverage rerank on never writes DDL into the saved index", async () => {
    const dir = tmp();
    const docs = join(dir, "docs");
    mkdirSync(docs);
    writeFileSync(join(docs, "a.md"), "# Alpha\n\nAlpha widgets bridge the gadgets in a long enough paragraph of prose.\n");
    writeFileSync(join(docs, "b.md"), "# Beta\n\nBeta widgets also bridge other gadgets in a different long paragraph of prose.\n");
    const p = join(dir, "index.db");
    const w = new SqliteFtsStore(p);
    w.init();
    await indexSource(w, { root: "docs", dir: docs }, {});
    w.close();

    const hasVocab = (): boolean => {
      const db = new DatabaseSync(p);
      try {
        return db.prepare("SELECT 1 FROM sqlite_master WHERE name LIKE 'chunks_vocab%'").get() !== undefined;
      } finally {
        db.close();
      }
    };
    expect(hasVocab()).toBe(false);
    const size = statSync(p).size;
    const mtime = statSync(p).mtimeMs;

    const s = SqliteFtsStore.openExisting(p);
    const hits = s?.search("alpha widgets", { coverageRerank: true });
    s?.close();
    expect(hits?.length).toBeGreaterThanOrEqual(2); // rerank needs >= 2 hits to reach documentFrequencies
    expect(hasVocab()).toBe(false);
    expect(statSync(p).size).toBe(size);
    expect(statSync(p).mtimeMs).toBe(mtime);
  });
});
