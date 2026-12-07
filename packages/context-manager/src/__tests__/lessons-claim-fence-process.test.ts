// A former claim holder that is frozen and resumes after a takeover neither publishes nor deletes (review round 3, B2,
// K6.1), with two real processes: the child (helpers/lessons-frozen-holder.ts, through tsx) takes the claim and freezes;
// this process takes the stale claim over (a build) or replaces it (a purge); the child resumes. The `after the check`
// cases freeze the child past its ownership check, right before the destructive call (review round 4, B1). Exemplars:
// packages/craft-apps/src/__tests__/provision.test.ts (tsx child + barrier files). See change: context-manager-kernel (task 8.4c–8.4e).
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { SqliteFtsStore } from "@blackbelt-technology/pi-dashboard-kb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { claimPath, purgeLessons, searchScope } from "../scopes.js";
import { call, installRecordingHost, liveChild, sleep, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

vi.setConfig({ testTimeout: 60_000 });

const TSX = createRequire(import.meta.url).resolve("tsx");
const HOLDER = new URL("./helpers/lessons-frozen-holder.ts", import.meta.url).pathname;
const rig = useLessonsRig();
const children: ChildProcess[] = [];
afterEach(() => {
  for (const c of children.splice(0)) c.kill("SIGKILL");
});

interface Holder {
  paused: Promise<void>;
  resume: () => void;
  result: Promise<{ code: number | null; out: string; err: string }>;
  pid: number;
}
/** Start the holder; `paused` resolves once it holds the claim and is frozen; `resume` lets it go on. */
function startHolder(mode: "build" | "purge", freezeAt?: "destroy" | "publish" | "atomic" | "sweep"): Holder {
  const barrier = join(rig.home, `barrier-${mode}`);
  const child = spawn(process.execPath, ["--import", TSX, HOLDER, mode, rig.root, barrier], {
    cwd: rig.root,
    env: { ...process.env, HOME: rig.home, PI_CONTEXT_MANAGER: "1", KB_FRESHNESS_BUDGET_MS: "60000", NODE_OPTIONS: "", ...(freezeAt ? { FREEZE_AT: freezeAt } : {}) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  let out = "";
  let err = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (err += d));
  const result = new Promise<{ code: number | null; out: string; err: string }>((r) => child.once("exit", (code) => r({ code, out, err })));
  const paused = (async () => {
    for (let t = 0; !existsSync(`${barrier}.paused`); t += 25) {
      if (t > 40_000) throw new Error(`holder never froze: ${err}`);
      await sleep(25);
    }
  })();
  return { paused, resume: () => writeFileSync(`${barrier}.go`, ""), result, pid: child.pid as number };
}

const chunksOf = (db: string): number => {
  const s = new SqliteFtsStore(db, { busyTimeoutMs: 0 });
  try {
    s.init();
    return s.counts().chunks;
  } finally {
    s.close();
  }
};

describe("B2: a former holder resuming after a takeover (two processes)", () => {
  it("a frozen builder whose stale claim was taken over resumes and publishes nothing over the successor's index", async () => {
    writeLesson(rig, "a.md", "fencequark first lesson");
    installRecordingHost();
    const holder = startHolder("build");
    await holder.paused;
    expect(JSON.parse(readFileSync(claimPath(rig.db), "utf8")).pid).toBe(holder.pid);
    const old = new Date(Date.now() - 31_000);
    utimesSync(claimPath(rig.db), old, old); // it missed its heartbeat

    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, {}))).outcome).toBe("ok"); // the successor takes over, builds and publishes
    const published = { ino: statSync(rig.db).ino, chunks: chunksOf(rig.db) };
    writeLesson(rig, "b.md", "fencequark second lesson"); // a publish by the resumed holder would now add this

    holder.resume();
    const r = await holder.result;
    expect(r.code, r.err).toBe(0);
    expect(JSON.parse(r.out.trim()).outcome).toBe("building"); // fenced: another builder owns the store
    expect(statSync(rig.db).ino).toBe(published.ino);
    expect(chunksOf(rig.db)).toBe(published.chunks); // not installed over the successor's index
    expect(existsSync(claimPath(rig.db))).toBe(false); // the successor released its own; the former holder created none
  });

  it("a frozen purger whose claim was replaced resumes and deletes nothing, and leaves the successor's claim", async () => {
    writeLesson(rig, "a.md", "fencequark first lesson");
    installRecordingHost();
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, {}))).outcome).toBe("ok");
    const before = { ino: statSync(rig.db).ino, chunks: chunksOf(rig.db) };
    const holder = startHolder("purge", "destroy"); // a purge no longer lists the store: it freezes at its first destructive call
    await holder.paused;
    unlinkSync(claimPath(rig.db)); // taken over: the holder's claim is replaced by a live successor's
    writeFileSync(claimPath(rig.db), JSON.stringify({ pid: process.pid, hostname: hostname(), startedAt: Date.now(), token: "successor" }));

    holder.resume();
    const r = await holder.result;
    expect(r.code, r.err).toBe(0);
    expect(JSON.parse(r.out.trim()).purged).toBe(false);
    expect(statSync(rig.db).ino).toBe(before.ino); // the store is untouched
    expect(chunksOf(rig.db)).toBe(before.chunks);
    expect(JSON.parse(readFileSync(claimPath(rig.db), "utf8")).token).toBe("successor"); // its release left the successor's claim
  });

  it("a purge in this process is refused while the frozen holder's claim is live", async () => {
    writeLesson(rig, "a.md", "fencequark first lesson");
    installRecordingHost();
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, {}))).outcome).toBe("ok");
    const holder = startHolder("purge", "destroy"); // a purge no longer lists the store: it freezes at its first destructive call
    await holder.paused;
    const r = await purgeLessons(rig.root);
    expect(r.purged).toBe(false);
    expect(r.text).toContain(`pid ${holder.pid}`);
    holder.resume();
    const done = await holder.result;
    expect(JSON.parse(done.out.trim()).purged).toBe(true); // its own claim was never disturbed
  });
});

describe("B1 (round 4): a former holder frozen AFTER its ownership check, right before the destructive call", () => {
  it("a purger frozen before its first destructive call, taken over and succeeded by a rebuilt store, resumes and leaves that store and its inode alone", async () => {
    writeLesson(rig, "a.md", "fencequark first lesson");
    installRecordingHost();
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, {}))).outcome).toBe("ok");
    const holder = startHolder("purge", "destroy");
    await holder.paused; // it holds the claim and passed its fence: the next step deletes
    const old = new Date(Date.now() - 31_000);
    utimesSync(claimPath(rig.db), old, old); // it missed its heartbeat
    expect((await purgeLessons(rig.root)).purged).toBe(true); // the successor takes the claim over and purges…
    writeLesson(rig, "b.md", "fencequark second lesson");
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, {}))).outcome).toBe("ok"); // …then rebuilds
    const published = { ino: statSync(rig.db).ino, chunks: chunksOf(rig.db) };

    holder.resume();
    const r = await holder.result;
    expect(r.code, r.err).toBe(0);
    expect(JSON.parse(r.out.trim()).purged).toBe(false);
    expect(statSync(rig.db).ino).toBe(published.ino); // the successor's store is untouched
    expect(chunksOf(rig.db)).toBe(published.chunks);
    expect(readdirSync(dirname(dirname(rig.db))).filter((e) => e.includes(".purge-"))).toEqual([]); // nothing left in a tombstone
  });

  it("a builder frozen right before linking its finished index, taken over and succeeded by a published one, resumes and does not overwrite it", async () => {
    writeLesson(rig, "a.md", "fencequark first lesson");
    installRecordingHost();
    const holder = startHolder("build", "publish");
    await holder.paused; // its temp index holds lesson a; the claim check just passed
    writeLesson(rig, "b.md", "fencequark second lesson"); // only the successor's index has this
    const old = new Date(Date.now() - 31_000);
    utimesSync(claimPath(rig.db), old, old);
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, {}))).outcome).toBe("ok"); // the successor takes over, builds and publishes
    const published = { ino: statSync(rig.db).ino, chunks: chunksOf(rig.db) };

    holder.resume();
    const r = await holder.result;
    expect(r.code, r.err).toBe(0);
    expect(r.err).not.toContain("install-failed");
    expect(statSync(rig.db).ino).toBe(published.ino);
    expect(chunksOf(rig.db)).toBe(published.chunks); // not backed up over by the former holder's smaller index
    expect(readdirSync(dirname(rig.db)).filter((e) => /\.tmp-/.test(e) && e.endsWith(String(holder.pid)))).toEqual([]); // its own temp is gone
  });
});

describe("B1 (round 5): a former holder frozen between its fence and the index run, or between a temp's look and its move", () => {
  it("a builder frozen after its fence but before `runIndexAtomic` looks at `lessons.db`, succeeded by a published index, resumes: the successor's database is neither indexed in place nor changed", async () => {
    writeLesson(rig, "a.md", "fencequark first lesson");
    installRecordingHost();
    const holder = startHolder("build", "atomic");
    await holder.paused; // it holds the claim, swept, passed its fence and is about to enter the index run
    const old = new Date(Date.now() - 31_000);
    utimesSync(claimPath(rig.db), old, old);
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, {}))).outcome).toBe("ok"); // the successor takes over, builds and publishes
    const published = { ino: statSync(rig.db).ino, bytes: readFileSync(rig.db) };
    writeLesson(rig, "b.md", "fencequark second lesson"); // an in-place index by the resumed holder would add this

    holder.resume();
    const r = await holder.result;
    expect(r.code, r.err).toBe(0);
    const out = JSON.parse(r.out.trim());
    expect(out.outcome).toBe("ok"); // `exists`: the successor's index serves the holder's own search
    expect(out.hits.map((h: { path: string }) => h.path)).toEqual(["a.md"]); // b.md was not indexed by the holder
    expect(statSync(rig.db).ino).toBe(published.ino);
    expect(readFileSync(rig.db).equals(published.bytes)).toBe(true); // not a byte written into the successor's database
    expect(readdirSync(dirname(rig.db)).filter((e) => /\.tmp-|\.swept-/.test(e))).toEqual([]);
  });

  it("a builder frozen between its temp sweep's look and its move, succeeded by a published index and another builder's temp at that name, resumes and leaves both alone", async () => {
    writeLesson(rig, "a.md", "fencequark first lesson");
    installRecordingHost();
    const other = liveChild(); // a live pid: kb's own orphan sweep keeps the temp of a live builder
    children.push({ kill: other.kill } as ChildProcess);
    const temp = `${rig.db}.tmp-${other.pid}`;
    mkdirSync(dirname(rig.db), { recursive: true });
    writeFileSync(temp, "crashed builder");
    const holder = startHolder("build", "sweep");
    await holder.paused; // looked at the temp, claim held, about to move it aside
    const old = new Date(Date.now() - 31_000);
    utimesSync(claimPath(rig.db), old, old);
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, {}))).outcome).toBe("ok"); // the successor sweeps, builds, publishes
    const published = { ino: statSync(rig.db).ino, bytes: readFileSync(rig.db) };
    writeFileSync(temp, "another builder in progress"); // a later builder's temp takes the name

    holder.resume();
    const r = await holder.result;
    expect(r.code, r.err).toBe(0);
    expect(readFileSync(temp, "utf8")).toBe("another builder in progress"); // moved aside and linked back: the file is intact
    expect(statSync(rig.db).ino).toBe(published.ino);
    expect(readFileSync(rig.db).equals(published.bytes)).toBe(true);
    expect(readdirSync(dirname(rig.db)).filter((e) => e.includes(".swept-"))).toEqual([]);
  });
});
