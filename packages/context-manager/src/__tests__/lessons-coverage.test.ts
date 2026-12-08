// A lesson write is cleared only by a completed, later pass of the same process (test-plan #X12, K6.1). In-memory freshness: `seq` rises
// on a write and on a session's first search, a pass samples it under the lock and stores it as `covered` after its walk (not when aborted,
// deferred or failed); a call is fresh when `lessons.db` exists and `covered` reaches the `seq` it read at entry. Pass hooks and real
// children (helpers/lessons-pass-hooks.ts, helpers/lessons-pass-child-rig.ts) drive the interleavings. Cases: (i) child A parked at
// `onLocked`, this process writes and searches: it runs a pass of its own after A's; (ii) the same with a 100 ms budget, warm and cold;
// (iii) a write observed during a pass, two sessions join, the next pass parked; (iv) a deferred and an aborted pass are followed by a
// fetch that runs a pass; (v) `context_get` on a cold store, right after a write, and with nothing pending; (vi) the debounce timer fires
// while a pass is parked. No `lessons.writes` / `lessons.indexed-gen` file ever exists. Exemplar: lessons-freshness.test.ts.
// Replaces lessons-write-generation.test.ts and lessons-write-marker.test.ts. See change: context-manager-kernel (task 13.5).
import { existsSync, readdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setPassHooksForTest } from "../lessons-lock.js";
import { BUILDING_LINE, lessonsGet, lessonsOnShutdown, lessonsOnToolResult, STALE_LINE, searchScope } from "../scopes.js";
import { killPassChildren, startPassChild } from "./helpers/lessons-pass-child-rig.js";
import { drainPassJobs, gate, jobOf, sharedOf, watchPasses } from "./helpers/lessons-pass-hooks.js";
import { call, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

vi.setConfig({ testTimeout: 40_000 });

const spy = vi.hoisted(() => ({ atomic: 0, indexSource: 0 }));
vi.mock("@blackbelt-technology/pi-dashboard-kb", async (importOriginal) => {
  const real = await importOriginal<typeof import("@blackbelt-technology/pi-dashboard-kb")>();
  return {
    ...real,
    runIndexAtomic: async (opts: Parameters<typeof real.runIndexAtomic>[0]) => {
      spy.atomic++;
      return real.runIndexAtomic(opts);
    },
    indexSource: async (...args: Parameters<typeof real.indexSource>) => {
      spy.indexSource++;
      return real.indexSource(...args);
    },
  };
});

const rig = useLessonsRig();
afterEach(async () => {
  setPassHooksForTest(undefined);
  await drainPassJobs();
  await killPassChildren();
  const names = existsSync(dirname(rig.db)) ? readdirSync(dirname(rig.db)) : [];
  expect(names.filter((n) => n === "lessons.writes" || n === "lessons.indexed-gen")).toEqual([]); // no generation file after any case
});

const search = (o: object, budgetMs?: number) => {
  if (budgetMs !== undefined) process.env.KB_FRESHNESS_BUDGET_MS = String(budgetMs);
  return searchScope("lessons", { query: "covquark" }, call(rig, o));
};
const paths = (r: { hits: { path: string }[] }) => r.hits.map((h) => h.path).sort();
/** A lesson file plus the kernel's write event of `owner` (what the `tool_result` consumer sees). */
async function write(owner: object, name: string, text = "covquark written lesson"): Promise<void> {
  const file = writeLesson(rig, name, text);
  await lessonsOnToolResult({ toolName: "write", input: { path: file }, isError: false }, { cwd: rig.root, sessionManager: owner } as never);
}
const fetchOf = (o: object, ref: string) => lessonsGet({ ref }, call(rig, o));
const text = (r: Awaited<ReturnType<typeof lessonsGet>>): string => JSON.stringify(r.rendered ?? "");

async function warmStore(): Promise<void> {
  writeLesson(rig, "a.md", "covquark base lesson");
  process.env.KB_FRESHNESS_BUDGET_MS = "5000";
  expect((await search({})).outcome).toBe("ok");
  spy.atomic = 0;
  spy.indexSource = 0;
}

describe("X12: write coverage by completed passes", () => {
  it("(i) a child's pass parked at `onLocked` does not clear this process's write: it runs a pass of its own after A's", async () => {
    await warmStore();
    const me = {};
    await search(me); // this session has searched
    const child = await startPassChild(rig.root, { HOME: rig.home });
    child.park("locked");
    const childSearch = child.search("covquark", 20_000);
    await child.waitFor("locked");
    const events = watchPasses(rig.db);
    await write(me, "new.md");
    const mine = search(me, 5000);
    await events.until("busy");
    const indexedBefore = spy.indexSource;
    child.cont();
    await childSearch;
    const r = await mine;
    expect(paths(r)).toContain("new.md");
    expect(spy.indexSource).toBeGreaterThan(indexedBefore); // a pass of this process, after A's
  });

  it.each(["warm", "cold"] as const)("(ii) %s: with a 100 ms budget while A stays parked the answer is `%s`-style without the write; after A continued the next search has it", async (mode) => {
    if (mode === "warm") await warmStore();
    else writeLesson(rig, "a.md", "covquark base lesson");
    const me = {};
    if (mode === "warm") await search(me);
    const child = await startPassChild(rig.root, { HOME: rig.home });
    child.park("locked");
    const childSearch = child.search("covquark", 20_000);
    await child.waitFor("locked");
    await write(me, "new.md");
    const first = await search(me, 100);
    expect(first.outcome).toBe(mode === "warm" ? "stale" : "building");
    expect(first.status).toBe(mode === "warm" ? STALE_LINE : BUILDING_LINE);
    expect(paths(first)).not.toContain("new.md");
    child.cont();
    await childSearch;
    const second = await search(me, 5000);
    expect(second.outcome).toBe("ok");
    expect(paths(second)).toContain("new.md");
  });

  it("(iii) a write observed during a pass: sessions that already used `lessons` join it, then wait for the next pass", async () => {
    await warmStore();
    const [s0, s1, s2] = [{}, {}, {}];
    await search(s1); // already used lessons
    await search(s2);
    const first = gate();
    const gates = { lockedGate: first };
    const events = watchPasses(rig.db, gates);
    const j1 = search(s0, 5000);
    await events.until("locked");
    await write(s0, "new.md");
    const firstJob = jobOf(rig.db);
    let done = 0;
    const r1 = search(s1, 5000).finally(() => done++);
    const r2 = search(s2, 5000).finally(() => done++);
    await vi.waitFor(() => expect(firstJob?.interested.size).toBe(3)); // both joined J1
    const second = gate();
    gates.lockedGate = second; // the next pass parks here
    first.open();
    await j1;
    await events.until("locked", 2); // J2 has the lock, parked
    expect(jobOf(rig.db)).not.toBe(firstJob);
    expect(done).toBe(0); // neither search has resolved while J2 is parked
    second.open();
    const [a, b] = await Promise.all([r1, r2]);
    expect(paths(a)).toContain("new.md");
    expect(paths(b)).toContain("new.md");
  });

  it("(iv) a deferred pass and a pass aborted at `onWalked` each leave the target uncovered: the following fetch runs a new pass", async () => {
    await warmStore();
    const used = {}; // a session that already searched
    await search(used);

    // deferred: a second connection holds the write lock of lessons.db
    const lockHolder = new DatabaseSync(rig.db);
    lockHolder.exec("BEGIN IMMEDIATE");
    const deferredFor = {};
    expect((await search(deferredFor, 100)).outcome).toBe("stale");
    lockHolder.exec("ROLLBACK");
    lockHolder.close();
    const events = watchPasses(rig.db);
    process.env.KB_FRESHNESS_BUDGET_MS = "5000";
    const before = spy.indexSource;
    expect((await fetchOf(deferredFor, "a.md")).outcome).toBe("ok");
    expect(events.count("locked")).toBe(1); // a new pass, not `fresh`
    expect(spy.indexSource).toBeGreaterThan(before);

    // aborted: the last waiter of a pass shuts down while it is parked after its walk
    const stopped = {};
    const gates = { walkedGate: gate() };
    const parked = watchPasses(rig.db, gates);
    const walked = parked.count("walked");
    const pending = search(stopped, 5000);
    await parked.until("walked", walked + 1);
    await lessonsOnShutdown({}, { cwd: rig.root, sessionManager: stopped } as never);
    gates.walkedGate.open();
    expect((await pending).outcome).toBe("cancelled");
    await jobOf(rig.db)?.promise;
    const passes = parked.count("locked");
    expect((await fetchOf(used, "a.md")).outcome).toBe("ok"); // the shut-down session's first-search target is still uncovered
    expect(parked.count("locked")).toBe(passes + 1);
  });

  it("(v) `context_get` builds a missing store, sees a write at once, and runs no pass when nothing is pending", async () => {
    writeLesson(rig, "a.md", "covquark cold fetch lesson");
    process.env.KB_FRESHNESS_BUDGET_MS = "5000";
    const o = {};
    const cold = await fetchOf(o, "a.md");
    expect(cold.outcome).toBe("ok");
    expect(text(cold)).toContain("cold fetch lesson");
    expect(spy.atomic).toBe(1);
    expect(existsSync(rig.db)).toBe(true);

    const events = watchPasses(rig.db);
    await write(o, "a.md", "covquark rewritten lesson");
    const warm = await fetchOf(o, "a.md");
    expect(text(warm)).toContain("rewritten lesson");
    expect(events.count("locked")).toBe(1);

    expect((await fetchOf(o, "a.md")).outcome).toBe("ok"); // nothing pending
    expect(events.count("locked")).toBe(1); // no pass
    expect(sharedOf(rig.db)?.job).toBeUndefined();
  });

  it("(vi) the debounce timer fires while a pass is parked: no second job; the following fetch runs a pass that indexes the write", async () => {
    await warmStore();
    const [s0, s1] = [{}, {}];
    await search(s1);
    const gates = { lockedGate: gate() };
    const events = watchPasses(rig.db, gates);
    const j1 = search(s0, 5000);
    await events.until("locked");
    const job = jobOf(rig.db);
    await write(s0, "new.md", "covquark debounced lesson");
    expect(sharedOf(rig.db)?.pending).toBeDefined(); // the write scheduled its debounced kick
    await vi.waitFor(() => expect(sharedOf(rig.db)?.pending).toBeUndefined()); // the debounce timer fired
    expect(jobOf(rig.db)).toBe(job); // it started no second job
    expect(events.count("locked")).toBe(1);
    const next = fetchOf(s1, "new.md"); // a session that already searched
    gates.lockedGate.open();
    await j1;
    const r = await next;
    expect(text(r)).toContain("debounced lesson");
    expect(events.count("locked")).toBe(2); // the fetch ran its own pass
  });
});
