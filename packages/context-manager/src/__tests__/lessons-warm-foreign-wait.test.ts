// A lessons search awaits a FOREIGN warm pass (another process holds the build claim) within its freshness budget and the call's
// signal (review round 9, B6, K6.3): the local pass that found the claim held does not end the search as `stale` at once; it
// waits for the holder to release the claim, then reindexes (claim permitting) and answers. A holder that outlasts the budget
// leaves the existing index served as `stale`. Two real processes: the holder is helpers/lessons-frozen-holder.ts frozen
// (`reindex`) after its walk listed the lessons. See change: context-manager-kernel (review r9 B6).
import type { ChildProcess } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import { searchScope } from "../scopes.js";
import { startHolder } from "./helpers/lessons-holder-rig.js";
import { call, installRecordingHost, sleep, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

vi.setConfig({ testTimeout: 60_000 });

const rig = useLessonsRig();
const children: ChildProcess[] = [];
afterEach(() => {
  for (const c of children.splice(0)) c.kill("SIGKILL");
});

const pathsOf = (hits: { path: string }[]): string[] => hits.map((h) => h.path).sort();

async function frozenForeignPass() {
  writeLesson(rig, "seed.md", "fencequark seed lesson");
  installRecordingHost();
  expect((await searchScope("lessons", { query: "fencequark" }, call(rig, {}))).outcome).toBe("ok"); // the database exists (warm)
  const older = startHolder(rig, children, "build", "reindex"); // a second process: its first search is a warm pass holding the claim
  await older.paused;
  writeLesson(rig, "new.md", "fencequark new lesson written while the foreign pass runs");
  return older;
}

describe("B6 (round 9): a foreign warm pass is awaited within the budget", () => {
  it("a foreign pass that finishes within the budget: the search waits, reindexes and returns the new lesson as ok", async () => {
    const older = await frozenForeignPass();
    process.env.KB_FRESHNESS_BUDGET_MS = "30000";
    const timer = setTimeout(() => older.resume(), 400); // the foreign pass finishes while this search waits
    const r = await searchScope("lessons", { query: "fencequark" }, call(rig, {}));
    clearTimeout(timer);
    expect(r.outcome).toBe("ok"); // not "stale": it waited for the holder instead of serving the old index
    expect(pathsOf(r.hits)).toEqual(["new.md", "seed.md"]);
    expect((await older.result).code).toBe(0);
  });

  it("a foreign pass that runs past the budget: the existing index is served as stale", async () => {
    const older = await frozenForeignPass();
    process.env.KB_FRESHNESS_BUDGET_MS = "500";
    const r = await searchScope("lessons", { query: "fencequark" }, call(rig, {}));
    expect(r.outcome).toBe("stale");
    expect(pathsOf(r.hits)).toEqual(["seed.md"]);
    older.resume();
    expect((await older.result).code).toBe(0);
  });

  it("the call's signal ends the wait for a foreign pass as cancelled", async () => {
    const older = await frozenForeignPass();
    process.env.KB_FRESHNESS_BUDGET_MS = "30000";
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(), 300);
    const t0 = Date.now();
    const r = await searchScope("lessons", { query: "fencequark" }, call(rig, {}, ctl.signal));
    expect(r.outcome).toBe("cancelled");
    expect(Date.now() - t0).toBeLessThan(10_000); // it did not wait out the 30 s budget
    older.resume();
    await older.result;
    await sleep(0);
  });
});
