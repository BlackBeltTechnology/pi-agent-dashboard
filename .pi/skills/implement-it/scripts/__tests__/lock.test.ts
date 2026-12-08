import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { acquireLock, clearPending, guardFor, lockFileFor, reclaimStale } from "../lock.ts";

let dir: string;
let file: string;
let alive: Set<number>;
let now: number;
const deps = (pid: number) => ({ pid, now: () => now, isAlive: (p: number) => alive.has(p) });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "implement-it-lock-"));
  file = lockFileFor(dir, "/repo/.worktrees/os-c");
  alive = new Set([1, 2, 3]);
  now = 1_000_000;
});

describe("lockFileFor", () => {
  it("keys the lock by canonical cwd, not by change name", () => {
    expect(lockFileFor(dir, "/a")).not.toBe(lockFileFor(dir, "/b"));
    expect(lockFileFor(dir, "/a")).toBe(lockFileFor(dir, "/a"));
  });
});

describe("acquireLock — competing callers", () => {
  it("publishes the holder pid atomically (never an empty lock file)", () => {
    const a = acquireLock(file, deps(1));
    expect(a.ok).toBe(true);
    expect(readFileSync(file, "utf8")).toBe("1");
    expect(readdirSync(dir).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });
  it("a second caller is refused while the first holds the lock", () => {
    expect(acquireLock(file, deps(1)).ok).toBe(true);
    expect(acquireLock(file, deps(2))).toMatchObject({ ok: false, code: "dispatch_in_progress" });
  });
  it("a dead holder's lock is reclaimed", () => {
    writeFileSync(file, "99");
    expect(acquireLock(file, deps(2)).ok).toBe(true);
    expect(readFileSync(file, "utf8")).toBe("2");
  });
  it("release removes only a lock this caller still owns", () => {
    const a = acquireLock(file, deps(1));
    if (!a.ok) throw new Error("expected acquire");
    writeFileSync(file, "3"); // someone else now owns it
    a.release();
    expect(readFileSync(file, "utf8")).toBe("3");
  });
  it("after the send the pending marker blocks retries — even after the dispatcher died — until reconciled", () => {
    const a = acquireLock(file, deps(1));
    if (!a.ok) throw new Error("expected acquire");
    a.markPending();
    alive.delete(1); // dispatcher killed
    now += 365 * 24 * 3600_000;
    expect(acquireLock(file, deps(2))).toMatchObject({ ok: false, code: "dispatch_in_progress" });
    expect(clearPending(file)).toBe(true);
    expect(acquireLock(file, deps(2)).ok).toBe(true);
  });
  it("clearPending never removes a live dispatcher's pid lock", () => {
    expect(acquireLock(file, deps(1)).ok).toBe(true);
    expect(clearPending(file)).toBe(false);
    expect(readFileSync(file, "utf8")).toBe("1");
  });
  it("a live reclaimer's guard refuses instead of racing it", () => {
    writeFileSync(file, "99");
    writeFileSync(guardFor(file, "99"), "3");
    expect(acquireLock(file, deps(2))).toMatchObject({ ok: false, code: "dispatch_in_progress" });
    expect(readFileSync(file, "utf8")).toBe("99");
  });
  it("an abandoned guard is taken over at the next level without deleting it", () => {
    writeFileSync(file, "99");
    writeFileSync(guardFor(file, "99"), "98"); // reclaimer died mid-reclaim
    expect(acquireLock(file, deps(2)).ok).toBe(true);
    expect(readFileSync(file, "utf8")).toBe("2");
    expect(readFileSync(guardFor(file, "99"), "utf8")).toBe("98");
  });
  it("forced interleaving: a live next-level taker blocks a second taker of the same abandoned guard", () => {
    writeFileSync(file, "99");
    writeFileSync(guardFor(file, "99"), "98");
    writeFileSync(guardFor(guardFor(file, "99"), "98"), "3"); // reclaimer 3 holds the takeover guard
    expect(acquireLock(file, deps(2))).toMatchObject({ ok: false, code: "dispatch_in_progress" });
    expect(readFileSync(file, "utf8")).toBe("99");
  });
  it("forced interleaving: a slow reclaimer that observed the old holder never deletes the new owner's lock", () => {
    writeFileSync(file, "99");
    expect(acquireLock(file, deps(2)).ok).toBe(true); // reclaimed and republished as "2"
    expect(reclaimStale(file, "99", deps(3))).toBe("done"); // late reclaimer still holding the stale view
    expect(readFileSync(file, "utf8")).toBe("2");
  });
});
