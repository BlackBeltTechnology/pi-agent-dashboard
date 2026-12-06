// Lessons first-build coordination (test-plan #X9, K6.1). No lessons.db; (a) two in-process sessions on one
// `<root>` share one `runIndexAtomic` call and one temp file; (b) a foreign live claim (a live child process):
// no local build, `building`; (c) a stale claim (dead PID) is replaced and one build runs; (d) a freshness
// budget of 50 ms: cold expiry `building` with no hits, warm expiry `stale` with the existing hits; (e) the
// waiting call aborted: `cancelled` at once while the build completes and the next search finds the lesson.
// `runIndexAtomic`/`indexSource` are wrapped by a spy that delays and calls through.
// Exemplar: packages/kb/src/__tests__/index-atomicity.test.ts. See change: context-manager-kernel (task 8.4c).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BUILDING_LINE, claimPath, STALE_LINE, searchScope } from "../scopes.js";
import { call, deadPid, liveChild, sleep, useLessonsRig, writeClaim, writeLesson } from "./helpers/lessons-rig.js";

// Real temp repos, workers and builds: generous budget under a loaded machine.
vi.setConfig({ testTimeout: 20_000 });

const spy = vi.hoisted(() => ({ builds: [] as { claim: unknown }[], buildDelayMs: 0, indexDelayMs: 0, claimOf: (_db: string): unknown => undefined }));
vi.mock("@blackbelt-technology/pi-dashboard-kb", async (importOriginal) => {
  const real = await importOriginal<typeof import("@blackbelt-technology/pi-dashboard-kb")>();
  return {
    ...real,
    runIndexAtomic: async (opts: Parameters<typeof real.runIndexAtomic>[0]) => {
      spy.builds.push({ claim: spy.claimOf(opts.dbPath) });
      if (spy.buildDelayMs) await new Promise((r) => setTimeout(r, spy.buildDelayMs));
      return real.runIndexAtomic(opts);
    },
    indexSource: async (...args: Parameters<typeof real.indexSource>) => {
      if (spy.indexDelayMs) await new Promise((r) => setTimeout(r, spy.indexDelayMs));
      return real.indexSource(...args);
    },
  };
});

const rig = useLessonsRig();
const children: { kill: () => void }[] = [];
beforeEach(() => {
  spy.builds.length = 0;
  spy.buildDelayMs = 0;
  spy.indexDelayMs = 0;
  spy.claimOf = (db) => (existsSync(claimPath(db)) ? JSON.parse(readFileSync(claimPath(db), "utf8")) : undefined);
  writeLesson(rig, "a.md", "buildquark lesson: one builder per database");
});
afterEach(() => {
  for (const c of children.splice(0)) c.kill();
});
const temps = () => (existsSync(dirname(rig.db)) ? readdirSync(dirname(rig.db)).filter((f) => /\.tmp-\d+$/.test(f)) : []);
const waitFor = async (pred: () => boolean, ms = 5000) => {
  for (let t = 0; !pred() && t < ms; t += 10) await sleep(10);
  expect(pred()).toBe(true);
};

describe("X9: lessons first-build coordination", () => {
  it("(a) two in-process sessions share one build and one temp file", async () => {
    spy.buildDelayMs = 150;
    let maxTemps = 0;
    const poll = setInterval(() => (maxTemps = Math.max(maxTemps, temps().length)), 5);
    try {
      const [x, y] = await Promise.all([searchScope("lessons", { query: "buildquark" }, call(rig, {})), searchScope("lessons", { query: "buildquark" }, call(rig, {}))]);
      for (const r of [x, y]) expect(["ok", "building"]).toContain(r.outcome);
      expect([x, y].some((r) => r.outcome === "ok" && r.hits.length === 1)).toBe(true);
    } finally {
      clearInterval(poll);
    }
    expect(spy.builds).toHaveLength(1);
    expect(maxTemps).toBeLessThanOrEqual(1);
    expect(existsSync(claimPath(rig.db))).toBe(false); // released after the install
  }, 20_000);

  it("(b) a foreign live claim: no local build, `building`", async () => {
    const child = liveChild();
    children.push(child);
    const claim = writeClaim(rig.db, child.pid);
    const r = await searchScope("lessons", { query: "buildquark" }, call(rig, {}));
    expect(r).toEqual({ outcome: "building", hits: [], status: BUILDING_LINE });
    expect(spy.builds).toHaveLength(0);
    expect(existsSync(rig.db)).toBe(false);
    expect(JSON.parse(readFileSync(claim, "utf8")).pid).toBe(child.pid); // untouched
  });

  it("(c) a stale claim (dead PID) is replaced and one build runs", async () => {
    writeClaim(rig.db, await deadPid());
    const r = await searchScope("lessons", { query: "buildquark" }, call(rig, {}));
    expect(r.outcome).toBe("ok");
    expect(r.hits.map((h) => h.path)).toEqual(["a.md"]);
    expect(spy.builds).toHaveLength(1);
    expect((spy.builds[0].claim as { pid: number }).pid).toBe(process.pid); // the claim was ours while building
  });

  it("(d) the freshness budget expires: cold `building` without hits, warm `stale` with the existing hits", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "50";
    spy.buildDelayMs = 400;
    const cold = await searchScope("lessons", { query: "buildquark" }, call(rig, {}));
    expect(cold).toEqual({ outcome: "building", hits: [], status: BUILDING_LINE });
    await waitFor(() => existsSync(rig.db) && !existsSync(claimPath(rig.db))); // the shared build still completes

    spy.indexDelayMs = 400; // a slow reindex of the warm db
    const owner = {};
    writeLesson(rig, "b.md", "buildquark second lesson");
    const warm = await searchScope("lessons", { query: "buildquark" }, call(rig, owner));
    expect(warm.outcome).toBe("stale");
    expect(warm.status).toBe(STALE_LINE);
    expect(warm.hits.map((h) => h.path)).toEqual(["a.md"]);
    await sleep(500); // the slow reindex unwinds before the temp dirs go
  });

  it("(e) an aborted wait is `cancelled` at once; the build completes and the next search finds the lesson", async () => {
    spy.buildDelayMs = 400;
    const ctl = new AbortController();
    const pending = searchScope("lessons", { query: "buildquark" }, call(rig, {}, ctl.signal));
    await waitFor(() => spy.builds.length === 1); // the shared build is under way
    ctl.abort();
    const r = await pending;
    expect(r.outcome).toBe("cancelled");
    expect(existsSync(rig.db)).toBe(false); // returned while the (delayed) build was still running: the wait was abandoned, not awaited
    await waitFor(() => existsSync(rig.db));
    expect(spy.builds).toHaveLength(1);
    spy.buildDelayMs = 0;
    const next = await searchScope("lessons", { query: "buildquark" }, call(rig, {}));
    expect(next.outcome).toBe("ok");
    expect(next.hits.map((h) => h.path)).toEqual(["a.md"]);
    expect(spy.builds).toHaveLength(1);
  });
});
