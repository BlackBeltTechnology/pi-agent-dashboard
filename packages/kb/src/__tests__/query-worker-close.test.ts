// Acknowledged per-database close (change: context-manager-kernel, tasks 8.0b/13.7, test-plan #X7).
// The REAL worker with a blocking seam (helpers/blocking-query-worker.mjs): `closeDb(dbPath)` is queued
// behind every earlier request, the worker replies `{kind:"closed"}`, and the promise resolves only after
// that ack AND the exit of every abandoned worker. There is no `hold`/`unhold`: nothing deletes a db
// directory (K6.1). The test observes the ack and the exits through its own listeners on the worker port.
// Exemplar: query-worker-host.test.ts.
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Worker as WorkerT } from "node:worker_threads";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { indexSource } from "../indexer.js";
import { createQueryWorkerHost, type QueryOutcome, type QueryWorkerHost } from "../query-worker-host.js";
import { SqliteFtsStore } from "../sqlite-store.js";

const spy = vi.hoisted(() => ({ created: [] as Array<{ w: unknown; exited: boolean }>, log: [] as string[] }));
vi.mock("node:worker_threads", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:worker_threads")>();
  class Worker extends actual.Worker {
    constructor(...args: ConstructorParameters<typeof actual.Worker>) {
      super(...args);
      const idx = spy.created.length;
      const rec = { w: this, exited: false };
      spy.created.push(rec);
      // the test's own listeners on the worker port: the `closed` ack and the exit, in arrival order
      this.on("message", (m: { kind?: string }) => { if (m?.kind === "closed") spy.log.push(`closed:${idx}`); });
      this.on("exit", () => { rec.exited = true; spy.log.push(`exit:${idx}`); });
    }
  }
  return { ...actual, Worker };
});

const BLOCKING = new URL("./helpers/blocking-query-worker.mjs", import.meta.url);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const noInProcess = () => { throw new Error("in-process fallback taken"); };
const alive = () => spy.created.filter((c) => !c.exited).length;

let tmp: string;
let host: QueryWorkerHost;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "kb-close-"));
  host = createQueryWorkerHost({ workerUrl: BLOCKING, useWorker: true });
});
afterEach(async () => {
  for (const f of ["rel1", "rel2"]) writeFileSync(join(tmp, f), "");
  host.shutdown();
  for (let i = 0; i < 100 && alive(); i++) await sleep(50);
  spy.created.length = 0;
  spy.log.length = 0;
  rmSync(tmp, { recursive: true, force: true });
});

const release = (name: string) => writeFileSync(join(tmp, name), "");
/** Waits until the blocking worker reports (`<name>.entered`) that it is inside its blocking wait. */
const entered = (name: string) =>
  vi.waitFor(() => expect(existsSync(join(tmp, `${name}.entered`)), `the worker never entered its blocking wait on ${name}`).toBe(true), { timeout: 20_000, interval: 25 });
async function makeDb(name: string, word: string): Promise<string> {
  const dir = join(tmp, `${name}-src`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "a.md"), `# ${word} guide\n${word} explains the refresh flow — a body long enough to stay its own chunk after the minimum-size merge pass of the markdown chunker.\n`);
  const dbPath = join(tmp, name, "index.db");
  mkdirSync(join(tmp, name), { recursive: true });
  const s = new SqliteFtsStore(dbPath);
  s.init();
  await indexSource(s, { root: "r", dir });
  s.close();
  return dbPath;
}
const search = (dbPath: string, word: string, extra: Record<string, unknown> = {}, signal?: AbortSignal): Promise<QueryOutcome<unknown[]>> =>
  host.run<unknown[]>({ op: "search", dbPath, query: word, opts: { limit: 5 }, ...extra }, { inProcess: noInProcess, signal });
const exitOf = (i: number) => new Promise<void>((r) => (spy.created[i].exited ? r() : (spy.created[i].w as WorkerT).once("exit", () => r())));

describe("X7: acknowledged close", () => {
  it("mixed fixture: closeDb(A) resolves only after the live worker's `closed` was seen and the abandoned worker exited; B unaffected; a later run reopens A", async () => {
    const A = await makeDb("a", "alpha");
    const B = await makeDb("b", "beta");
    expect((await search(A, "alpha")).kind).toBe("ok"); // worker 0 caches a handle on A

    // abandon worker 0 while it is blocked in a native-style wait on A
    const ac = new AbortController();
    const stuck = search(A, "alpha", { blockUntilFile: join(tmp, "rel1") }, ac.signal);
    await entered("rel1");
    ac.abort();
    expect((await stuck).kind).toBe("cancelled");
    expect(spy.created[0].exited).toBe(false);

    const events: string[] = [];
    const a1 = search(A, "alpha", { blockUntilFile: join(tmp, "rel2") }).then((o) => (events.push("a1"), o));
    const a2 = search(A, "alpha").then((o) => (events.push("a2"), o));
    const b = search(B, "beta").then((o) => (events.push("b"), o));
    const closing = host.closeDb(A).then(() => spy.log.push("resolved"));

    await sleep(300);
    expect(events).toEqual([]); // nothing answered yet: a1 is blocked, a2/b/close queue behind it

    release("rel2");
    const [ra1, ra2, rb] = await Promise.all([a1, a2, b]);
    expect([ra1.kind, ra2.kind, rb.kind]).toEqual(["ok", "ok", "ok"]);
    for (let i = 0; i < 200 && !spy.log.includes("closed:1"); i++) await sleep(25);
    expect(spy.log).toContain("closed:1"); // the live worker acked on the test's own listener…
    await sleep(300);
    expect(spy.log).not.toContain("resolved"); // …but the abandoned worker still holds A
    expect(spy.created[0].exited).toBe(false);

    release("rel1");
    await closing;
    expect(spy.log.indexOf("resolved")).toBeGreaterThan(spy.log.indexOf("closed:1"));
    expect(spy.log.indexOf("resolved")).toBeGreaterThan(spy.log.indexOf("exit:0"));
    expect(spy.created[0].exited).toBe(true);

    // every fixture handle on A is closed now: no WAL sidecars
    expect(existsSync(`${A}-wal`) || existsSync(`${A}-shm`)).toBe(false);
    // a later run for A reopens it; B kept its cached handle and still answers
    const again = await search(A, "alpha");
    expect(again.kind).toBe("ok");
    expect((again as { value: unknown[] }).value.length).toBeGreaterThan(0);
    expect((await search(B, "beta")).kind).toBe("ok");
  }, 30_000);

  it("an idle cached handle is closed with an observed `closed`; a later run reopens it on the same worker", async () => {
    const A = await makeDb("a", "alpha");
    expect((await search(A, "alpha")).kind).toBe("ok"); // worker 0 caches a handle on A
    expect(existsSync(`${A}-shm`)).toBe(true); // the open handle holds the WAL index
    await host.closeDb(A);
    expect(spy.log).toContain("closed:0"); // the ack arrived on the test's own listener
    expect(existsSync(`${A}-wal`) || existsSync(`${A}-shm`)).toBe(false);
    const again = await search(A, "alpha");
    expect(again.kind).toBe("ok");
    expect((again as { value: unknown[] }).value.length).toBeGreaterThan(0);
    expect(spy.created).toHaveLength(1); // same worker; only the handle was closed and reopened
  });

  it("the host has no hold/unhold: nothing deletes a db directory", () => {
    expect("unhold" in host).toBe(false);
  });

  it("with no worker and nothing abandoned it resolves and later runs are unaffected (the 'at once' bound lives in query-worker-close.budget.test.ts)", async () => {
    const A = await makeDb("a", "alpha");
    await host.closeDb(A);
    expect(spy.created).toHaveLength(0); // never spawned a worker just to close
    expect((await search(A, "alpha")).kind).toBe("ok");
  });

  it("resolves after a worker abandoned by a timeout exits, even with no live worker", async () => {
    const A = await makeDb("a", "alpha");
    const ac = new AbortController();
    const stuck = host.run({ op: "search", dbPath: A, query: "alpha", opts: { limit: 5 }, blockUntilFile: join(tmp, "rel1") }, { inProcess: noInProcess, signal: ac.signal });
    await entered("rel1");
    ac.abort();
    await stuck;
    let done = false;
    const closing = host.closeDb(A).then(() => { done = true; });
    await sleep(300);
    expect(done).toBe(false);
    release("rel1");
    await closing;
    await exitOf(0);
    expect(done).toBe(true);
  }, 30_000);
  it("B1: a live worker is closed through the barrier even when KB_QUERY_WORKER=0 was set after its handle opened", async () => {
    const A = await makeDb("a", "alpha");
    const h = createQueryWorkerHost({ workerUrl: BLOCKING }); // env-driven: useWorker is read per call
    const prev = process.env.KB_QUERY_WORKER;
    try {
      delete process.env.KB_QUERY_WORKER;
      expect((await h.run<unknown[]>({ op: "search", dbPath: A, query: "alpha", opts: { limit: 5 } }, { inProcess: noInProcess })).kind).toBe("ok");
      const stuck = h.run({ op: "search", dbPath: A, query: "alpha", opts: { limit: 5 }, blockUntilFile: join(tmp, "rel1") }, { inProcess: noInProcess });
      await entered("rel1");
      process.env.KB_QUERY_WORKER = "0"; // the switch flips while the worker holds a live handle on A
      let done = false;
      const closing = h.closeDb(A).then(() => { done = true; });
      await sleep(300);
      expect(done).toBe(false); // the barrier is queued behind the in-flight request, not a no-op
      release("rel1");
      await stuck;
      await closing;
      expect(done).toBe(true);
      expect(existsSync(`${A}-wal`) || existsSync(`${A}-shm`)).toBe(false);
    } finally {
      if (prev === undefined) delete process.env.KB_QUERY_WORKER;
      else process.env.KB_QUERY_WORKER = prev;
      h.shutdown();
    }
  }, 30_000);
  it("B1: queued requests with no live worker (two abandoned workers at the cap) stay ahead of the close, even with KB_QUERY_WORKER=0", { timeout: 30_000 }, async () => {
    const A = await makeDb("a", "alpha");
    const h = createQueryWorkerHost({ workerUrl: BLOCKING }); // env-driven: useWorker is read per call
    const prev = process.env.KB_QUERY_WORKER;
    try {
      delete process.env.KB_QUERY_WORKER;
      // two abandoned workers still unwinding a native-style wait on A = the DYING_CAP
      const abandoned: Array<Promise<QueryOutcome<unknown>>> = [];
      for (const rel of ["rel1", "rel2"]) {
        const ac = new AbortController();
        abandoned.push(h.run({ op: "search", dbPath: A, query: "alpha", opts: { limit: 5 }, blockUntilFile: join(tmp, rel) }, { inProcess: noInProcess, signal: ac.signal }));
        await entered(rel);
        ac.abort();
        expect((await abandoned[abandoned.length - 1]).kind).toBe("cancelled");
      }
      // an earlier earlier request: queued, cap-blocked, no live worker
      const events: string[] = [];
      const queued = h.run<unknown[]>({ op: "search", dbPath: A, query: "alpha", opts: { limit: 5 } }, { inProcess: noInProcess }).then((o) => (events.push("queued"), o));
      await sleep(100);
      process.env.KB_QUERY_WORKER = "0"; // the switch flips while only queued work exists
      const closing = h.closeDb(A).then(() => events.push("closed"));
      await sleep(300);
      expect(events).toEqual([]); // the close is not a no-op: it waits for the queue and the abandoned workers
      release("rel1");
      release("rel2");
      expect((await queued).kind).toBe("ok");
      await closing;
      expect(events).toEqual(["queued", "closed"]);
      expect(existsSync(`${A}-wal`) || existsSync(`${A}-shm`)).toBe(false); // the replacement worker's handle is closed too
    } finally {
      if (prev === undefined) delete process.env.KB_QUERY_WORKER;
      else process.env.KB_QUERY_WORKER = prev;
      h.shutdown();
    }
  });
  it("B1 (r3): at the abandoned-worker cap the barrier outlives its own deadline while an earlier request with a longer deadline is still queued", async () => {
    const A = await makeDb("a", "alpha");
    const h = createQueryWorkerHost({ workerUrl: BLOCKING, useWorker: true, timeoutMs: 600 }); // the barrier's deadline: 600 ms
    try {
      for (const rel of ["rel1", "rel2"]) {
        const ac = new AbortController();
        const stuck = h.run({ op: "search", dbPath: A, query: "alpha", opts: { limit: 5 }, blockUntilFile: join(tmp, rel) }, { inProcess: noInProcess, signal: ac.signal, timeoutMs: 25_000 });
        await entered(rel); // inside its blocking wait before the abort; the request must not hit the host's 600 ms deadline first
        ac.abort();
        expect((await stuck).kind).toBe("cancelled");
      }
      const events: string[] = [];
      // the earlier query: cap-blocked with a 20 s deadline, longer than the barrier's
      const queued = h.run<unknown[]>({ op: "search", dbPath: A, query: "alpha", opts: { limit: 5 } }, { inProcess: noInProcess, timeoutMs: 20_000 }).then((o) => (events.push("queued"), o));
      await sleep(100);
      const closing = h.closeDb(A).then(() => events.push("closed"));
      await sleep(1100); // well past the barrier's own 600 ms deadline
      expect(events).toEqual([]); // the barrier is still queued behind the earlier query
      release("rel1");
      release("rel2");
      expect((await queued).kind).toBe("ok");
      await closing;
      expect(events).toEqual(["queued", "closed"]);
      expect(existsSync(`${A}-wal`) || existsSync(`${A}-shm`)).toBe(false); // the replacement worker's handle is closed before the close resolves
    } finally {
      h.shutdown();
    }
  }, 30_000);
});
