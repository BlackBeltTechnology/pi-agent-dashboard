// The pass lock of lessons.db (test-plan #X9, K6.1): one OS-held lock (`BEGIN IMMEDIATE` on `lessons.lock`, `node:sqlite`,
// `busy_timeout` 0) with real child processes (helpers/lock-holder.mjs). (a) `tryPassLock(dir)` while a child holds → `"busy"`,
// nothing thrown; (b) after the child's `release` → a lock object; (c) after `SIGKILL` of a holding child and its `exit`
// event → a lock object on the first try; (d) a second `tryPassLock(dir)` of this process while the first is held → `"busy"`;
// (e) `release()` twice does not throw and a child's `BEGIN IMMEDIATE` succeeds after the first; (f) a `release()` whose
// `ROLLBACK` throws (stubbed) still closes the connection; (g) `dir` a regular file → an error that is not the busy result;
// (h) 20 rounds of two children racing on an absent lock file → exactly one `held` and one `busy` per round; (i) `sleep(ms,
// signal)` 50 times with one never-aborted signal leaves no abort listener on it. `lessons.lock` exists with one inode after
// (a)–(f). Exemplar: packages/kb/src/__tests__/index-atomicity.test.ts. CI runs this file on Linux; macOS once (measurements.md).
// See change: context-manager-kernel (task 13.1).
import { getEventListeners } from "node:events";
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type PassLock, sleep, tryPassLock } from "../lessons-lock.js";
import { childLock, killLockHolders, startLockHolder } from "./helpers/lock-holder-rig.js";

vi.setConfig({ testTimeout: 30_000 });

let dir: string;
const lockFile = () => join(dir, "lessons.lock");
const held: PassLock[] = [];
const take = (): PassLock => {
  const l = tryPassLock(dir);
  expect(l).not.toBe("busy");
  held.push(l as PassLock);
  return l as PassLock;
};
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cm-lock-"));
});
afterEach(async () => {
  vi.restoreAllMocks();
  for (const l of held.splice(0)) l.release();
  await killLockHolders();
  rmSync(dir, { recursive: true, force: true });
});

describe("X9: the pass lock", () => {
  it("(a)(b)(c)(d)(e)(f): busy while held, free after release or SIGKILL, one inode throughout", async () => {
    const holder = startLockHolder(dir);
    expect(await holder.outcome).toBe("held");
    const ino = statSync(lockFile()).ino;
    expect(statSync(lockFile()).size).toBe(0); // never written

    expect(tryPassLock(dir)).toBe("busy"); // (a)
    expect(statSync(lockFile()).ino).toBe(ino);

    await holder.release(); // (b)
    await holder.exited;
    const first = take();
    expect(first).not.toBe("busy");
    expect(tryPassLock(dir)).toBe("busy"); // (d) a second take in this process while held
    expect(await childLock(dir)).toBe("busy"); // …and by a foreign process
    first.release();

    const doomed = startLockHolder(dir); // (c)
    expect(await doomed.outcome).toBe("held");
    expect(tryPassLock(dir)).toBe("busy");
    await doomed.kill(); // the `exit` event is in
    const afterKill = tryPassLock(dir);
    expect(afterKill).not.toBe("busy"); // the first try after the holder died
    (afterKill as PassLock).release();

    const l = take(); // (e)
    l.release();
    expect(await childLock(dir)).toBe("held"); // free after the first release
    expect(() => l.release()).not.toThrow(); // a second release is a no-op
    expect(await childLock(dir)).toBe("held");

    // (f) the ROLLBACK throws: the connection is closed all the same
    const real = DatabaseSync.prototype.exec;
    vi.spyOn(DatabaseSync.prototype, "exec").mockImplementation(function (this: DatabaseSync, sql: string) {
      if (sql === "ROLLBACK") throw new Error("stubbed rollback failure");
      return real.call(this, sql);
    });
    const broken = take();
    expect(() => broken.release()).toThrow("stubbed rollback failure");
    vi.restoreAllMocks();
    expect(() => broken.release()).not.toThrow();
    expect(await childLock(dir)).toBe("held");

    expect(statSync(lockFile()).ino).toBe(ino); // the same file through (a)–(f)
  });

  it("(g) `dir` is a regular file: an error that is not the busy result", () => {
    const file = join(dir, "not-a-dir");
    writeFileSync(file, "x");
    let thrown: unknown;
    let result: unknown;
    try {
      result = tryPassLock(file);
    } catch (e) {
      thrown = e;
    }
    expect(result).toBeUndefined();
    expect(thrown).toBeInstanceOf(Error);
  });

  it("(h) 20 rounds of two children racing on an absent lock file: one `held`, one `busy` per round", async () => {
    for (let round = 0; round < 20; round++) {
      const roundDir = join(dir, `r${round}`); // the lock file does not exist yet
      const a = startLockHolder(roundDir, { gate: true });
      const b = startLockHolder(roundDir, { gate: true });
      a.go();
      b.go();
      const outcomes = (await Promise.all([a.outcome, b.outcome])).sort();
      expect(outcomes, `round ${round}`).toEqual(["busy", "held"]);
      await Promise.all([a.release(), b.release()]);
      await Promise.all([a.exited, b.exited]);
    }
  });

  it("(i) `sleep(ms, signal)` 50 times with one never-aborted signal leaves no abort listener", async () => {
    const ctl = new AbortController();
    for (let i = 0; i < 50; i++) await sleep(1, ctl.signal);
    expect(getEventListeners(ctl.signal, "abort")).toHaveLength(0);
    // and the aborted path: it resolves early and removes its listener too
    const pending = sleep(60_000, ctl.signal);
    expect(getEventListeners(ctl.signal, "abort")).toHaveLength(1);
    ctl.abort();
    await pending;
    expect(getEventListeners(ctl.signal, "abort")).toHaveLength(0);
  });
});
