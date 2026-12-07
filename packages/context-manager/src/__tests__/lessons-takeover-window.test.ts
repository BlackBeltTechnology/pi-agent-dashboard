// The windows a takeover leaves a former claim holder (review round 6, B1, K6.1), with two real processes: the child
// (helpers/lessons-frozen-holder.ts) takes the claim and freezes inside a mutation; this process plays the successor that
// is still BUILDING (it holds a live claim and a temp, nothing is published yet); the child resumes. A loser publishes
// nothing / removes only its own inode, and a displaced entry is never lost: when a name was recreated while a moved-aside
// entry was being put back, both entries are kept. See change: context-manager-kernel (task 8.4f).
import type { ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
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
