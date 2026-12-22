/**
 * Run-store tests: result capture, auto-archive empty, retention prune, and the
 * async write-behind / lock / semaphore behaviour.
 * See change: add-automation-plugin, fix-automation-run-store-eventloop-block.
 */

import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  countFindings,
  drainRunStore,
  finishParentRun,
  finishParentRunIfRunning,
  finishRun,
  finishRunIfRunning,
  isSafeRunId,
  listRunIds,
  listRuns,
  listStaleRunningRuns,
  makeRunId,
  pruneRuns,
  readChildRuns,
  readRun,
  readRunDir,
  resolveRunDir,
  setRunStoreWarn,
  setSessionId,
  startChildRun,
  startParentRun,
  startRun,
  whenSettled,
  withRunLock,
} from "../server/run-store.js";
import { seedFamilies } from "./helpers/run-store-fixtures.js";

let base: string;
beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), "auto-runs-"));
});
afterEach(async () => {
  await drainRunStore();
  setRunStoreWarn(undefined);
  vi.restoreAllMocks();
  vi.useRealTimers();
  fs.rmSync(base, { recursive: true, force: true });
});

describe("run-store", () => {
  it("starts a running record then captures result.md on finish", async () => {
    const rec = startRun(base, "nightly", { runId: "2026-06-19-nightly", sessionId: "sess1" });
    expect(rec.status).toBe("running");
    expect(rec.sessionId).toBe("sess1");

    const done = await finishRun(base, "2026-06-19-nightly", { status: "done", result: "Found 2 bugs" });
    expect(done?.status).toBe("done");
    expect(done?.archived).toBeUndefined();
    const md = fs.readFileSync(path.join(rec.dir, "result.md"), "utf-8");
    expect(md).toContain("Found 2 bugs");
  });

  it("auto-archives a run with empty findings", async () => {
    startRun(base, "nightly", { runId: "2026-06-19-nightly" });
    const done = await finishRun(base, "2026-06-19-nightly", { status: "done", result: "   " });
    expect(done?.archived).toBe(true);
    expect(done?.findings).toBe(0);
  });

  it("counts top-level bullet lines as findings on finish", async () => {
    startRun(base, "nightly", { runId: "2026-06-19-nightly" });
    const done = await finishRun(base, "2026-06-19-nightly", {
      status: "done",
      result: "Summary\n- bug one\n- bug two\n  - nested (ignored)\n* bug three",
    });
    expect(done?.findings).toBe(3);
    expect(done?.archived).toBeUndefined();
  });

  it("countFindings: top-level bullets only, 0 when empty", () => {
    expect(countFindings("")).toBe(0);
    expect(countFindings("- a\n* b\n   - nested\nprose")).toBe(2);
  });

  it("records an error status + message", async () => {
    startRun(base, "nightly", { runId: "2026-06-19-nightly" });
    const rec = await finishRun(base, "2026-06-19-nightly", { status: "error", error: "role @gone unresolved" });
    expect(rec?.status).toBe("error");
    expect(rec?.error).toContain("@gone");
  });

  it("prunes oldest-first beyond retention (101st run trims to 100)", async () => {
    const retention = 100;
    let oldestId = "";
    for (let i = 0; i < 100; i++) {
      const d = new Date(2026, 0, 1 + i);
      const runId = makeRunId("nightly", d);
      if (i === 0) oldestId = runId;
      startRun(base, "nightly", { runId, at: d });
      await finishRun(base, runId, { status: "done", result: `run ${i}`, retention, at: d });
    }
    await drainRunStore();
    expect(await listRuns(base, "nightly")).toHaveLength(100);

    // 101st run
    const d101 = new Date(2026, 5, 1);
    const runId = makeRunId("nightly", d101);
    startRun(base, "nightly", { runId, at: d101 });
    await finishRun(base, runId, { status: "done", result: "run 100", retention, at: d101 });
    await drainRunStore();

    const after = await listRuns(base, "nightly");
    expect(after).toHaveLength(100);
    // oldest (Jan 1) pruned; newest (Jun 1) retained
    expect(after[after.length - 1]!.runId).toBe(runId);
    expect(after.find((r) => r.runId === oldestId)).toBeUndefined();
  });

  it("scopes retention per automation", async () => {
    startRun(base, "a", { runId: "2026-01-01-a", at: new Date(2026, 0, 1) });
    await finishRun(base, "2026-01-01-a", { status: "done", result: "x" });
    startRun(base, "b", { runId: "2026-01-01-b", at: new Date(2026, 0, 1) });
    await finishRun(base, "2026-01-01-b", { status: "done", result: "y" });
    expect(await pruneRuns(base, "a", 100)).toBe(0);
    expect((await listRuns(base)).length).toBe(2);
  });
});

// See change: add-automation-concurrent-spawn.
describe("run-store — parent/child layout", () => {
  it("E16: writes a parent record with 3 child records carrying their own fields", async () => {
    const parent = startParentRun(base, "nightly");
    const labels = ["flows.run:a", "core.skill:b", "flows.run:c"];
    const childIds = labels.map((label, i) =>
      startChildRun(base, parent.runId, "nightly", { sessionId: `sess-${i}`, actionLabel: label }).runId,
    );
    await drainRunStore();
    const reloaded = (await listRuns(base, "nightly")).find((r) => r.runId === parent.runId)!;
    expect(reloaded.children).toHaveLength(3);
    const kids = await readChildRuns(base, reloaded);
    expect(kids).toHaveLength(3);
    kids.forEach((c, i) => {
      expect(c.status).toBe("running");
      expect(c.sessionId).toBe(`sess-${i}`);
      expect(c.actionLabel).toBe(labels[i]);
      expect(typeof c.startedAt).toBe("number");
      expect(c.parentRunId).toBe(parent.runId);
    });
    expect(childIds).toEqual(reloaded.children);
  });

  it("E22: a child is addressable + finalizable by its own run id", async () => {
    const parent = startParentRun(base, "nightly");
    const child = startChildRun(base, parent.runId, "nightly", { actionLabel: "flows.run" });
    await drainRunStore();
    const dir = await resolveRunDir(base, child.runId);
    expect(dir).toBe(child.dir);
    expect(await resolveRunDir(base, child.runId, parent.runId)).toBe(child.dir);
    const done = await finishRun(base, child.runId, { status: "done", result: "- found one" });
    expect(done?.status).toBe("done");
    expect(fs.readFileSync(path.join(child.dir, "result.md"), "utf-8")).toContain("found one");
  });

  it("E23: legacy flat records stay listed + resolvable, treated as flat", async () => {
    const flat = startRun(base, "old", { runId: "2026-01-01-old" });
    await drainRunStore();
    expect(await resolveRunDir(base, flat.runId)).toBe(flat.dir);
    const rec = (await listRuns(base, "old")).find((r) => r.runId === flat.runId)!;
    expect(rec.children).toBeUndefined();
  });

  it("X14: retention spares a live (running) occurrence and its children", async () => {
    const liveParent = startParentRun(base, "nightly");
    const child = startChildRun(base, liveParent.runId, "nightly", { actionLabel: "flows.run" });
    // 101 terminal parent occurrences of the same automation.
    for (let i = 0; i < 101; i++) {
      const p = startParentRun(base, "nightly");
      await finishParentRun(base, p.runId, { status: "done", findings: 0, retention: 100 });
    }
    await drainRunStore();
    await pruneRuns(base, "nightly", 100);
    expect(await resolveRunDir(base, liveParent.runId)).not.toBeNull();
    expect(await resolveRunDir(base, child.runId)).not.toBeNull();
  });

  it("rejects a path-traversal runId (no fs walk, returns null)", async () => {
    startParentRun(base, "nightly");
    for (const bad of ["../escape", "..", "a/b", "a\\b", "../../etc/passwd"]) {
      expect(isSafeRunId(bad)).toBe(false);
      expect(await resolveRunDir(base, bad)).toBeNull();
      expect(await resolveRunDir(base, "ok-id", bad)).toBeNull();
    }
    expect(isSafeRunId("2026-06-19-nightly-00001")).toBe(true);
  });

  it("X15: the stale sweep enumerates nested children", async () => {
    const parent = startParentRun(base, "nightly");
    const child = startChildRun(base, parent.runId, "nightly", {
      actionLabel: "flows.run",
      at: new Date(Date.now() - 10_000),
    });
    await drainRunStore();
    const stale = await listStaleRunningRuns(base, 1000, Date.now());
    expect(stale.map((r) => r.runId)).toContain(child.runId);
    // The parent itself is never returned by the sweep.
    expect(stale.map((r) => r.runId)).not.toContain(parent.runId);
  });
});

// test-plan #E11 — orphan finalize stays visible: compare-and-set finalize with
// `prune:false` keeps the oldest of 101 terminal runs, non-empty result, not
// archived. See change: polish-automation-board (design D6).
describe("finishRunIfRunning / finishParentRunIfRunning", () => {
  it("E11: an orphan that is the oldest of 101 terminal runs survives its own finalize", async () => {
    startRun(base, "nightly", { runId: "orphan-run", at: new Date(Date.UTC(2020, 0, 1)) });
    for (let i = 0; i < 100; i++) {
      const id = `done-${String(i).padStart(3, "0")}`;
      startRun(base, "nightly", { runId: id, at: new Date(Date.UTC(2021, 0, 1, 0, 0, i)) });
      await finishRun(base, id, { status: "done", result: "- x", retention: 1000 });
    }
    const ok = await finishRunIfRunning(
      base,
      "orphan-run",
      { status: "stopped", error: "stopped by user", result: "_(stopped by user after the server lost track of this run)_", retention: 100 },
      { prune: false },
    );
    expect(ok).toBe(true);
    await drainRunStore();
    const rec = await readRun(base, "orphan-run");
    expect(rec?.status).toBe("stopped");
    expect(rec?.archived).not.toBe(true);
    const result = fs.readFileSync(path.join((await resolveRunDir(base, "orphan-run"))!, "result.md"), "utf-8");
    expect(result.trim().length).toBeGreaterThan(0);
  });

  it("compare-and-set: a second finalize loses and leaves the first status", async () => {
    startRun(base, "nightly", { runId: "r1" });
    expect(await finishRunIfRunning(base, "r1", { status: "error", error: "reaper" })).toBe(true);
    expect(await finishRunIfRunning(base, "r1", { status: "stopped", result: "x" })).toBe(false);
    expect((await readRun(base, "r1"))?.status).toBe("error");
  });

  it("parent compare-and-set finalizes once with summed findings", async () => {
    startParentRun(base, "fan", { runId: "p1" });
    expect(await finishParentRunIfRunning(base, "p1", { status: "stopped", findings: 3 }, { prune: false })).toBe(true);
    expect(await finishParentRunIfRunning(base, "p1", { status: "done", findings: 9 })).toBe(false);
    const p = await readRun(base, "p1");
    expect(p?.status).toBe("stopped");
    expect(p?.findings).toBe(3);
  });

  it("readRun returns null for an unsafe or unknown id", async () => {
    expect(await readRun(base, "../x")).toBeNull();
    expect(await readRun(base, "nope")).toBeNull();
  });
});

// ── Async write-behind: ordering, CAS, links, slow-op logging, bounds ────────
// See change: fix-automation-run-store-eventloop-block (test-plan E1-E4, E7, E8, E10, P1, X3).
describe("run-store — async persistence", () => {
  const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

  it("E1: writes issued back-to-back apply in issue order", async () => {
    const rec = startRun(base, "nightly", { runId: "r-e1" });
    void setSessionId(base, rec.runId, "s1");
    void finishRun(base, rec.runId, { status: "done" });
    await drainRunStore();
    const onDisk = JSON.parse(fs.readFileSync(path.join(rec.dir, "run.json"), "utf-8"));
    expect(onDisk.status).toBe("done");
    expect(onDisk.sessionId).toBe("s1");
  });

  it("E2: two racing finishRunIfRunning calls yield exactly one winner and one write", async () => {
    const rec = startRun(base, "nightly", { runId: "r-e2" });
    await drainRunStore();
    const realRename = fsp.rename.bind(fsp);
    let runJsonRenames = 0;
    vi.spyOn(fsp, "rename").mockImplementation(((from: string, to: string) => {
      if (String(to) === path.join(rec.dir, "run.json")) runJsonRenames++;
      return realRename(from, to);
    }) as typeof fsp.rename);
    const results = await Promise.all([
      finishRunIfRunning(base, rec.runId, { status: "error", error: "a" }, { prune: false }),
      finishRunIfRunning(base, rec.runId, { status: "stopped", error: "b" }, { prune: false }),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(runJsonRenames).toBe(1);
  });

  it("E3: five child starts issued synchronously all land in the parent's children", async () => {
    const parent = startParentRun(base, "nightly");
    const ids = Array.from({ length: 5 }, (_, i) =>
      startChildRun(base, parent.runId, "nightly", { actionLabel: `a${i}` }).runId,
    );
    await drainRunStore();
    const onDisk = JSON.parse(fs.readFileSync(path.join(parent.dir, "run.json"), "utf-8"));
    expect([...onDisk.children].sort()).toEqual([...ids].sort());
    for (const id of ids) expect(fs.existsSync(path.join(parent.dir, id, "run.json"))).toBe(true);
  });

  it("different runIds do not wait for each other; the lock map empties on settle", async () => {
    let releaseA!: () => void;
    const order: string[] = [];
    const a = withRunLock("A", () => new Promise<void>((r) => { releaseA = r; }).then(() => { order.push("A"); }));
    const b = withRunLock("B", async () => { order.push("B"); });
    const a2 = withRunLock("A", async () => { order.push("A2"); });
    try {
      await b;
      expect(order).toEqual(["B"]);
    } finally {
      releaseA(); // a failed assertion must not leave A's lock held through teardown
    }
    await Promise.all([a, a2]);
    expect(order).toEqual(["B", "A", "A2"]);
    await whenSettled("A");
    await drainRunStore(); // resolves only when every chain has settled
  });

  it("E4: a slow fs op logs exactly one warning, at the 1000 ms threshold, while pending", async () => {
    for (const [ms, lines] of [[999, 0], [1000, 1], [5000, 1]] as const) {
      vi.resetModules();
      vi.useFakeTimers();
      const store = await import("../server/run-store.js");
      const warns: string[] = [];
      store.setRunStoreWarn((m) => warns.push(m));
      const realRead = fsp.readFile.bind(fsp);
      const spy = vi.spyOn(fsp, "readFile").mockImplementation(((p: string, enc: BufferEncoding) =>
        new Promise((resolve) => {
          setTimeout(() => resolve(realRead(p, enc)), ms);
        })) as unknown as typeof fsp.readFile);
      const parentId = "p-e4";
      const dir = path.join(base, ".pi", "automation", "runs", parentId, "c-e4");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "run.json"), JSON.stringify({ runId: "c-e4", name: "n", status: "running", startedAt: 1, dir }));
      const pending = store.readRun(base, "c-e4", parentId);
      await vi.advanceTimersByTimeAsync(ms);
      expect((await pending)?.runId).toBe("c-e4");
      const slow = warns.filter((w) => w.startsWith("run-store op slow"));
      expect(slow).toHaveLength(lines);
      if (lines) expect(slow[0]).toBe(`run-store op slow: >=1000ms scope=${path.resolve(base)} op=readFile`);
      spy.mockRestore();
      vi.useRealTimers();
    }
  });

  it("E7: prunes that arrive during an in-flight prune rerun; exactly `retention` terminal records remain", async () => {
    const realReaddir = fsp.readdir.bind(fsp);
    vi.spyOn(fsp, "readdir").mockImplementation((async (...args: unknown[]) => {
      await delay(200);
      return (realReaddir as (...a: unknown[]) => unknown)(...args);
    }) as unknown as typeof fsp.readdir);
    const live = startRun(base, "nightly", { runId: "live", at: new Date(Date.UTC(2020, 0, 1)) });
    const ids = Array.from({ length: 5 }, (_, i) => `t-${i}`);
    ids.forEach((id, i) => startRun(base, "nightly", { runId: id, at: new Date(Date.UTC(2021, 0, 1, 0, 0, i)) }));
    await Promise.all(ids.map((id) => finishRun(base, id, { status: "done", result: "- x", retention: 3 })));
    await drainRunStore();
    const left = await listRuns(base, "nightly");
    expect(left.filter((r) => r.status !== "running")).toHaveLength(3);
    expect(left.find((r) => r.runId === live.runId)?.status).toBe("running");
  });

  it("E8: an unparsable record and an unreadable record are skipped; the rest list sorted", async () => {
    const root = path.join(base, ".pi", "automation", "runs");
    const write = (id: string, startedAt: number, raw?: string) => {
      fs.mkdirSync(path.join(root, id), { recursive: true });
      fs.writeFileSync(path.join(root, id, "run.json"), raw ?? JSON.stringify({ runId: id, name: "n", status: "done", startedAt, dir: path.join(root, id) }));
    };
    write("c", 30);
    write("a", 10);
    write("b", 20);
    write("bad-json", 0, "{not json");
    write("denied", 0);
    const realRead = fsp.readFile.bind(fsp);
    vi.spyOn(fsp, "readFile").mockImplementation(((p: string, enc: BufferEncoding) =>
      String(p).includes(`${path.sep}denied${path.sep}`)
        ? Promise.reject(Object.assign(new Error("EACCES"), { code: "EACCES" }))
        : realRead(p, enc)) as unknown as typeof fsp.readFile);
    expect((await listRuns(base)).map((r) => r.runId)).toEqual(["a", "b", "c"]);
  });

  it("E10: run-store.ts and stop-run.ts contain no synchronous fs call", () => {
    for (const f of ["run-store.ts", "stop-run.ts"]) {
      const src = fs.readFileSync(path.join(__dirname, "..", "server", f), "utf-8");
      expect(src.match(/\b\w+Sync\(/g)).toBeNull();
    }
  });

  it("P1: listing 400 records returns every child run", async () => {
    seedFamilies(base, 200);
    let kids = 0;
    for (const rec of await listRuns(base)) kids += (await readChildRuns(base, rec)).length;
    expect(kids).toBe(200);
  });

  it("X3: hung scopes pin <= 1 fs call each and <= 3 in total; a healthy scope queues and logs queue wait", async () => {
    vi.resetModules();
    vi.useFakeTimers();
    const store = await import("../server/run-store.js");
    const warns: string[] = [];
    store.setRunStoreWarn((m) => warns.push(m));
    const hung = ["A", "B", "C"].map((n) => path.join(base, n));
    const healthy = path.join(base, "D");
    const pendingByScope = new Map<string, number>();
    let totalPending = 0;
    let maxTotal = 0;
    const realReaddir = fsp.readdir.bind(fsp);
    vi.spyOn(fsp, "readdir").mockImplementation(((p: string, ...rest: unknown[]) => {
      const scope = hung.find((h) => String(p).startsWith(h));
      if (!scope) return (realReaddir as (...a: unknown[]) => unknown)(p, ...rest);
      pendingByScope.set(scope, (pendingByScope.get(scope) ?? 0) + 1);
      maxTotal = Math.max(maxTotal, ++totalPending);
      return new Promise(() => {}); // hangs forever
    }) as unknown as typeof fsp.readdir);
    for (const scope of hung) {
      void store.listRuns(scope);
      void store.listRuns(scope); // a second op on the same scope must queue behind the first
    }
    const d = store.listRuns(healthy);
    await vi.advanceTimersByTimeAsync(1001);
    for (const scope of hung) expect(pendingByScope.get(scope)).toBe(1);
    expect(maxTotal).toBeLessThanOrEqual(3);
    expect(warns.filter((w) => w === `run-store queue wait: >=1000ms scope=${path.resolve(healthy)}`)).toHaveLength(1);
    void d; // stays queued: all three global permits are held by the hung scopes
  });
});

// See change: reduce-server-main-thread-work (helpers behind the settled-run sweep).
describe("run-store — per-directory reads", () => {
  it("lists occurrence directories and reads one; missing or unparsable is null", async () => {
    const root = path.join(base, ".pi", "automation", "runs");
    expect(await listRunIds(base)).toEqual([]);
    fs.mkdirSync(path.join(root, "a"), { recursive: true });
    fs.mkdirSync(path.join(root, "b"), { recursive: true });
    fs.writeFileSync(path.join(root, "a", "run.json"), JSON.stringify({ runId: "a", status: "done", startedAt: 1 }));
    fs.writeFileSync(path.join(root, "b", "run.json"), "{ nope");
    expect((await listRunIds(base)).sort()).toEqual(["a", "b"]);
    expect((await readRunDir(base, "a"))?.status).toBe("done");
    expect(await readRunDir(base, "b")).toBeNull();
    expect(await readRunDir(base, "gone")).toBeNull();
  });
});
