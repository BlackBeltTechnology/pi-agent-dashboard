// Staleness sidecar write serialization: O_EXCL lock `{pid, at}`, heartbeat, dead/stale break, atomic rename.
// See change: redesign-kb-folder-page-and-stale-resolver (test-plan #P5, #X7).
/** @structural-pin detector false positive: the `helpers/staleness-writer.ts` literal is a child-process helper this test spawns by path; it never reads or asserts on source text (it reads only the lock and staleness files it created). */
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ackTargets } from "../dox-triage.js";
import { acquireStalenessLock, readStaleness, StalenessLockTimeoutError, withStalenessLock } from "../staleness.js";

const WRITER = fileURLToPath(new URL("./helpers/staleness-writer.ts", import.meta.url));

let cwd: string;
let sidecar: string;
const lockFile = () => `${sidecar}.lock`;

beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), "staleness-lock-"));
  sidecar = join(cwd, ".pi", "dashboard", "kb", "dox-staleness.json");
  mkdirSync(join(cwd, ".pi", "dashboard", "kb"), { recursive: true });
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

const exited = (child: ChildProcess) =>
  new Promise<number | null>((resolve) => {
    child.on("exit", (code) => resolve(code));
  });

/** A pid that is certainly dead: a child that already exited. */
async function deadPid(): Promise<number> {
  const child = spawn(process.execPath, ["-e", ""]);
  await exited(child);
  return child.pid as number;
}

describe("staleness lock (P5): concurrent writers", () => {
  it("keeps all 20 records from 10 ack phases + 10 extension-style writers", async () => {
    const jobs: ChildProcess[] = [];
    for (let i = 0; i < 20; i++) {
      const target = `t${i}.ts`;
      writeFileSync(join(cwd, target), `export const n = ${i};\n`);
      jobs.push(spawn(process.execPath, ["--import", "tsx", WRITER, i % 2 ? "ext" : "ack", cwd, target], { stdio: "inherit" }));
    }
    const codes = await Promise.all(jobs.map(exited));
    expect(codes).toEqual(Array(20).fill(0));

    expect(() => JSON.parse(readFileSync(sidecar, "utf8"))).not.toThrow();
    expect(Object.keys(readStaleness(sidecar)).sort()).toEqual(Array.from({ length: 20 }, (_, i) => `t${i}.ts`).sort());
    expect(existsSync(lockFile())).toBe(false);
    expect(readdirSync(join(cwd, ".pi", "dashboard", "kb")).filter((f) => f.includes(".tmp-"))).toEqual([]);
  }, 60_000);
});

describe("staleness lock (X7): dead or hung holders", () => {
  it("breaks a lock whose pid is dead and writes the ack", async () => {
    writeFileSync(join(cwd, "a.ts"), "x\n");
    writeFileSync(lockFile(), JSON.stringify({ pid: await deadPid(), at: Date.now() }));

    expect(ackTargets({ cwd, targets: ["a.ts"], stalenessFile: sidecar, lock: { waitMs: 500 } })).toBe(1);

    expect(readStaleness(sidecar)["a.ts"]).toBeDefined();
    expect(existsSync(lockFile())).toBe(false);
  });

  it("breaks a lock of a live pid whose `at` is older than 30 s", () => {
    writeFileSync(join(cwd, "a.ts"), "x\n");
    writeFileSync(lockFile(), JSON.stringify({ pid: process.pid, at: Date.now() - 31_000 }));
    expect(ackTargets({ cwd, targets: ["a.ts"], stalenessFile: sidecar, lock: { waitMs: 500 } })).toBe(1);
  });

  it("does not break a live pid's lock that is 29 s old; the waiter times out", () => {
    const held = JSON.stringify({ pid: process.pid, at: Date.now() - 29_000 });
    writeFileSync(lockFile(), held);
    expect(() => withStalenessLock(sidecar, () => 1, { waitMs: 150 })).toThrow(StalenessLockTimeoutError);
    expect(readFileSync(lockFile(), "utf8")).toBe(held);
  });

  it("waits out a half-written lock instead of treating it as dead", () => {
    writeFileSync(lockFile(), "");
    expect(() => withStalenessLock(sidecar, () => 1, { waitMs: 150 })).toThrow(StalenessLockTimeoutError);
    expect(existsSync(lockFile())).toBe(true);
  });
});

describe("staleness lock: holder", () => {
  it("records {pid, at}, refreshes `at` while held across awaits, and removes the lock on release", async () => {
    const release = acquireStalenessLock(sidecar, { heartbeatMs: 40 });
    const first = JSON.parse(readFileSync(lockFile(), "utf8")) as { pid: number; at: number };
    expect(first.pid).toBe(process.pid);
    await new Promise((r) => setTimeout(r, 200));
    expect((JSON.parse(readFileSync(lockFile(), "utf8")) as { at: number }).at).toBeGreaterThan(first.at);
    release();
    expect(existsSync(lockFile())).toBe(false);
  });

  it("a release after the lock was broken and re-taken leaves the new holder's lock alone", () => {
    const release = acquireStalenessLock(sidecar);
    rmSync(lockFile());
    writeFileSync(lockFile(), JSON.stringify({ pid: process.pid, at: Date.now(), token: "someone-else" }));
    release();
    expect(existsSync(lockFile())).toBe(true);
  });
});
