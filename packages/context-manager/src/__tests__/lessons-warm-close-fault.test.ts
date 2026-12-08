// A warm pass's write handle must close before the coverage commit (task 13.8: `covered = sample` happens under the lock AFTER the write
// handle closed). A close failure (ship-it review r4 B2) fails the attempt: no coverage commit, lock released in `finally`, and the caller
// gets `stale` over the existing index (the spec's failed-pass contract). The fault is injected on the pass's own `SqliteFtsStore` handle
// through a spy on `close` (no production hook); the real close still runs so no handle leaks. See change: context-manager-kernel.
import { SqliteFtsStore } from "@blackbelt-technology/pi-dashboard-kb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setPassHooksForTest, tryPassLock } from "../lessons-lock.js";
import { searchScope } from "../scopes.js";
import { drainPassJobs, sharedOf, watchPasses } from "./helpers/lessons-pass-hooks.js";
import { call, installRecordingHost, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

vi.setConfig({ testTimeout: 30_000 });

const rig = useLessonsRig();
afterEach(async () => {
  vi.restoreAllMocks();
  setPassHooksForTest(undefined);
  await drainPassJobs();
});

describe("B2 (r4): a warm pass whose write handle fails to close commits no coverage", () => {
  it("the attempt fails, covered stays, the lock is released, the caller gets stale; the next pass succeeds", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "10000";
    writeLesson(rig, "a.md", "closefaultquark alpha");
    installRecordingHost();
    const events = watchPasses(rig.db);

    const first = await searchScope("lessons", { query: "closefaultquark" }, call(rig, {})); // cold build: the db exists afterwards
    expect(first.outcome).toBe("ok");
    const coveredBefore = sharedOf(rig.db)?.covered ?? -1;
    const lockedBefore = events.count("locked");
    const walkedBefore = events.count("walked");

    const realClose = SqliteFtsStore.prototype.close;
    let faulted = 0;
    vi.spyOn(SqliteFtsStore.prototype, "close").mockImplementation(function (this: SqliteFtsStore) {
      realClose.call(this); // the handle really closes
      if (faulted++ === 0) throw new Error("injected write-handle close failure");
    });

    const second = await searchScope("lessons", { query: "closefaultquark" }, call(rig, {})); // a new session: its first search needs a warm pass
    expect(faulted).toBeGreaterThan(0);
    expect(events.count("locked")).toBe(lockedBefore + 1); // a warm pass ran under the lock...
    expect(events.count("walked")).toBe(walkedBefore); // ...failed at the close, before the coverage commit point
    expect(second.outcome).toBe("stale"); // the pass failed: the existing index is served as stale
    expect(second.hits.map((h) => h.path)).toEqual(["a.md"]);
    const ends = await Promise.all(events.jobs);
    expect(ends.at(-1)).toMatchObject({ kind: "failed" });
    expect(ends.at(-1)?.error?.message).toBe("injected write-handle close failure");
    expect(sharedOf(rig.db)?.covered).toBe(coveredBefore); // no coverage commit

    const lock = tryPassLock(rig.db.replace(/lessons\.db$/, "")); // released in `finally`
    expect(lock).not.toBe("busy");
    if (lock !== "busy") lock.release();

    const third = await searchScope("lessons", { query: "closefaultquark" }, call(rig, {})); // the fault was once: the next pass commits
    expect(third.outcome).toBe("ok");
    expect(sharedOf(rig.db)?.covered).toBeGreaterThan(coveredBefore);
  });
});
