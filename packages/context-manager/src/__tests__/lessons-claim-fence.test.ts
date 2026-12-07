// A reclaimed lessons claim fences its former owner (review round 3, B2, K6.1): a build or purge that lost its claim
// (it missed its heartbeat and a successor took over) re-checks the claim token immediately before each mutation —
// the publish and every delete step — and stops; its heartbeat touches only a claim file it still owns; a release
// removes only a claim/lock that proves to be its own. In-process interleavings through `node:fs` hooks; the real
// two-process variant is lessons-claim-fence-process.test.ts. See change: context-manager-kernel (task 8.4c–8.4e).
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { claimPath, purgeLessons, releaseLock, searchScope, takeLock, touchOwnedClaim } from "../scopes.js";
import { call, installRecordingHost, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

const hooks = vi.hoisted(() => ({
  onReaddir: undefined as undefined | ((path: string) => void),
  onRm: undefined as undefined | ((path: string) => void),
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
  };
});

vi.setConfig({ testTimeout: 20_000 });
const rig = useLessonsRig();
afterEach(() => {
  hooks.onReaddir = undefined;
  hooks.onRm = undefined;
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

  it("a purge whose claim is taken over before a delete step deletes nothing more and leaves the successor's claim", async () => {
    writeLesson(rig, "a.md", "fencequark lesson");
    installRecordingHost();
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, {}))).outcome).toBe("ok");
    const dir = dirname(rig.db);
    for (const f of ["x1.keep", "x2.keep", "x3.keep"]) writeFileSync(join(dir, f), f);
    let removed = 0;
    hooks.onRm = (path) => {
      if (path.startsWith(dir) && ++removed === 1) successorClaim(rig.db); // frozen between two entries of the delete
    };
    const r = await purgeLessons(rig.root);
    expect(r.purged).toBe(false);
    expect(removed).toBe(1); // exactly the step before the takeover
    expect(readdirSync(dir).filter((e) => e !== basenameOfClaim()).length).toBeGreaterThanOrEqual(3);
    expect(tokenOf(claimPath(rig.db))).toBe("successor");
  });

  it("a purge whose claim is taken over right after its listing deletes nothing at all", async () => {
    writeLesson(rig, "a.md", "fencequark lesson");
    installRecordingHost();
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, {}))).outcome).toBe("ok");
    const dir = dirname(rig.db);
    hooks.onReaddir = (path) => {
      if (path !== dir) return;
      hooks.onReaddir = undefined;
      successorClaim(rig.db);
    };
    const r = await purgeLessons(rig.root);
    expect(r.purged).toBe(false);
    expect(existsSync(rig.db)).toBe(true);
    expect(tokenOf(claimPath(rig.db))).toBe("successor");
  });

  const basenameOfClaim = (): string => claimPath(rig.db).split("/").pop() as string;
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
