/** Test helper `descendants`: who counts as a child on Windows. See change: fix-windows-ci-runner-kill. */
import { spawn } from "node:child_process";
import { describe, expect, it } from "vitest";
import { descendants, descendantsIn } from "./helpers/mcp-client.js";

const row = (pid: number, ppid: number, created: number, command = "") => ({ pid, ppid, created, command });

describe("descendantsIn", () => {
  it("finds children and grandchildren", () => {
    const table = [row(10, 1, 100), row(11, 10, 101), row(12, 11, 102), row(20, 1, 103)];
    expect(descendantsIn(table, 10).map((p) => p.pid)).toEqual([11, 12]);
  });

  it("ignores an older process whose dead parent had the same, now reused, pid", () => {
    // The CI runner (5) was started by a process 10 that has exited; the launcher got pid 10 later.
    const table = [row(5, 10, 50, "Runner.Listener"), row(6, 5, 51, "Runner.Worker"), row(10, 6, 100, "launcher"), row(11, 10, 101)];
    expect(descendantsIn(table, 10).map((p) => p.pid)).toEqual([11]);
  });

  it("finds nothing below a pid that is not running", () => {
    expect(descendantsIn([row(5, 10, 50)], 10)).toEqual([]);
  });

  it("finds a real child of this process", async () => {
    const child = spawn(process.execPath, ["-e", "setInterval(()=>{},1e6)"], { stdio: "ignore" });
    try {
      await new Promise((r) => child.once("spawn", r));
      expect(descendants(process.pid).map((p) => p.pid)).toContain(child.pid);
    } finally {
      child.kill("SIGKILL");
    }
  });
});
