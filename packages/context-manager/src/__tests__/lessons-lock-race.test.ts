// The takeover lock and the purge hold are one ownership protocol that a losing contender cannot break (review round 2,
// B2, K6.1): (a) two contenders reclaiming the same expired takeover lock — the slower one, interleaved between its
// stat and its removal, neither removes nor replaces the faster one's fresh lock; (b) a contender frozen inside the
// takeover section whose lock was reclaimed does not remove the live claim a faster one created (round 4, B1); (c) a purge
// removes the store in one atomic rename under the claim (round 4, B1: the stepwise deletion could not be made ownership-exact).
// See change: context-manager-kernel (task 8.4c–8.4e).
import { existsSync, mkdirSync, readFileSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { claimPath, purgeLessons, releaseLock, searchScope, takeLock } from "../scopes.js";
import { call, installRecordingHost, liveChild, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

const hooks = vi.hoisted(() => ({
  onStat: undefined as undefined | ((path: string) => void),
  onRm: undefined as undefined | ((path: string) => void),
  onRename: undefined as undefined | ((from: string, to: string) => void),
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
    renameSync: ((from: string, to: string) => {
      hooks.onRename?.(String(from), String(to));
      return real.renameSync(from, to);
    }) as typeof real.renameSync,
  };
});

vi.setConfig({ testTimeout: 20_000 });
const rig = useLessonsRig();
const children: { kill: () => void }[] = [];
afterEach(() => {
  for (const c of children.splice(0)) c.kill();
  hooks.onStat = undefined;
  hooks.onRm = undefined;
  hooks.onRename = undefined;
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

  it("a contender frozen in the takeover section (its lock reclaimed) resumes and does not remove the live claim a faster one created", async () => {
    writeLesson(rig, "a.md", "lockquark lesson");
    installRecordingHost();
    const claim = claimPath(rig.db);
    mkdirSync(dirname(rig.db), { recursive: true });
    writeFileSync(claim, JSON.stringify({ pid: process.pid, hostname: hostname(), startedAt: 1, token: "stale" }));
    const old = new Date(Date.now() - 31_000);
    utimesSync(claim, old, old);
    const faster = liveChild(); // a live builder of another process
    children.push(faster);
    let looks = 0;
    hooks.onStat = (path) => {
      if (path !== claim || ++looks !== 3) return; // looks: the job pick, the claim attempt, then under the takeover lock — it judged the claim stale and is "frozen" here
      hooks.onStat = undefined;
      unlinkSync(claim); // a faster contender took over meanwhile (the lock was reclaimed from the frozen one) and holds a live claim
      writeFileSync(claim, JSON.stringify({ pid: faster.pid, hostname: hostname(), startedAt: Date.now(), token: "faster" }));
    };
    const r = await searchScope("lessons", { query: "lockquark" }, call(rig, {}));
    expect(looks).toBeGreaterThanOrEqual(3);
    expect(r.outcome).toBe("building"); // the frozen one lost: it does not build
    expect(JSON.parse(readFileSync(claim, "utf8")).token).toBe("faster"); // its removal judged the file it really moved, and put it back
  });

  it("a purge removes the store in one atomic step: the claim travels with the directory, and a builder claiming afterwards works in a fresh one", async () => {
    writeLesson(rig, "a.md", "lockquark lesson");
    installRecordingHost();
    expect((await searchScope("lessons", { query: "lockquark" }, call(rig, {}))).outcome).toBe("ok");
    const dir = dirname(rig.db);
    const seen: { from: string; to: string; claimThere: boolean }[] = [];
    hooks.onRename = (from, to) => {
      if (from === dir) seen.push({ from, to, claimThere: existsSync(claimPath(rig.db)) });
    };
    const r = await purgeLessons(rig.root);
    expect(r.purged).toBe(true);
    expect(seen).toHaveLength(1);
    expect(seen[0].claimThere).toBe(true); // renamed under the claim
    expect(seen[0].to).toContain(".purge-"); // a name only the claim holder uses
    expect(existsSync(dir)).toBe(false);
    expect(existsSync(seen[0].to)).toBe(false); // the tombstone is gone too
  });
});
