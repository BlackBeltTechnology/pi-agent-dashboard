// The windows a takeover leaves a former claim holder (review round 6, B1, K6.1), with two real processes: the child
// (helpers/lessons-frozen-holder.ts) takes the claim and freezes inside a mutation; this process plays the successor that
// is still BUILDING (it holds a live claim and a temp, nothing is published yet); the child resumes. A loser publishes
// nothing / removes only its own inode, and a displaced entry is never lost: when a name was recreated while a moved-aside
// entry was being put back, both entries are kept. See change: context-manager-kernel (task 8.4f).
import type { ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { queryWorkerHost } from "@blackbelt-technology/pi-dashboard-kb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { claimPath, purgeLessons, searchScope } from "../scopes.js";
import { startHolder } from "./helpers/lessons-holder-rig.js";
import { call, installRecordingHost, liveChild, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

vi.setConfig({ testTimeout: 60_000 });

const rig = useLessonsRig();
const children: ChildProcess[] = [];
afterEach(() => {
  for (const c of children.splice(0)) c.kill("SIGKILL");
});

/** The successor: a live claim of this process (token `successor`) replacing the holder's. */
const successorClaims = (): void => {
  unlinkSync(claimPath(rig.db));
  writeFileSync(claimPath(rig.db), JSON.stringify({ pid: process.pid, hostname: hostname(), startedAt: Date.now(), token: "successor", gen: 9 }));
};
const tombsOf = (): string[] => readdirSync(dirname(dirname(rig.db))).filter((e) => e.includes(".purge-"));

describe("B1 (round 6): the holder resumes while the successor is still building", () => {
  it("a builder frozen right before its publish publishes nothing: its own inode is removed, the successor's claim and temp are untouched", async () => {
    writeLesson(rig, "a.md", "fencequark first lesson");
    installRecordingHost();
    const holder = startHolder(rig, children, "build", "publish");
    await holder.paused; // its temp index is finished, the claim check just passed
    successorClaims(); // taken over: the successor holds the claim and is still building
    const successorTemp = `${rig.db}.tmp-${process.pid}`;
    writeFileSync(successorTemp, "successor still building");

    holder.resume(); // the link happens now, then the post-check finds the claim lost
    const r = await holder.result;
    expect(r.code, r.err).toBe(0);
    expect(JSON.parse(r.out.trim()).outcome).toBe("building");
    expect(existsSync(rig.db)).toBe(false); // the loser's index is not what is served
    expect(JSON.parse(readFileSync(claimPath(rig.db), "utf8")).token).toBe("successor");
    expect(readFileSync(successorTemp, "utf8")).toBe("successor still building");
    expect(readdirSync(dirname(rig.db)).filter((e) => e.includes(`.tmp-${holder.pid}`))).toEqual([]); // its own temp is gone
  });

  it("a purger whose store was moved aside and whose name was recreated while it restored: both entries are kept", async () => {
    writeLesson(rig, "a.md", "fencequark first lesson");
    installRecordingHost();
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, {}))).outcome).toBe("ok");
    const oldDb = readFileSync(rig.db);
    const holder = startHolder(rig, children, "purge", "destroy,restore");
    await holder.paused; // claim held, ownership checked, about to rename the store to its tombstone
    successorClaims();
    holder.resume(); // moves the successor's store aside, finds the claim is not its own
    await holder.paused2; // about to rename the tombstone back
    mkdirSync(dirname(rig.db), { recursive: true });
    writeFileSync(rig.db, "the newer generation's database"); // the name is recreated meanwhile

    holder.resume2();
    const r = await holder.result;
    expect(r.code, r.err).toBe(0);
    expect(JSON.parse(r.out.trim()).purged).toBe(false);
    expect(readFileSync(rig.db, "utf8")).toBe("the newer generation's database"); // the newer file wins its name
    expect(JSON.parse(readFileSync(claimPath(rig.db), "utf8")).token).toBe("successor"); // the rest went back
    const [tomb] = tombsOf();
    expect(tombsOf()).toHaveLength(1); // the displaced one stays recoverable under a token-named name
    expect(readdirSync(join(dirname(dirname(rig.db)), tomb))).toEqual(["lessons.db"]);
    expect(readFileSync(join(dirname(dirname(rig.db)), tomb, "lessons.db")).equals(oldDb)).toBe(true);
    expect(r.err.match(/kept at/g)).toHaveLength(1); // logged once (the child's console.warn: stderr)
  });

  it("a sweep whose moved-aside temp finds its name recreated: the temp stays under its token-named name, the new file is intact", async () => {
    writeLesson(rig, "a.md", "fencequark first lesson");
    installRecordingHost();
    const other = liveChild();
    children.push({ kill: other.kill } as ChildProcess);
    const temp = `${rig.db}.tmp-${other.pid}`;
    mkdirSync(dirname(rig.db), { recursive: true });
    writeFileSync(temp, "crashed builder");
    const holder = startHolder(rig, children, "build", "sweep,sweeprestore");
    await holder.paused; // looked at the temp, about to move it aside
    successorClaims();
    holder.resume(); // moved aside, the claim is not its own: the temp is to go back
    await holder.paused2;
    writeFileSync(temp, "another builder in progress"); // the name is recreated meanwhile

    holder.resume2();
    const r = await holder.result;
    expect(r.code, r.err).toBe(0);
    expect(readFileSync(temp, "utf8")).toBe("another builder in progress");
    const kept = readdirSync(dirname(rig.db)).filter((e) => e.includes(".swept-"));
    expect(kept).toHaveLength(1);
    expect(readFileSync(join(dirname(rig.db), kept[0]), "utf8")).toBe("crashed builder");
  });
});

describe("claim generations (round 6, B1)", () => {
  it("a takeover writes the previous generation + 1; a fresh claim is generation 1", async () => {
    writeLesson(rig, "a.md", "fencequark first lesson");
    const rec = installRecordingHost();
    const seen: number[] = [];
    rec.onCall = (what) => {
      if (what === "closeDb") seen.push(JSON.parse(readFileSync(claimPath(rig.db), "utf8")).gen); // a purge holds the claim here
    };
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, {}))).outcome).toBe("ok");
    expect((await purgeLessons(rig.root)).purged).toBe(true); // a fresh claim
    mkdirSync(dirname(rig.db), { recursive: true });
    const old = new Date(Date.now() - 31_000);
    writeFileSync(claimPath(rig.db), JSON.stringify({ pid: 1, hostname: "elsewhere", startedAt: 1, token: "dead", gen: 4 })); // a stale claim of generation 4
    utimesSync(claimPath(rig.db), old, old);
    expect((await purgeLessons(rig.root)).purged).toBe(true); // taken over
    expect(seen).toEqual([1, 5]);
  });
});

// Requirement "The lessons build claim is advisory with a bounded residual window" (round 7, B1; approved spec amendment).
const sources = (): [string, string, number, number][] =>
  ["a.md", "b.md"].map((n) => {
    const f = join(rig.root, ".pi", "lessons", n);
    const st = statSync(f);
    return [n, readFileSync(f, "utf8"), st.mtimeMs, st.ino];
  });
const stale = (): void => {
  const old = new Date(Date.now() - 31_000);
  utimesSync(claimPath(rig.db), old, old); // it missed its heartbeat
};

describe("Superseded holder resumes after takeover", () => {
  it("Superseded holder resumes after takeover: a builder publishes nothing over the database, then a displaced database is rebuilt by the next search with the lesson files untouched", async () => {
    writeLesson(rig, "a.md", "fencequark first lesson");
    installRecordingHost();
    const holder = startHolder(rig, children, "build", "publish");
    await holder.paused; // its temp index is finished, the claim check just passed
    writeLesson(rig, "b.md", "fencequark second lesson"); // only the successor's index has this
    stale();
    const owner = {};
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, owner))).outcome).toBe("ok"); // the successor takes over, builds, publishes
    const published = { ino: statSync(rig.db).ino, bytes: readFileSync(rig.db) };
    const before = sources();

    holder.resume();
    const r = await holder.result;
    expect(r.code, r.err).toBe(0);
    expect(statSync(rig.db).ino).toBe(published.ino); // nothing published over the existing database…
    expect(readFileSync(rig.db).equals(published.bytes)).toBe(true);
    expect(readdirSync(dirname(rig.db)).filter((e) => e.includes(`.tmp-${holder.pid}`))).toEqual([]); // …and only its own temp removed
    expect(sources()).toEqual(before);

    // a residual-window race discards the build (the database goes): the next search rebuilds it
    await queryWorkerHost().closeDb(rig.db);
    renameSync(rig.db, join(dirname(rig.db), "displaced.db"));
    const again = await searchScope("lessons", { query: "fencequark" }, call(rig, owner));
    expect(again.outcome).toBe("ok");
    expect(again.hits.map((h) => h.path).sort()).toEqual(["a.md", "b.md"]);
    expect(sources()).toEqual(before); // no lesson source file was touched
  });

  it("Superseded holder resumes after takeover: a purger deletes nothing of the successor's rebuilt store; a displaced store is rebuilt by the next search with the lesson files untouched", async () => {
    writeLesson(rig, "a.md", "fencequark first lesson");
    writeLesson(rig, "b.md", "fencequark second lesson");
    installRecordingHost();
    const owner = {};
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, owner))).outcome).toBe("ok");
    const holder = startHolder(rig, children, "purge", "destroy");
    await holder.paused; // it holds the claim and passed its check: the next step deletes
    stale();
    expect((await purgeLessons(rig.root)).purged).toBe(true); // the successor takes over and purges…
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, owner))).outcome).toBe("ok"); // …and rebuilds
    const published = { ino: statSync(rig.db).ino, bytes: readFileSync(rig.db) };
    const before = sources();

    holder.resume();
    const r = await holder.result;
    expect(r.code, r.err).toBe(0);
    expect(JSON.parse(r.out.trim()).purged).toBe(false);
    expect(statSync(rig.db).ino).toBe(published.ino);
    expect(readFileSync(rig.db).equals(published.bytes)).toBe(true);
    expect(tombsOf()).toEqual([]); // nothing of the successor's left in a tombstone

    await queryWorkerHost().closeDb(rig.db);
    renameSync(dirname(rig.db), `${dirname(rig.db)}.purge-stranded`); // the residual window displaced the store
    const again = await searchScope("lessons", { query: "fencequark" }, call(rig, owner));
    expect(again.outcome).toBe("ok");
    expect(again.hits.map((h) => h.path).sort()).toEqual(["a.md", "b.md"]);
    expect(sources()).toEqual(before);
  });

  it("a sweep whose put-back link fails for a reason other than a taken name deletes nothing: the moved temp stays under its token-named name", async () => {
    writeLesson(rig, "a.md", "fencequark first lesson");
    installRecordingHost();
    const other = liveChild();
    children.push({ kill: other.kill } as ChildProcess);
    const temp = `${rig.db}.tmp-${other.pid}`;
    mkdirSync(dirname(rig.db), { recursive: true });
    writeFileSync(temp, "another builder's temp");
    const holder = startHolder(rig, children, "build", "sweep", { LINK_FAIL: "1" });
    await holder.paused; // looked at the temp, about to move it aside
    successorClaims();
    holder.resume(); // moved aside, the claim is not its own, the put-back fails with EPERM
    const r = await holder.result;
    expect(r.code, r.err).toBe(0);
    const kept = readdirSync(dirname(rig.db)).filter((e) => e.includes(".swept-"));
    expect([existsSync(temp), kept.length]).toEqual([false, 1]);
    expect(readFileSync(join(dirname(rig.db), kept[0]), "utf8")).toBe("another builder's temp"); // recoverable, not deleted
  });
});
