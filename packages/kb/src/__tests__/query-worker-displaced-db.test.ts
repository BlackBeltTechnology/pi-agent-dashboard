// The worker's per-database handle cache validates the file identity per request (review r8 B2): a database replaced
// at the same path (a rebuild publication: rename a new file over it) is served from the NEW file on the next request,
// with no explicit `closeDb`. The REAL worker (query-worker.mjs); the in-process dispatcher is covered the same way.
// See change: context-manager-kernel (review r8 B2).
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { indexSource } from "../indexer.js";
import { close as closeCached, handle } from "../query-worker-entry.js";
import { createQueryWorkerHost, type QueryWorkerHost } from "../query-worker-host.js";
import { SqliteFtsStore } from "../sqlite-store.js";

let tmp: string;
let host: QueryWorkerHost;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "kb-displaced-"));
  host = createQueryWorkerHost({ useWorker: true });
});
afterEach(() => {
  host.shutdown();
  rmSync(tmp, { recursive: true, force: true });
});

async function makeDb(file: string, word: string): Promise<string> {
  const dir = join(tmp, `${word}-src`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "a.md"), `# ${word} guide\n${word} explains the refresh flow — a body long enough to stay its own chunk after the minimum-size merge pass of the markdown chunker.\n`);
  const path = join(tmp, file);
  const s = new SqliteFtsStore(path);
  s.init();
  await indexSource(s, { root: "r", dir });
  s.checkpointAndClose();
  return path;
}
const inProcess = () => {
  throw new Error("in-process fallback taken");
};
const hits = async (dbPath: string, word: string): Promise<number> => {
  const out = await host.run<unknown[]>({ op: "search", dbPath, query: word, opts: { limit: 5 } }, { inProcess });
  if (out.kind !== "ok") throw new Error(`unexpected outcome ${JSON.stringify(out)}`);
  return out.value.length;
};

describe("worker handle cache is identity-validated per request", () => {
  it("a database renamed over at the same path is served from the new file (real worker, no closeDb)", async () => {
    const live = await makeDb("lessons.db", "alpha");
    expect(await hits(live, "alpha")).toBeGreaterThan(0); // handle cached on inode A1
    const next = await makeDb("lessons.db.next", "bravo");
    renameSync(next, live); // the rebuild publication: a different file at the same path
    expect(await hits(live, "bravo")).toBeGreaterThan(0);
    expect(await hits(live, "alpha")).toBe(0);
  });

  it("a database removed from the path yields the absent-db outcome, then a re-created one is served", async () => {
    const live = await makeDb("lessons.db", "alpha");
    expect(await hits(live, "alpha")).toBeGreaterThan(0);
    unlinkSync(live);
    expect(await hits(live, "alpha")).toBe(0); // no stale handle on the unlinked inode
    renameSync(await makeDb("lessons.db.next", "bravo"), live);
    expect(await hits(live, "bravo")).toBeGreaterThan(0);
  });

  it("a database removed between the final stat and the open is not re-created by the open (absent-db outcome)", async () => {
    const live = await makeDb("lessons.db", "alpha");
    const q = () =>
      handle({ op: "search", dbPath: live, query: "alpha", opts: { limit: 5 } }, {
        beforeOpen: () => {
          for (const ext of ["", "-wal", "-shm"]) rmSync(live + ext, { force: true });
        },
      }) as unknown[];
    try {
      expect(q()).toEqual([]); // the absent-db outcome: empty hits, not an error
      expect(existsSync(live)).toBe(false); // no empty schema-less file now occupying the cold-publication path
    } finally {
      closeCached(live);
    }
  });

  it("the in-process dispatcher (same handle cache) behaves the same", async () => {
    const live = await makeDb("lessons.db", "alpha");
    const q = (w: string) => (handle({ op: "search", dbPath: live, query: w, opts: { limit: 5 } }) as unknown[]).length;
    try {
      expect(q("alpha")).toBeGreaterThan(0);
      renameSync(await makeDb("lessons.db.next", "bravo"), live);
      expect(q("bravo")).toBeGreaterThan(0);
      expect(q("alpha")).toBe(0);
    } finally {
      closeCached(live);
    }
  });
});
