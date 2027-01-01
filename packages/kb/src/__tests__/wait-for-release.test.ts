/**
 * The blocking child of `helpers/blocking-query-worker.mjs` must never outlive its test:
 * one leaked per full suite run, each polling 100 times a second for good.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SCRIPT = fileURLToPath(new URL("./helpers/wait-for-release.mjs", import.meta.url));
const PATIENT = { timeout: 10_000, interval: 20 };

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("wait-for-release child", () => {
  let dir: string;
  let file: string;
  let pids: number[];
  const children: ChildProcess[] = [];

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "kb-wait-release-"));
    file = join(dir, "release");
    pids = [];
  });
  afterEach(() => {
    for (const c of children.splice(0)) c.kill("SIGKILL");
    for (const pid of pids) if (alive(pid)) process.kill(pid, "SIGKILL");
    rmSync(dir, { recursive: true, force: true });
  });

  const entered = () => vi.waitFor(() => expect(existsSync(`${file}.entered`)).toBe(true), PATIENT);
  async function start(): Promise<ChildProcess> {
    const child = spawn(process.execPath, [SCRIPT, file], { stdio: "ignore" });
    children.push(child);
    await entered();
    return child;
  }

  it("runs until the release file exists", async () => {
    const child = await start();
    expect(child.exitCode).toBeNull();
    writeFileSync(file, "");
    await vi.waitFor(() => expect(child.exitCode).toBe(0), PATIENT);
  });

  it("ends when the test removed its folder, even if it never saw the release file", async () => {
    const child = await start();
    rmSync(dir, { recursive: true, force: true });
    await vi.waitFor(() => expect(child.exitCode).toBe(0), PATIENT);
  });

  // Windows never re-parents an orphan, so there only the folder check applies.
  it.skipIf(process.platform === "win32")("ends when the process that started it was killed", async () => {
    const parent = spawn(
      process.execPath,
      ["-e", `const c=require("child_process").spawn(process.execPath,${JSON.stringify([SCRIPT, file])},{stdio:"ignore"});console.log(c.pid);setInterval(()=>{},1000)`],
      { stdio: ["ignore", "pipe", "ignore"] },
    );
    children.push(parent);
    const pid = await new Promise<number>((resolve) => parent.stdout!.once("data", (d) => resolve(Number(String(d)))));
    pids.push(pid);
    await entered();
    parent.kill("SIGKILL");
    await vi.waitFor(() => expect(alive(pid)).toBe(false), PATIENT);
  });
});
