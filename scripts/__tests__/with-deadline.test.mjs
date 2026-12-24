// Deadline wrapper for the Windows pool job. See change: fix-ci-hang-and-e95.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("../test-selection/with-deadline.mjs", import.meta.url));

function run(minutes, code) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, String(minutes), process.execPath, "-e", code]);
    let out = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { out += d; });
    child.on("close", (status) => resolve({ status, out }));
  });
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

// Starts a grandchild that never ends and prints its pid.
const GRANDCHILD = `const c=require("node:child_process").spawn(process.execPath,["-e","setInterval(()=>{},1e6)"],{stdio:"inherit"});console.log("grandchild="+c.pid);`;

describe("with-deadline", () => {
  it("passes output and the exit code through", async () => {
    const r = await run(1, `console.log("hello");process.exit(3)`);
    expect(r.status).toBe(3);
    expect(r.out).toMatch(/^hello\n/);
    expect(r.out).toMatch(/\[with-deadline\] lowest free memory: \d+ of \d+ MB, \d+ s after the start\n$/);
  });

  it("past the deadline: lists the processes, kills the whole tree and fails", async () => {
    const r = await run(0.05, `${GRANDCHILD}setInterval(()=>{},1e6)`);
    const pid = Number(/grandchild=(\d+)/.exec(r.out)?.[1]);
    expect(r.status).toBe(124);
    expect(r.out).toContain("still running after 0.05 min");
    expect(r.out.split("Processes at the deadline")[1]).toContain(String(pid));
    await expect.poll(() => alive(pid), { timeout: 10_000 }).toBe(false);
  }, 60_000);

  it("a leftover process holding the output open does not keep the step alive", async () => {
    const r = await run(1, `${GRANDCHILD}c.unref();setTimeout(()=>process.exit(0),200)`);
    process.kill(Number(/grandchild=(\d+)/.exec(r.out)?.[1]));
    expect(r.status).toBe(0);
  }, 30_000);

  it("rejects a missing command or a bad limit", async () => {
    const bad = await run("soon", "");
    expect(bad.status).toBe(2);
  });
});
