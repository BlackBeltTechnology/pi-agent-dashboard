// A failing handle close is never an acknowledged close (review r1 B3, design "Acknowledged close"). The REAL worker with a seam whose
// `SqliteFtsStore.close()` throws (helpers/blocking-query-worker.mjs `workerData.closeError`): the worker reports the error in its `closed`
// reply, the host's `closeDb` REJECTS with it while the worker stays live (no exit, no crash) and serves a later request. Undelivered
// closes (no worker, nothing queued) still resolve at once. Review r2 B2: a failed close keeps the handle record, so a second close retries
// the real close and fails again (never a bare `closed` for an unreleased handle) until the fault clears; a displaced handle whose close
// failed is kept the same way. Exemplar: query-worker-close.test.ts.
// See change: context-manager-kernel.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { indexSource } from "../indexer.js";
import { createQueryWorkerHost, type QueryWorkerHost } from "../query-worker-host.js";
import { SqliteFtsStore } from "../sqlite-store.js";

const BLOCKING = new URL("./helpers/blocking-query-worker.mjs", import.meta.url);
const noInProcess = () => {
  throw new Error("in-process fallback taken");
};

let tmp: string;
let host: QueryWorkerHost;
let fault: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "kb-close-err-"));
  fault = join(tmp, "close-fault");
  writeFileSync(fault, ""); // the close fault is active while this file exists
  host = createQueryWorkerHost({ workerUrl: BLOCKING, useWorker: true, workerData: { closeError: "close boom", closeErrorWhileFile: fault } });
});
afterEach(() => {
  host.shutdown();
  rmSync(tmp, { recursive: true, force: true });
});

async function makeDb(): Promise<string> {
  const dir = join(tmp, "src");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "a.md"), `# alpha guide\nalpha explains the refresh flow — a body long enough to stay its own chunk after the minimum-size merge pass of the markdown chunker.\n`);
  const dbPath = join(tmp, "db", "index.db");
  mkdirSync(join(tmp, "db"), { recursive: true });
  const s = new SqliteFtsStore(dbPath);
  s.init();
  await indexSource(s, { root: "r", dir });
  s.close();
  return dbPath;
}
const search = (dbPath: string) => host.run<unknown[]>({ op: "search", dbPath, query: "alpha", opts: { limit: 5 } }, { inProcess: noInProcess });

describe("B3: a close error is not an acknowledged close", () => {
  it("closeDb rejects with the worker's close error while the worker stays live; a later search still works", async () => {
    const A = await makeDb();
    expect((await search(A)).kind).toBe("ok"); // the worker caches a handle on A
    await expect(host.closeDb(A)).rejects.toThrow(/close boom/);
    expect((await search(A)).kind).toBe("ok"); // same live worker, the handle reopened
  });

  it("fire-and-forget close() swallows the rejection", async () => {
    const A = await makeDb();
    expect((await search(A)).kind).toBe("ok");
    host.close(A);
    await new Promise((r) => setTimeout(r, 300));
    expect((await search(A)).kind).toBe("ok"); // no unhandled rejection, the worker is intact
  });

  it("an undelivered close (no worker, nothing queued) still resolves", async () => {
    const A = await makeDb();
    await expect(host.closeDb(A)).resolves.toBeUndefined();
  });

  it("closing a database the worker holds no handle for resolves (nothing to fail)", async () => {
    const A = await makeDb();
    expect((await search(A)).kind).toBe("ok");
    await expect(host.closeDb(join(tmp, "db", "other.db"))).resolves.toBeUndefined();
  });

  it("r2 B2: two closes without an intervening search both reject while the close fails; once the fault clears a close resolves", async () => {
    const A = await makeDb();
    expect((await search(A)).kind).toBe("ok");
    await expect(host.closeDb(A)).rejects.toThrow(/close boom/);
    await expect(host.closeDb(A)).rejects.toThrow(/close boom/); // the handle record survived: the real close is retried, not acknowledged
    rmSync(fault); // the handle can close now
    await expect(host.closeDb(A)).resolves.toBeUndefined();
    await expect(host.closeDb(A)).resolves.toBeUndefined(); // closed: nothing left to fail
  });

  it("r2 B2 / r3: a displaced handle whose close failed is not forgotten — only IT is faulted; close rejects until it closes", async () => {
    host.shutdown();
    const log = join(tmp, "close-log");
    // only the first handle to be closed (the displaced one) fails; the replacement handle always closes for real
    host = createQueryWorkerHost({ workerUrl: BLOCKING, useWorker: true, workerData: { closeError: "close boom", closeErrorWhileFile: fault, closeErrorInstances: [1], closeLogFile: log } });
    const attempts = () => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean) : []);
    const A = await makeDb();
    expect((await search(A)).kind).toBe("ok"); // handle on the first file
    const copy = join(tmp, "db", "replacement.db");
    copyFileSync(A, copy);
    renameSync(copy, A); // a new file (inode) under the same path: the cached handle is displaced
    expect((await search(A)).kind).toBe("ok"); // the displaced handle's close fails (swallowed for this request), the new file is served
    expect(attempts()).toEqual(["1:fail"]);
    await expect(host.closeDb(A)).rejects.toThrow(/close boom/); // the replacement closes fine: only the displaced handle can explain this
    await expect(host.closeDb(A)).rejects.toThrow(/close boom/);
    rmSync(fault);
    await expect(host.closeDb(A)).resolves.toBeUndefined();
    expect(attempts().filter((l) => l.startsWith("2:"))).toEqual(["2:ok"]); // the replacement closed exactly once, for real
    expect(attempts().filter((l) => l.startsWith("1:"))).toEqual(["1:fail", "1:fail", "1:fail", "1:ok"]); // the displaced handle: retried by each close until it closed
  });
});
