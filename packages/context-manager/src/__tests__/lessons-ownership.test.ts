// Build, stale takeover and purge share one ownership protocol (review B2, K6.1/K6.2). A stale claim is taken
// over only under the `<claim>.takeover` lock (never an unlink of a claim a faster contender just replaced); a
// purge holds the build claim (exclusive create + heartbeat) from before the close through the delete; local
// purges run one at a time. Exemplar: lessons-claim-recovery.test.ts. See change: context-manager-kernel (task 8.4c–8.4e).
import { existsSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BUILDING_LINE, claimPath, purgeLessons, searchScope } from "../scopes.js";
import { call, installRecordingHost, liveChild, sleep, useLessonsRig, writeClaim, writeLesson } from "./helpers/lessons-rig.js";

// Real temp repos, workers and builds: generous budget under a loaded machine.
vi.setConfig({ testTimeout: 20_000 });

const rig = useLessonsRig();
const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const f of cleanup.splice(0)) f();
});
const ago = (path: string, ms: number) => {
  const old = new Date(Date.now() - ms);
  utimesSync(path, old, old);
};
const takeoverLock = (db: string) => `${claimPath(db)}.takeover`;

describe("B2: one ownership protocol for build, stale takeover and purge", () => {
  it("a stale claim is not taken over while another contender holds the takeover lock", async () => {
    writeLesson(rig, "a.md", "ownerquark lesson");
    const child = liveChild();
    cleanup.push(child.kill);
    ago(writeClaim(rig.db, child.pid), 31_000); // stale…
    writeFileSync(takeoverLock(rig.db), JSON.stringify({ pid: child.pid })); // …but a faster contender is replacing it now
    const r = await searchScope("lessons", { query: "ownerquark" }, call(rig, {}));
    expect(r).toEqual({ outcome: "building", hits: [], status: BUILDING_LINE });
    expect(JSON.parse(readFileSync(claimPath(rig.db), "utf8")).pid).toBe(child.pid); // not unlinked, not replaced
    expect(existsSync(rig.db)).toBe(false);
  });

  it("a takeover lock left by a crashed contender expires: the stale claim is replaced and the build runs", async () => {
    writeLesson(rig, "a.md", "ownerquark lesson");
    const child = liveChild();
    cleanup.push(child.kill);
    ago(writeClaim(rig.db, child.pid), 31_000);
    writeFileSync(takeoverLock(rig.db), "{}");
    ago(takeoverLock(rig.db), 31_000);
    const r = await searchScope("lessons", { query: "ownerquark" }, call(rig, {}));
    expect(r.outcome).toBe("ok");
    expect(existsSync(claimPath(rig.db))).toBe(false);
    expect(existsSync(takeoverLock(rig.db))).toBe(false); // released with the takeover
  });

  it("a live claim is never taken over (the takeover lock is not even taken)", async () => {
    writeLesson(rig, "a.md", "ownerquark lesson");
    const child = liveChild();
    cleanup.push(child.kill);
    const claim = writeClaim(rig.db, child.pid); // a live claim: nothing to take over
    const r = await searchScope("lessons", { query: "ownerquark" }, call(rig, {}));
    expect(r.outcome).toBe("building");
    expect(JSON.parse(readFileSync(claim, "utf8")).pid).toBe(child.pid);
    expect(existsSync(takeoverLock(rig.db))).toBe(false); // never taken for a live claim
  });

  it("the purge holds this process's build claim at the close and through the delete", async () => {
    writeLesson(rig, "a.md", "ownerquark lesson");
    const host = installRecordingHost();
    expect((await searchScope("lessons", { query: "ownerquark" }, call(rig, {}))).outcome).toBe("ok");
    const seen: { claimPid?: number }[] = [];
    host.onCall = (what) => {
      if (what === "closeDb") seen.push({ claimPid: existsSync(claimPath(rig.db)) ? JSON.parse(readFileSync(claimPath(rig.db), "utf8")).pid : undefined });
    };
    const r = await purgeLessons(rig.root);
    expect(r.purged).toBe(true);
    expect(seen).toEqual([{ claimPid: process.pid }]); // a builder in another process sees a live claim for the whole purge
    expect(existsSync(dirname(rig.db))).toBe(false);
    expect(existsSync(claimPath(rig.db))).toBe(false);
  });

  it("a purge of a stale-claimed store takes the claim over and deletes", async () => {
    writeLesson(rig, "a.md", "ownerquark lesson");
    const host = installRecordingHost();
    const child = liveChild();
    cleanup.push(child.kill);
    ago(writeClaim(rig.db, child.pid), 31_000);
    const r = await purgeLessons(rig.root);
    expect(r.purged).toBe(true);
    expect(host.rec.closeDb).toEqual([{ db: rig.db, opts: { hold: true } }]);
    expect(existsSync(claimPath(rig.db))).toBe(false);
  });

  it("overlapping local purges run one after the other (no shared hold cleared early)", async () => {
    writeLesson(rig, "a.md", "ownerquark lesson");
    const host = installRecordingHost();
    expect((await searchScope("lessons", { query: "ownerquark" }, call(rig, {}))).outcome).toBe("ok");
    const [a, b] = await Promise.all([purgeLessons(rig.root), purgeLessons(rig.root)]);
    expect([a.purged, b.purged]).toEqual([true, true]);
    expect(host.rec.log).toEqual(["closeDb(hold)", "acked", "unhold", "closeDb(hold)", "acked", "unhold"]);
    await sleep(0);
    expect(existsSync(join(dirname(rig.db)))).toBe(false);
  });
});
