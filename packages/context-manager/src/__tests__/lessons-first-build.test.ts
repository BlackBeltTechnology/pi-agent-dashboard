// Lessons first-build and pass coordination under the pass lock (test-plan #X9, K6.1). Interleavings are driven by the pass hooks
// (`onLocked`, `onWalked`, `onBusy`), gates and IPC events of real children (helpers/lock-holder-rig.ts, helpers/lessons-pass-child-rig.ts),
// never by clock bounds. Cases: (a) two in-process sessions share one `runIndexAtomic`; (b) a child holds the lock, budget 200 ms:
// `building`, nothing built, the job ends `deferred`; (c) a SIGKILLed holder and two leftover temps are removed before one build runs;
// (d) budget 50 ms with the pass parked at `onLocked`, cold then warm; (e) two sessions wait, one is aborted; (f) a warm db, the child
// holding past 200 ms: `stale`, rows unchanged; (g) `lessons.lock` as a directory, cold then warm; (h) the lock is free after every kind
// of job end; (i) session A's pass parked, A shuts down, B searches; (j) a child's first build parked, then its walk, with a file added
// between; (k) the module re-imported while a pass is parked; (l) a job with a 200 ms budget, a caller joining with 5,000 ms.
// Exemplar: packages/kb/src/__tests__/index-atomicity.test.ts. See change: context-manager-kernel (task 13.2).
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SqliteFtsStore } from "@blackbelt-technology/pi-dashboard-kb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setPassHooksForTest, tryPassLock } from "../lessons-lock.js";
import { BUILDING_LINE, lessonsOnShutdown, providerError, STALE_LINE, searchScope } from "../scopes.js";
import { killPassChildren, startPassChild } from "./helpers/lessons-pass-child-rig.js";
import { drainPassJobs, gate, jobOf, sharedOf, watchPasses } from "./helpers/lessons-pass-hooks.js";
import { call, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";
import { childLock, killLockHolders, startLockHolder } from "./helpers/lock-holder-rig.js";

// Real temp repos, workers, children and builds: generous budget under a loaded machine.
vi.setConfig({ testTimeout: 30_000 });

const spy = vi.hoisted(() => ({ atomic: [] as { temps: string[] }[], atomicThrows: false, indexSource: 0, storeDir: (_db: string): string[] => [] }));
vi.mock("@blackbelt-technology/pi-dashboard-kb", async (importOriginal) => {
  const real = await importOriginal<typeof import("@blackbelt-technology/pi-dashboard-kb")>();
  return {
    ...real,
    runIndexAtomic: async (opts: Parameters<typeof real.runIndexAtomic>[0]) => {
      spy.atomic.push({ temps: spy.storeDir(opts.dbPath) });
      if (spy.atomicThrows) throw new Error("spy: runIndexAtomic failed");
      return real.runIndexAtomic(opts);
    },
    indexSource: async (...args: Parameters<typeof real.indexSource>) => {
      spy.indexSource++;
      return real.indexSource(...args);
    },
  };
});

const rig = useLessonsRig();
const owner = () => ({});
const search = (o: object = owner(), signal?: AbortSignal) => searchScope("lessons", { query: "buildquark" }, call(rig, o, signal));
const tempsOf = (db: string): string[] => (existsSync(dirname(db)) ? readdirSync(dirname(db)).filter((f) => f.startsWith(`${"lessons.db"}.tmp-`)) : []);
const chunksOf = (db: string): number => {
  const s = new SqliteFtsStore(db, { busyTimeoutMs: 0 });
  try {
    s.init();
    return s.counts().chunks;
  } finally {
    s.close();
  }
};
const lockDir = () => dirname(rig.db);

beforeEach(() => {
  spy.atomic.length = 0;
  spy.atomicThrows = false;
  spy.indexSource = 0;
  spy.storeDir = tempsOf;
  process.env.KB_FRESHNESS_BUDGET_MS = "5000";
  writeLesson(rig, "a.md", "buildquark lesson: one builder per database");
});
afterEach(async () => {
  setPassHooksForTest(undefined);
  await drainPassJobs();
  await killPassChildren();
  await killLockHolders();
});

describe("X9: lessons first-build coordination under the pass lock", () => {
  it("(a) two in-process sessions share one build", async () => {
    const [x, y] = await Promise.all([search(), search()]);
    for (const r of [x, y]) expect(["ok", "building"]).toContain(r.outcome);
    expect([x, y].some((r) => r.outcome === "ok" && r.hits.map((h) => h.path).join() === "a.md")).toBe(true);
    expect(spy.atomic).toHaveLength(1);
  });

  it("(b) a child holds the lock, budget 200 ms: `building`, no build, no temp; the job ends `deferred`; a timer fired meanwhile", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "200";
    const holder = startLockHolder(lockDir());
    expect(await holder.outcome).toBe("held");
    const events = watchPasses(rig.db);
    const pending = search();
    await events.until("busy");
    let fired = false;
    setTimeout(() => (fired = true), 10); // started during the wait
    const r = await pending;
    expect(fired).toBe(true); // the wait did not block the event loop
    expect(r).toEqual({ outcome: "building", hits: [], status: BUILDING_LINE });
    expect(spy.atomic).toHaveLength(0);
    expect(tempsOf(rig.db)).toEqual([]);
    expect(existsSync(rig.db)).toBe(false);
    expect(await events.jobs[0]).toEqual({ kind: "deferred" });
    await holder.release();
  });

  it("(c) a SIGKILLed holder, a leftover temp of its PID and one of a live process: both removed before the one build", async () => {
    const dead = startLockHolder(lockDir());
    expect(await dead.outcome).toBe("held");
    const live = startLockHolder(join(rig.home, "other-store")); // a live process: kb's own PID sweep would keep its temp
    expect(await live.outcome).toBe("held");
    await dead.kill();
    for (const pid of [dead.pid, live.pid]) {
      writeFileSync(`${rig.db}.tmp-${pid}`, "crashed builder");
      writeFileSync(`${rig.db}.tmp-${pid}-wal`, "x");
    }
    const r = await search();
    expect(r.outcome).toBe("ok");
    expect(r.hits.map((h) => h.path)).toEqual(["a.md"]);
    expect(spy.atomic).toHaveLength(1);
    expect(spy.atomic[0].temps).toEqual([]); // removed before `runIndexAtomic` started
    expect(tempsOf(rig.db)).toEqual([]);
  });

  it("(d) budget 50 ms with the pass parked at `onLocked`: cold `building` without hits, warm `stale` with the existing hits", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "50";
    const gates = { lockedGate: gate() };
    const events = watchPasses(rig.db, gates);
    const cold = await search();
    expect(cold).toEqual({ outcome: "building", hits: [], status: BUILDING_LINE });
    gates.lockedGate.open();
    await events.jobs[0]; // the shared build still completes
    expect(existsSync(rig.db)).toBe(true);

    writeLesson(rig, "b.md", "buildquark second lesson");
    gates.lockedGate = gate();
    const warm = await search(owner()); // a new session: its first search needs a pass
    expect(warm.outcome).toBe("stale");
    expect(warm.status).toBe(STALE_LINE);
    expect(warm.hits.map((h) => h.path)).toEqual(["a.md"]);
    gates.lockedGate.open();
    await events.jobs[1];
  });

  it("(e) two sessions wait on a pass parked at `onLocked`; the aborted call is `cancelled` while it is parked", async () => {
    const gates = { lockedGate: gate() };
    const events = watchPasses(rig.db, gates);
    const ctl = new AbortController();
    const kept = search(owner());
    const aborted = search(owner(), ctl.signal);
    await events.until("locked");
    ctl.abort();
    expect((await aborted).outcome).toBe("cancelled");
    expect(jobOf(rig.db)).toBeDefined(); // the pass is still parked
    expect(existsSync(rig.db)).toBe(false);
    gates.lockedGate.open();
    const r = await kept;
    expect(r.outcome).toBe("ok");
    expect(r.hits.map((h) => h.path)).toEqual(["a.md"]);
    expect(spy.atomic).toHaveLength(1);
    const later = await search(owner());
    expect(later.hits.map((h) => h.path)).toEqual(["a.md"]);
  });

  it("(f) a warm db and a session's first search while a child holds past the budget: `stale`, rows unchanged while held", async () => {
    expect((await search()).outcome).toBe("ok"); // warm
    const before = chunksOf(rig.db);
    writeLesson(rig, "b.md", "buildquark second lesson");
    process.env.KB_FRESHNESS_BUDGET_MS = "200";
    const holder = startLockHolder(lockDir());
    expect(await holder.outcome).toBe("held");
    const r = await search(owner());
    expect(r.outcome).toBe("stale");
    expect(r.hits.map((h) => h.path)).toEqual(["a.md"]);
    expect(chunksOf(rig.db)).toBe(before); // a direct read, the child still holding
    await holder.release();
  });

  it("(g) `lessons.lock` created as a directory: cold `failed` with the provider error, warm `stale`; nothing thrown", async () => {
    mkdirSync(join(lockDir(), "lessons.lock"), { recursive: true });
    let message = "";
    try {
      tryPassLock(lockDir());
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).not.toBe("");
    const cold = await search();
    expect(cold).toEqual({ outcome: "failed", hits: [], status: providerError("lessons", new Error(message)) });
    expect(cold.status).toMatch(/^kb: retrieval failed \(lessons provider error: .+\)$/);

    rmSync(join(lockDir(), "lessons.lock"), { recursive: true });
    expect((await search()).outcome).toBe("ok"); // a warm db
    rmSync(join(lockDir(), "lessons.lock"), { force: true }); // the lock file the successful passes created
    mkdirSync(join(lockDir(), "lessons.lock"));
    const warm = await search(owner());
    expect(warm.outcome).toBe("stale");
    expect(warm.hits.map((h) => h.path)).toEqual(["a.md"]);
  });

  it("(h) after each job's promise settled the lock is free: completed, aborted by the last waiter's shutdown, deferred, failed", async () => {
    const gates: { lockedGate?: ReturnType<typeof gate>; walkedGate?: ReturnType<typeof gate> } = {};
    const events = watchPasses(rig.db, gates);
    const freeAfter = async (n: number, kind: string) => {
      expect((await events.jobs[n]).kind).toBe(kind);
      expect(await childLock(lockDir())).toBe("held");
    };

    spy.atomicThrows = true; // a build that throws
    expect((await search()).outcome).toBe("failed");
    await freeAfter(0, "failed");
    spy.atomicThrows = false;

    expect((await search()).outcome).toBe("ok"); // a pass that completes
    await freeAfter(1, "done");

    const stopped = owner(); // aborted: its last waiter shuts down while the pass is parked after its walk
    gates.walkedGate = gate();
    const walked = events.count("walked");
    const parked = search(stopped);
    await events.until("walked", walked + 1);
    await lessonsOnShutdown({}, { cwd: rig.root, sessionManager: stopped } as never);
    gates.walkedGate.open();
    expect((await parked).outcome).toBe("cancelled");
    await freeAfter(2, "aborted");
    gates.walkedGate = undefined;

    const second = new DatabaseSync(rig.db); // deferred by a second connection's write lock
    second.exec("BEGIN IMMEDIATE");
    process.env.KB_FRESHNESS_BUDGET_MS = "100";
    expect((await search(owner())).outcome).toBe("stale");
    await freeAfter(3, "deferred");
    second.exec("ROLLBACK");
    second.close();
  });

  it("(i) session A's pass parked, A shuts down, session B searches before the pass unwound: B gets hits, not `cancelled`", async () => {
    const gates = { lockedGate: gate() };
    const events = watchPasses(rig.db, gates);
    const a = owner();
    const first = search(a);
    await events.until("locked");
    await lessonsOnShutdown({}, { cwd: rig.root, sessionManager: a } as never); // returns while the aborted pass is still parked
    expect(jobOf(rig.db)?.controller.signal.aborted).toBe(true);
    const b = search(owner());
    gates.lockedGate.open();
    expect((await first).outcome).toBe("cancelled");
    const r = await b;
    expect(r.outcome).toBe("ok");
    expect(r.hits.map((h) => h.path)).toEqual(["a.md"]);
  });

  it("(j) a child's first build parked at `onLocked`, two local sessions wait, the child walks, a file is added: this process only reindexes", async () => {
    const child = await startPassChild(rig.root, { HOME: rig.home });
    child.park("locked");
    const childSearch = child.search("buildquark", 20_000);
    await child.waitFor("locked");
    process.env.KB_FRESHNESS_BUDGET_MS = "20000"; // the local callers outwait the whole choreography
    const events = watchPasses(rig.db);
    let settled = 0;
    const s1 = search(owner()).finally(() => settled++);
    const s2 = search(owner()).finally(() => settled++);
    await events.until("busy"); // this process tried and found the lock held
    expect(settled).toBe(0);
    expect(spy.atomic).toHaveLength(0);
    expect(tempsOf(rig.db)).toEqual([]);
    expect(existsSync(rig.db)).toBe(false); // the child's build has not published yet

    child.park("walked");
    child.cont();
    await child.waitFor("walked"); // the child's db is built and installed; it still holds the lock
    expect(settled).toBe(0);
    writeLesson(rig, "late.md", "buildquark late lesson added on disk after the child's walk"); // no write event
    child.cont();
    expect((await childSearch).outcome).toBe("ok");
    for (const r of await Promise.all([s1, s2])) expect(["ok", "building", "stale"]).toContain(r.outcome);
    expect(spy.indexSource).toBeGreaterThan(0);
    expect(spy.atomic).toHaveLength(0);
    const after = await search(owner());
    expect(after.hits.map((h) => h.path).sort()).toEqual(["a.md", "late.md"]);
  });

  it("(k) the module re-imported while a pass is parked: the new instance's search joins that job", async () => {
    const gates = { lockedGate: gate() };
    const events = watchPasses(rig.db, gates);
    const first = search(owner());
    await events.until("locked");
    const job = jobOf(rig.db);
    vi.resetModules();
    const fresh = await import("../scopes.js");
    const second = fresh.searchScope("lessons", { query: "buildquark" }, call(rig, owner()));
    let settled = false;
    void second.finally(() => (settled = true));
    await vi.waitFor(() => expect(jobOf(rig.db)?.interested.size).toBe(2)); // the new instance joined the parked job
    expect(jobOf(rig.db)).toBe(job); // no second job exists while it is parked
    expect(settled).toBe(false);
    gates.lockedGate.open();
    expect((await first).outcome).toBe("ok");
    const r = await second;
    expect(r.outcome).toBe("ok");
    expect(r.hits.map((h) => h.path)).toEqual(["a.md"]);
    expect(sharedOf(rig.db)?.job).toBeUndefined(); // a follow-up pass for the new session's own target ran and ended
  });

  it("(l) a job created with a 200 ms budget against a held lock, a second caller joining with 5,000 ms: the first job ends `deferred`, the second starts another", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "200";
    const holder = startLockHolder(lockDir());
    expect(await holder.outcome).toBe("held");
    const events = watchPasses(rig.db);
    const first = search(owner());
    await events.until("busy");
    const job1 = jobOf(rig.db);
    expect(job1).toBeDefined();
    process.env.KB_FRESHNESS_BUDGET_MS = "5000";
    const second = search(owner()); // joins job 1; its own budget is 5,000 ms
    expect((await first).outcome).toBe("building");
    expect(await job1?.promise).toEqual({ kind: "deferred" });
    const busy = events.count("busy");
    await events.until("busy", busy + 1); // the second caller's next job tried the held lock
    expect(jobOf(rig.db)).not.toBe(job1);
    await holder.release();
    const r = await second;
    expect(r.outcome).toBe("ok");
    expect(r.hits.map((h) => h.path)).toEqual(["a.md"]);
  });
});
