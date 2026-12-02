import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { decideRestart, isCompleted, scanLiveRuns } from "../_restart-decision.mjs";
import { cleanup, tmpDir } from "./helpers.ts";

afterEach(cleanup);

describe("#E1 decideRestart decision table", () => {
  const combos: Array<[boolean, boolean, boolean, boolean]> = [];
  for (let i = 0; i < 16; i++) combos.push([!!(i & 8), !!(i & 4), !!(i & 2), !!(i & 1)]);

  it.each(combos)("runsStopped=%s piGone=%s completed=%s noLiveRun=%s", (runsStopped, piGone, completed, noLiveRun) => {
    const d = decideRestart({ runsStopped, piGone, completed, noLiveRun, aliveMsSinceCompleted: 60_000 });
    const expected = runsStopped && (piGone || (completed && noLiveRun));
    expect(d.restart).toBe(expected);
    if (expected) expect(d).toEqual({ restart: true, branch: piGone ? "piGone" : "hand-run" });
    else expect(d).toEqual({ restart: false });
  });
});

describe("#E2 exit-grace boundary", () => {
  it.each([
    [59_999, { restart: false }],
    [60_000, { restart: true, branch: "hand-run" }],
    [60_001, { restart: true, branch: "hand-run" }],
  ])("alive %d ms after completion", (alive, expected) => {
    expect(
      decideRestart({ runsStopped: true, piGone: false, completed: true, noLiveRun: true, aliveMsSinceCompleted: alive }),
    ).toEqual(expected);
  });
});

function writeRun(root: string, rel: string, rec: object): void {
  const dir = path.join(root, ".pi/automation/runs", rel);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "run.json"), JSON.stringify(rec));
}

describe("#E3 live-run age boundary", () => {
  const now = 1_800_000_000_000;
  it("a running record 29m59s old is live", () => {
    const root = tmpDir();
    writeRun(root, "p/c", { name: "update-dashboard", status: "running", startedAt: now - 1_799_000 });
    expect(scanLiveRuns(root, now).noLiveRun).toBe(false);
  });
  it("a running record just over 30 min old is stale and ignored", () => {
    const root = tmpDir();
    writeRun(root, "p/c", { name: "update-dashboard", status: "running", startedAt: now - 1_800_001 });
    expect(scanLiveRuns(root, now).noLiveRun).toBe(true);
  });
});

describe("#E4 any automation, nested, appearing after watcher start", () => {
  it("re-scan sees a run created after t0", () => {
    const root = tmpDir();
    fs.mkdirSync(path.join(root, ".pi/automation/runs"), { recursive: true });
    const t0 = Date.now();
    expect(scanLiveRuns(root, t0).noLiveRun).toBe(true);
    const t1 = t0 + 5_000;
    writeRun(root, "2026-12-01-ship-dispatch-00001/2026-12-01-ship-dispatch-00002", {
      name: "ship-dispatch",
      status: "running",
      startedAt: t1,
    });
    expect(scanLiveRuns(root, t1).noLiveRun).toBe(false);
  });
});

describe("#E5 completion requires a fresh results file", () => {
  const flowName = "dashboard:update";
  const setup = (mtimeMs: number) => {
    const root = tmpDir();
    const dir = path.join(root, ".pi/flows/results");
    fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, `${flowName}.json`);
    fs.writeFileSync(f, "{}");
    fs.utimesSync(f, mtimeMs / 1000, mtimeMs / 1000);
    return root;
  };
  const watcherStart = Date.now() - 60_000;

  it("stale mtime → false", () => {
    expect(isCompleted(setup(watcherStart - 1_000), flowName, watcherStart, { reportedAt: "x" })).toBe(false);
  });
  it("fresh mtime → true", () => {
    expect(isCompleted(setup(watcherStart + 1_000), flowName, watcherStart, { reportedAt: "x" })).toBe(true);
  });
  it("fresh file without reportedAt → false", () => {
    expect(isCompleted(setup(watcherStart + 1_000), flowName, watcherStart, {})).toBe(false);
  });
});
