// A reclaimed lessons claim fences its former owner (review round 3, B2, K6.1): a build or purge that lost its claim
// (it missed its heartbeat and a successor took over) re-checks the claim token immediately before each mutation —
// the publish and every delete step — and stops; its heartbeat touches only a claim file it still owns; a release
// removes only a claim/lock that proves to be its own. In-process interleavings through `node:fs` hooks; the real
// two-process variant is lessons-claim-fence-process.test.ts. See change: context-manager-kernel (task 8.4c–8.4e).
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { basename, dirname, join } from "node:path";
import { queryWorkerHost, SqliteFtsStore } from "@blackbelt-technology/pi-dashboard-kb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { claimPath, purgeLessons, releaseLock, searchScope, takeLock, touchOwnedClaim } from "../scopes.js";
import { call, installRecordingHost, liveChild, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

const hooks = vi.hoisted(() => ({
  onReaddir: undefined as undefined | ((path: string) => void),
  onRm: undefined as undefined | ((path: string) => void),
  /** Called BEFORE a `renameSync`: the holder has passed its ownership check and is about to act (a freeze point). */
  onRename: undefined as undefined | ((from: string, to: string) => void),
  /** Called BEFORE a `linkSync`: the builder is about to publish its finished index. */
  onLink: undefined as undefined | ((from: string, to: string) => void),
}));
vi.mock("node:fs", async (orig) => {
  const real = await orig<typeof import("node:fs")>();
  return {
    ...real,
    readdirSync: ((path: string, ...rest: unknown[]) => {
      const out = (real.readdirSync as (...a: unknown[]) => unknown)(path, ...rest);
      hooks.onReaddir?.(String(path)); // after the caller's listing: the holder is about to act on it
      return out;
    }) as typeof real.readdirSync,
    rmSync: ((path: string, ...rest: unknown[]) => {
      const out = (real.rmSync as (...a: unknown[]) => unknown)(path, ...rest);
      hooks.onRm?.(String(path));
      return out;
    }) as typeof real.rmSync,
    linkSync: ((from: string, to: string) => {
      hooks.onLink?.(String(from), String(to));
      return real.linkSync(from, to);
    }) as typeof real.linkSync,
    renameSync: ((from: string, to: string) => {
      hooks.onRename?.(String(from), String(to));
      return real.renameSync(from, to);
    }) as typeof real.renameSync,
  };
});

vi.setConfig({ testTimeout: 20_000 });
const rig = useLessonsRig();
afterEach(() => {
  hooks.onReaddir = undefined;
  hooks.onRm = undefined;
  hooks.onRename = undefined;
  hooks.onLink = undefined;
});

/** A successor took the claim over: another token, a live pid, fresh. */
function successorClaim(db: string): string {
  const path = claimPath(db);
  try {
    unlinkSync(path);
  } catch {}
  writeFileSync(path, JSON.stringify({ pid: process.pid, hostname: hostname(), startedAt: Date.now(), token: "successor" }));
  return path;
}
const tokenOf = (path: string): string => JSON.parse(readFileSync(path, "utf8")).token;

describe("B2: a holder that lost its claim is fenced", () => {
  it("a build whose claim is taken over before the publish installs nothing and leaves the successor's claim alone", async () => {
    writeLesson(rig, "a.md", "fencequark lesson");
    installRecordingHost();
    const dir = dirname(rig.db);
    const successorTemp = join(dir, `${basename(rig.db)}.tmp-424242`); // the successor's build in progress (another pid)
    mkdirSync(dir, { recursive: true });
    writeFileSync(successorTemp, "partial");
    hooks.onReaddir = (path) => {
      if (path !== dir) return;
      hooks.onReaddir = undefined; // the holder just swept the store directory: it is "frozen" here while the successor takes over
      successorClaim(rig.db);
    };
    const r = await searchScope("lessons", { query: "fencequark" }, call(rig, {}));
    expect(r.outcome).toBe("building"); // a successor builds: this one publishes nothing
    expect(existsSync(rig.db)).toBe(false); // never installed over the successor's store
    expect(tokenOf(claimPath(rig.db))).toBe("successor"); // and its release did not remove the successor's claim
    expect(existsSync(successorTemp)).toBe(true); // nor did its sweep remove the successor's temp
    expect(rig.warn.mock.calls.some((c) => String(c[0]).includes("install-failed"))).toBe(false);
  });

  it("a superseded builder's release never moves the successor's claim aside, not even for an instant", async () => {
    writeLesson(rig, "a.md", "fencequark lesson");
    installRecordingHost();
    hooks.onReaddir = (path) => {
      if (path !== dirname(rig.db)) return;
      hooks.onReaddir = undefined;
      successorClaim(rig.db);
    };
    const moved: string[] = [];
    hooks.onRename = (from) => {
      if (from === claimPath(rig.db)) moved.push(from);
    };
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, {}))).outcome).toBe("building");
    expect(moved).toEqual([]); // the look comes first: a claim that is not ours is not touched
    expect(tokenOf(claimPath(rig.db))).toBe("successor");
  });

  it("an index published by another process while this one builds is not overwritten (no backup into an existing database)", async () => {
    writeLesson(rig, "a.md", "fencequark lesson");
    installRecordingHost();
    const dir = dirname(rig.db);
    hooks.onLink = (_from, to) => {
      if (to !== rig.db) return;
      hooks.onLink = undefined;
      const other = new SqliteFtsStore(rig.db, { busyTimeoutMs: 0 }); // another process published an (empty) index meanwhile
      other.init();
      other.close();
    };
    const r = await searchScope("lessons", { query: "fencequark" }, call(rig, {}));
    expect(r.hits).toEqual([]); // the published (empty) index is what is served: it was not backed up over
    const check = new SqliteFtsStore(rig.db, { busyTimeoutMs: 0 });
    check.init();
    expect(check.counts().chunks).toBe(0);
    check.close();
    expect(rig.warn.mock.calls.some((c) => String(c[0]).includes("install-failed"))).toBe(false);
    expect(readdirSync(dir).filter((e) => e.includes(".tmp-"))).toEqual([]);
  });

  it("a build whose claim is taken over after its walk, at the publish, installs nothing", async () => {
    writeLesson(rig, "a.md", "fencequark lesson");
    installRecordingHost();
    const dir = dirname(rig.db);
    let listings = 0;
    hooks.onReaddir = (path) => {
      if (path === dir && ++listings === 2) successorClaim(rig.db); // 1st: the holder's sweep; 2nd: the index run's own start — the claim then changes under the running build
    };
    const r = await searchScope("lessons", { query: "fencequark" }, call(rig, {}));
    expect(listings).toBeGreaterThanOrEqual(2);
    expect(r.outcome).toBe("building");
    expect(existsSync(rig.db)).toBe(false); // the publish step refused: nothing linked, renamed or copied into place
    expect(tokenOf(claimPath(rig.db))).toBe("successor");
  });

  it("a purge whose claim is taken over after its ownership check, right before its rename: the store goes back whole and the successor's claim stays", async () => {
    writeLesson(rig, "a.md", "fencequark lesson");
    installRecordingHost();
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, {}))).outcome).toBe("ok");
    const dir = dirname(rig.db);
    for (const f of ["x1.keep", "x2.keep", "x3.keep"]) writeFileSync(join(dir, f), f);
    const ino = statSync(rig.db).ino;
    const renames: string[][] = [];
    hooks.onRename = (from, to) => {
      renames.push([from, to]);
      if (from === dir) successorClaim(rig.db); // frozen after the fence passed, right before the destructive call
    };
    const r = await purgeLessons(rig.root);
    expect(r.purged).toBe(false);
    expect(renames.filter(([from]) => from === dir).length).toBe(1); // the rename to the tombstone…
    expect(renames.filter(([, to]) => to === dir).length).toBe(1); // …and back
    expect(statSync(rig.db).ino).toBe(ino);
    expect(["x1.keep", "x2.keep", "x3.keep"].every((f) => existsSync(join(dir, f)))).toBe(true); // nothing deleted
    expect(tokenOf(claimPath(rig.db))).toBe("successor");
    expect(readdirSync(dirname(dir)).filter((e) => e.includes(".purge-"))).toEqual([]);
  });

  it("a purge whose claim is taken over before its ownership check stops there: nothing is renamed, nothing deleted", async () => {
    writeLesson(rig, "a.md", "fencequark lesson");
    const host = installRecordingHost();
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, {}))).outcome).toBe("ok");
    const dir = dirname(rig.db);
    host.onCall = (what) => {
      if (what === "closeDb") successorClaim(rig.db); // while the purge awaits the worker's close
    };
    const renamed: string[] = [];
    hooks.onRename = (from) => renamed.push(from);
    const r = await purgeLessons(rig.root);
    expect(r.purged).toBe(false);
    expect(renamed.includes(dir)).toBe(false);
    expect(existsSync(rig.db)).toBe(true);
    expect(tokenOf(claimPath(rig.db))).toBe("successor");
  });

  it("a purge that proves not to own the store while a builder created a new one meanwhile puts every file back by link and never overwrites the newer generation (round 5 B1)", async () => {
    writeLesson(rig, "a.md", "fencequark lesson");
    installRecordingHost();
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, {}))).outcome).toBe("ok");
    const dir = dirname(rig.db);
    writeFileSync(join(dir, "x1.keep"), "x1");
    const ino = statSync(rig.db).ino;
    hooks.onRename = (from, to) => {
      if (from === dir) successorClaim(rig.db); // taken over after the ownership look, right before the move
      if (to === dir) {
        // the store is aside: a builder creates the new generation at `dir` before the old one can go back by rename
        mkdirSync(dir, { recursive: true });
        writeFileSync(claimPath(rig.db), JSON.stringify({ pid: process.pid, hostname: hostname(), startedAt: Date.now(), token: "newer" }));
      }
    };
    const r = await purgeLessons(rig.root);
    expect(r.purged).toBe(false);
    expect(statSync(rig.db).ino).toBe(ino); // the displaced store's index is back at its name, the same inode
    expect(readFileSync(join(dir, "x1.keep"), "utf8")).toBe("x1");
    expect(tokenOf(claimPath(rig.db))).toBe("newer"); // the newer generation's file wins the name
    const tombs = readdirSync(dirname(dir)).filter((e) => e.includes(".purge-")); // round 6 B1: a displaced entry is kept, never dropped
    expect(tombs).toHaveLength(1);
    expect(readdirSync(join(dirname(dir), tombs[0]))).toEqual([basename(claimPath(rig.db))]); // only the displaced successor's claim stays, token-named
  });

  it("a foreign temp swapped for another file between the sweep's look and its move is put back, not deleted (round 5 B1)", async () => {
    writeLesson(rig, "a.md", "fencequark lesson");
    installRecordingHost();
    const dir = dirname(rig.db);
    const live = liveChild(); // a live pid: kb's own orphan-temp sweep leaves a live builder's temp alone
    const temp = join(dir, `${basename(rig.db)}.tmp-${live.pid}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(temp, "old crashed builder");
    hooks.onRename = (from) => {
      if (from !== temp) return;
      hooks.onRename = undefined;
      unlinkSync(temp); // another generation's temp takes the name after the sweep looked at the old one
      writeFileSync(temp, "successor build in progress");
    };
    try {
      expect((await searchScope("lessons", { query: "fencequark" }, call(rig, {}))).outcome).toBe("ok");
      expect(readFileSync(temp, "utf8")).toBe("successor build in progress");
    } finally {
      live.kill();
    }
  });

  it("the bounded consequence of a displaced store: the next search rebuilds and serves correct hits; the displaced copy is untouched (round 5 B1)", async () => {
    writeLesson(rig, "a.md", "fencequark lesson");
    installRecordingHost();
    const owner = {};
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, owner))).outcome).toBe("ok");
    const dir = dirname(rig.db);
    const stranded = `${dir}.purge-stranded`;
    const bytes = readFileSync(rig.db);
    renameSync(dir, stranded); // the residual loss: a store left in a tombstone nobody restores
    await queryWorkerHost().closeDb(rig.db); // the worker's handle on the displaced inode goes (idle exit / another process): until then it serves that earlier snapshot
    writeLesson(rig, "b.md", "fencequark second lesson");
    const r = await searchScope("lessons", { query: "fencequark" }, call(rig, owner));
    expect(r.outcome).toBe("ok");
    expect(r.hits.map((h) => h.path).sort()).toEqual(["a.md", "b.md"]); // rebuilt from the sources, correct
    expect(readFileSync(join(stranded, basename(rig.db))).equals(bytes)).toBe(true); // nothing was published into the displaced copy
    expect(existsSync(claimPath(rig.db))).toBe(false);
  });

});

describe("B2: the heartbeat and the release act only on a claim they own", () => {
  const claimFile = (token: string): string => {
    const dir = join(rig.root, "beat");
    mkdirSync(dir, { recursive: true });
    const path = join(dir, "x.build-claim");
    writeFileSync(path, JSON.stringify({ pid: process.pid, hostname: hostname(), startedAt: 1, token }));
    const old = new Date(Date.now() - 20_000);
    utimesSync(path, old, old);
    return path;
  };

  it("touches a claim carrying its token", () => {
    const path = claimFile("mine");
    const before = statSync(path).mtimeMs;
    expect(touchOwnedClaim(path, "mine")).toBe(true);
    expect(statSync(path).mtimeMs).toBeGreaterThan(before + 10_000);
  });

  it("never touches a successor's claim (another token) and reports the loss; a missing claim is a loss", () => {
    const path = claimFile("successor");
    const before = statSync(path).mtimeMs;
    expect(touchOwnedClaim(path, "mine")).toBe(false);
    expect(statSync(path).mtimeMs).toBe(before);
    unlinkSync(path);
    expect(touchOwnedClaim(path, "mine")).toBe(false);
  });

  it("a release of a lock that proves foreign puts the very same file back (same inode, content) and leaves no stray file", () => {
    const lock = join(rig.root, "z.takeover");
    const theirs = takeLock(lock) as string;
    const ino = statSync(lock).ino;
    releaseLock(lock, "not-mine");
    expect(statSync(lock).ino).toBe(ino);
    expect(readFileSync(lock, "utf8")).toBe(theirs);
    expect(readdirSync(rig.root).filter((e) => e.startsWith("z.takeover."))).toEqual([]);
    releaseLock(lock, theirs);
    expect(existsSync(lock)).toBe(false);
  });
});
