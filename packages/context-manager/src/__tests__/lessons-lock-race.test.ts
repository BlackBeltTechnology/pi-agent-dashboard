// The takeover lock and the purge hold are one ownership protocol that a losing contender cannot break (review round 2,
// B2, K6.1): (a) two contenders reclaiming the same expired takeover lock — the slower one, interleaved between its
// stat and its unlink, neither unlinks nor replaces the faster one's fresh lock; (b) a purge keeps the build claim
// at every step of the deletion (an exclusive create by a builder fails after each removal), and removes it last.
// See change: context-manager-kernel (task 8.4c–8.4e).
import { existsSync, openSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { claimPath, purgeLessons, releaseLock, searchScope, takeLock } from "../scopes.js";
import { call, installRecordingHost, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

const hooks = vi.hoisted(() => ({
  onStat: undefined as undefined | ((path: string) => void),
  onRm: undefined as undefined | ((path: string) => void),
}));
vi.mock("node:fs", async (orig) => {
  const real = await orig<typeof import("node:fs")>();
  return {
    ...real,
    statSync: ((path: string, ...rest: unknown[]) => {
      const out = (real.statSync as (...a: unknown[]) => unknown)(path, ...rest);
      hooks.onStat?.(String(path)); // after the caller's observation: the interleaving point between its stat and its next step
      return out;
    }) as typeof real.statSync,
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
  hooks.onStat = undefined;
  hooks.onRm = undefined;
});

describe("B2: a losing contender cannot break the ownership", () => {
  it("a slower contender interleaved between its stat and its unlink of an expired takeover lock leaves the faster one's fresh lock alone", () => {
    const lock = join(rig.root, "x.takeover");
    writeFileSync(lock, "crashed");
    const old = new Date(Date.now() - 31_000);
    utimesSync(lock, old, old);
    let faster: string | null = null;
    hooks.onStat = (path) => {
      if (path !== lock) return;
      hooks.onStat = undefined; // the slower contender has just seen the expired lock; the faster one runs now and keeps its lock
      faster = takeLock(lock);
    };
    const slower = takeLock(lock);
    expect(faster).not.toBeNull();
    expect(slower).toBeNull();
    expect(readFileSync(lock, "utf8")).toBe(faster); // not unlinked, not replaced
    releaseLock(lock, faster as unknown as string);
    expect(existsSync(lock)).toBe(false);
    const again = takeLock(lock); // free again
    expect(again).not.toBeNull();
    releaseLock(lock, again as string);
  });

  it("only the token's owner releases a lock", () => {
    const lock = join(rig.root, "y.takeover");
    const mine = takeLock(lock) as string;
    releaseLock(lock, "someone-else");
    expect(existsSync(lock)).toBe(true);
    releaseLock(lock, mine);
    expect(existsSync(lock)).toBe(false);
  });

  it("a purge keeps the build claim through the whole deletion: a builder's exclusive create fails after every removal, and the claim goes last", async () => {
    writeLesson(rig, "a.md", "lockquark lesson");
    installRecordingHost();
    expect((await searchScope("lessons", { query: "lockquark" }, call(rig, {}))).outcome).toBe("ok");
    const claim = claimPath(rig.db);
    const seen: { path: string; claimThere: boolean; builderWon: boolean }[] = [];
    hooks.onRm = (path) => {
      let builderWon = false;
      if (existsSync(claim)) seen.push({ path, claimThere: true, builderWon });
      else {
        try {
          openSync(claim, "wx");
          builderWon = true;
        } catch {}
        seen.push({ path, claimThere: false, builderWon });
      }
    };
    const r = await purgeLessons(rig.root);
    expect(r.purged).toBe(true);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((s) => s.claimThere)).toBe(true); // every deletion step ran under the claim
    expect(existsSync(dirname(rig.db))).toBe(false);
  });
});
