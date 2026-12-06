// The lessons purge is the deletion barrier (test-plan #X10, K6.2). (a) an active session whose lessons search
// left a handle in the real worker, a second lessons search queued behind a blocking statement, a recording
// host: `purgeLessons(root)` records `closeDb(<lessons.db>, {hold:true})` with no 2,000 ms cap, then the delete,
// then `unhold`; the queued search settles before the ack; a search during the hold resolves `cancelled` without
// opening the db; the directory is gone with no `-wal`/`-shm`; a later search rebuilds and returns hits.
// (b) a foreign live build claim: nothing deleted, no `closeDb`, the result names the claiming PID.
// Exemplars: packages/kb/src/__tests__/query-worker-close.test.ts, helpers/fake-pi.ts.
// See change: context-manager-kernel (task 8.4d).
import { existsSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { purgeLessons, searchScope } from "../scopes.js";
import { kernelExtension } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";
import { call, installRecordingHost, liveChild, sleep, useLessonsRig, writeClaim, writeLesson } from "./helpers/lessons-rig.js";

// Real temp repos, workers and builds: generous budget under a loaded machine.
vi.setConfig({ testTimeout: 20_000 });

const rig = useLessonsRig();
const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const f of cleanup.splice(0)) f();
});
const until = async (pred: () => boolean, ms = 5000) => {
  for (let t = 0; !pred() && t < ms; t += 10) await sleep(10);
  expect(pred()).toBe(true);
};

describe("X10: deleting the lessons store goes through the deletion barrier", () => {
  it("(a) closeDb(hold) uncapped, then the delete, then unhold; queued search settles first; the search during the hold is cancelled; the next search rebuilds", async () => {
    writeLesson(rig, "a.md", "purgequark lesson: close before you delete");
    const host = installRecordingHost();
    const fake = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir)] });
    await fake.start();
    const owner = fake.ctx.sessionManager;
    const dir = dirname(rig.db);
    const release = join(rig.home, "release");
    cleanup.push(() => writeFileSync(release, ""));

    expect((await searchScope("lessons", { query: "purgequark" }, call(rig, owner))).outcome).toBe("ok"); // a handle is left in the worker
    host.blockNext(release);
    const queued = searchScope("lessons", { query: "purgequark" }, call(rig, {})).then((r) => (host.rec.log.push("queued settled"), r)); // held by the blocking statement
    await until(() => host.rec.run.length === 2);

    let atClose: boolean | undefined;
    let atUnhold: boolean | undefined;
    host.onCall = (what) => {
      if (what === "unhold") atUnhold = existsSync(dir);
      else atClose = existsSync(dir);
    };
    let purged = false;
    const purge = purgeLessons(rig.root).then((r) => ((purged = true), r));
    await until(() => host.rec.closeDb.length === 1);

    const during = await searchScope("lessons", { query: "purgequark" }, call(rig, owner)); // while the close is pending
    expect(during.outcome).toBe("cancelled");
    expect(host.rec.run).toHaveLength(2); // it never reached the worker

    await sleep(2300); // no 2,000 ms cap: the barrier still waits for the blocked statement
    expect(purged).toBe(false);
    writeFileSync(release, "");
    const result = await purge;

    expect(result.purged).toBe(true);
    expect(result.path).toBe(dir);
    expect((await queued).outcome).toBe("ok"); // settled before the ack
    expect(host.rec.closeDb).toEqual([{ db: rig.db, opts: { hold: true } }]);
    expect(host.rec.log.indexOf("queued settled")).toBeLessThan(host.rec.log.indexOf("acked"));
    expect(host.rec.log.filter((l) => l !== "queued settled")).toEqual(["closeDb(hold)", "acked", "unhold"]); // close, then the delete, then unhold
    expect(atClose).toBe(true);
    expect(atUnhold).toBe(false); // the directory was deleted before `unhold`
    expect(host.rec.unhold).toEqual([rig.db]);
    expect(existsSync(dir)).toBe(false);
    expect(existsSync(`${rig.db}-wal`)).toBe(false);
    expect(existsSync(`${rig.db}-shm`)).toBe(false);
    expect(host.rec.shutdown).toBe(0);

    const later = await searchScope("lessons", { query: "purgequark" }, call(rig, owner)); // rebuilds the derived index
    expect(later.outcome).toBe("ok");
    expect(later.hits.map((h) => h.path)).toEqual(["a.md"]);
    expect(existsSync(rig.db)).toBe(true);
  }, 30_000);

  it("(b) a foreign live build claim: nothing deleted, no closeDb, the result names the claiming PID", async () => {
    writeLesson(rig, "a.md", "purgequark lesson");
    const host = installRecordingHost();
    const child = liveChild();
    cleanup.push(child.kill);
    const claim = writeClaim(rig.db, child.pid);
    const r = await purgeLessons(rig.root);
    expect(r.purged).toBe(false);
    expect(r.text).toBe(`(lessons purge refused: build in progress in pid ${child.pid})`);
    expect(host.rec.closeDb).toEqual([]);
    expect(host.rec.unhold).toEqual([]);
    expect(existsSync(claim)).toBe(true);
  });
});
