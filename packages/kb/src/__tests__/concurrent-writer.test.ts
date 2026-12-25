// A batch must not fail when ANOTHER connection commits between the batch's first read and its first
// write. With a deferred `BEGIN`, the read pins a WAL snapshot; the later write cannot upgrade a stale
// snapshot and SQLite returns SQLITE_BUSY ("database is locked") at once — `busy_timeout` never applies.
// Seen live: dashboard reindex vs. a pi session's freshness pass on the same index file.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { afterEach, beforeEach, expect, it } from "vitest";
import { indexSource } from "../indexer.js";
import { SqliteFtsStore } from "../sqlite-store.js";

let d: string;
beforeEach(() => {
  d = mkdtempSync(join(tmpdir(), "kb-concurrent-"));
});
afterEach(() => rmSync(d, { recursive: true, force: true }));

it("a batch survives another writer committing between its read and its write", async () => {
  const docs = join(d, "docs");
  mkdirSync(docs);
  writeFileSync(join(docs, "a.md"), "# A\n\nalpha\n");
  writeFileSync(join(docs, "b.md"), "# B\n\nbeta\n");
  const dbPath = join(d, "kb.db");
  const store = new SqliteFtsStore(dbPath);
  store.init();
  const other = new SqliteFtsStore(dbPath, { busyTimeoutMs: 0 });
  try {
    await indexSource(store, { root: "docs", dir: docs }, {});
    // Second pass: a.md is unchanged (read only), b.md changed (read → write).
    writeFileSync(join(docs, "b.md"), "# B\n\nbeta changed\n");
    let file = 0;
    const stats = await indexSource(store, { root: "docs", dir: docs }, {
      heartbeat: () => {
        if (++file !== 2) return;
        // The other writer commits after a.md's read. Under BEGIN IMMEDIATE it cannot get the
        // lock (same thread, timeout 0) and fails instead — that is the serialization we want.
        try {
          other.setFileState("other", "x.md", { mtimeMs: 1, sha256: "x" });
        } catch { /* lock held by the batch */ }
      },
    });
    expect(stats.changed).toBe(1);
  } finally {
    other.close();
    store.close();
  }
});

// The last connection to close holds an exclusive lock while it checkpoints. `PRAGMA journal_mode=WAL` reads
// the file, so without a busy timeout already set it fails at once. Seen live: a dashboard reindex opening
// the index while a request closed its own handle.
/** Another thread holds the database exclusively for `ms` from the returned promise's resolution. */
async function holdExclusively(dbPath: string, ms: number): Promise<Worker> {
  const worker = new Worker(
    `const { workerData, parentPort } = require("node:worker_threads");
     const db = new (require("node:sqlite").DatabaseSync)(workerData.dbPath);
     db.exec("PRAGMA locking_mode=EXCLUSIVE; BEGIN IMMEDIATE; CREATE TABLE held(a); COMMIT");
     parentPort.postMessage("held");
     setTimeout(() => db.close(), workerData.ms);`,
    { eval: true, workerData: { dbPath, ms } },
  );
  await new Promise<void>((resolve, reject) => {
    worker.once("message", () => resolve());
    worker.once("error", reject);
  });
  return worker;
}

it("opening waits for a connection that holds the file exclusively", async () => {
  const dbPath = join(d, "kb.db");
  new SqliteFtsStore(dbPath).close();
  const holder = await holdExclusively(dbPath, 200);
  try {
    const store = new SqliteFtsStore(dbPath);
    store.init();
    store.close();
  } finally {
    await holder.terminate();
  }
});

it("busyTimeoutMs 0 still fails at once instead of waiting", async () => {
  const dbPath = join(d, "kb.db");
  new SqliteFtsStore(dbPath).close();
  const holder = await holdExclusively(dbPath, 60_000);
  try {
    expect(() => new SqliteFtsStore(dbPath, { busyTimeoutMs: 0 })).toThrow(/database is locked/);
  } finally {
    await holder.terminate();
  }
});
