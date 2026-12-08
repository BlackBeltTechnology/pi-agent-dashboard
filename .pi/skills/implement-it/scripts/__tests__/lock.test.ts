import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { PENDING_GRACE_MS } from "../decide.ts";
import { acquireLock, lockFileFor } from "../lock.ts";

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
  it("after a spawn timeout the pending marker blocks a retry until the grace expires", () => {
    const a = acquireLock(file, deps(1));
    if (!a.ok) throw new Error("expected acquire");
    a.markPending();
    alive.delete(1); // dispatcher exited
    expect(acquireLock(file, deps(2))).toMatchObject({ ok: false, code: "dispatch_in_progress" });
    now += PENDING_GRACE_MS + 1;
    expect(acquireLock(file, deps(2)).ok).toBe(true);
  });
  it("a held reclaim guard refuses instead of racing a concurrent reclaimer", () => {
    writeFileSync(file, "99");
    writeFileSync(`${file}.reclaim`, "3");
    expect(acquireLock(file, deps(2))).toMatchObject({ ok: false, code: "dispatch_in_progress" });
    expect(readFileSync(file, "utf8")).toBe("99");
  });
  it("an abandoned reclaim guard (dead holder) is cleared and the stale lock reclaimed", () => {
    writeFileSync(file, "99");
    writeFileSync(`${file}.reclaim`, "98");
    expect(acquireLock(file, deps(2)).ok).toBe(true);
    expect(readFileSync(file, "utf8")).toBe("2");
  });
});
