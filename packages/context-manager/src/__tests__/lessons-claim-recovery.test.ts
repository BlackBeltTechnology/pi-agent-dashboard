// Build-claim recovery after a recycled PID, orphan temps swept (test-plan #X11, K6.1). No lessons.db; a
// `<lessons.db>.build-claim` naming a live unrelated child process on this host, a leftover
// `<lessons.db>.tmp-<that pid>` plus `-wal`, claim mtimes 5 s and 31 s old. At 5 s the first lessons search is
// `building`, no local build, the temp untouched; at 31 s the claim is replaced by this process's, the foreign temp
// and its `-wal` are removed BEFORE `runIndexAtomic` (spy order), exactly one build runs and the search returns hits.
// Exemplar: packages/kb/src/__tests__/index-atomicity.test.ts. See change: context-manager-kernel (task 8.4e).
import { existsSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BUILDING_LINE, claimPath, searchScope } from "../scopes.js";
import { call, liveChild, useLessonsRig, writeClaim, writeLesson } from "./helpers/lessons-rig.js";

// Real temp repos, workers and builds: generous budget under a loaded machine.
vi.setConfig({ testTimeout: 20_000 });

const spy = vi.hoisted(() => ({ builds: [] as { claimPid?: number; foreignTemps: boolean[] }[], temps: [] as string[] }));
vi.mock("@blackbelt-technology/pi-dashboard-kb", async (importOriginal) => {
  const real = await importOriginal<typeof import("@blackbelt-technology/pi-dashboard-kb")>();
  const { existsSync: exists, readFileSync: read } = await import("node:fs");
  return {
    ...real,
    runIndexAtomic: (opts: Parameters<typeof real.runIndexAtomic>[0]) => {
      const claim = `${opts.dbPath}.build-claim`;
      spy.builds.push({ claimPid: exists(claim) ? JSON.parse(read(claim, "utf8")).pid : undefined, foreignTemps: spy.temps.map((t) => exists(t)) });
      return real.runIndexAtomic(opts);
    },
  };
});

const rig = useLessonsRig();
const children: { kill: () => void }[] = [];
beforeEach(() => {
  spy.builds.length = 0;
  spy.temps = [];
  writeLesson(rig, "a.md", "claimquark lesson: a recycled pid is not a builder");
});
afterEach(() => {
  for (const c of children.splice(0)) c.kill();
});

/** A claim naming a live unrelated child plus its leftover temp and `-wal`, the claim aged `ageMs`. */
function recycledPid(ageMs: number): { pid: number; temp: string } {
  const child = liveChild();
  children.push(child);
  const claim = writeClaim(rig.db, child.pid);
  const old = new Date(Date.now() - ageMs);
  utimesSync(claim, old, old);
  const temp = `${rig.db}.tmp-${child.pid}`;
  writeFileSync(temp, "foreign build");
  writeFileSync(`${temp}-wal`, "foreign wal");
  spy.temps = [temp, `${temp}-wal`];
  return { pid: child.pid, temp };
}

describe("X11: build-claim recovery after a recycled PID", () => {
  it("5 s old: `building`, no local build, the foreign temp untouched", async () => {
    const { pid, temp } = recycledPid(5000);
    const r = await searchScope("lessons", { query: "claimquark" }, call(rig, {}));
    expect(r).toEqual({ outcome: "building", hits: [], status: BUILDING_LINE });
    expect(spy.builds).toHaveLength(0);
    expect(JSON.parse(readFileSync(claimPath(rig.db), "utf8")).pid).toBe(pid);
    expect(existsSync(temp)).toBe(true);
    expect(existsSync(`${temp}-wal`)).toBe(true);
  });

  it("31 s old: the claim is replaced, the foreign temp and -wal are removed before runIndexAtomic, one build, hits returned", async () => {
    const { temp } = recycledPid(31_000);
    const r = await searchScope("lessons", { query: "claimquark" }, call(rig, {}));
    expect(r.outcome).toBe("ok");
    expect(r.hits.map((h) => h.path)).toEqual(["a.md"]);
    expect(spy.builds).toHaveLength(1);
    expect(spy.builds[0].claimPid).toBe(process.pid); // the claim was this process's at the build
    expect(spy.builds[0].foreignTemps).toEqual([false, false]); // already gone when runIndexAtomic was called
    expect(existsSync(temp)).toBe(false);
    expect(existsSync(`${temp}-wal`)).toBe(false);
    expect(existsSync(claimPath(rig.db))).toBe(false); // released after the install
  });
});
