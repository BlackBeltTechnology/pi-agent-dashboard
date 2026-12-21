/**
 * Runner concurrency-policy tests: skip-drop, queue-defer, parallel.
 * See change: add-automation-plugin.
 */
import { describe, expect, it } from "vitest";
import { createRunner } from "../server/runner.js";
import { automationKey } from "../server/scheduler.js";
import type { Concurrency, DiscoveredAutomation } from "../shared/automation-types.js";

let counter = 0;
function automation(concurrency: Concurrency, name = "nightly", base = "/repo"): DiscoveredAutomation {
  return {
    name,
    scope: "folder",
    dir: `${base}/.pi/automation/${name}`,
    valid: true,
    config: {
      on: { kind: "schedule", cron: "* * * * *" },
      action: { kind: "prompt", prompt: "./prompt.md" },
      model: "@fast",
      mode: "worktree",
      sandbox: "workspace-write",
      concurrency,
    },
  };
}

const NIGHTLY = "folder:/repo/.pi/automation/nightly";

function makeRunner() {
  const started: string[] = [];
  const startedDirs: string[] = [];
  const logs: string[] = [];
  const runner = createRunner({
    startRun: (a) => {
      const runId = `run-${++counter}-${a.name}`;
      started.push(runId);
      startedDirs.push(a.dir);
      return { runId };
    },
    log: (m) => logs.push(m),
  });
  return { runner, started, startedDirs, logs };
}

describe("runner concurrency", () => {
  it("skip drops an overlapping fire while a run is active", async () => {
    const { runner, started } = makeRunner();
    const a = automation("skip");
    runner.fire(a); // starts run 1
    runner.fire(a); // active → dropped
    expect(started).toHaveLength(1);
    expect(runner.queuedCount(NIGHTLY)).toBe(0);

    // After the active run completes, a new fire starts again.
    runner.completeRun(NIGHTLY);
    runner.fire(a);
    expect(started).toHaveLength(2);
  });

  it("queue defers an overlapping fire and starts it when the active run ends", async () => {
    const { runner, started } = makeRunner();
    const a = automation("queue");
    runner.fire(a); // starts run 1
    runner.fire(a); // queued
    expect(started).toHaveLength(1);
    expect(runner.queuedCount(NIGHTLY)).toBe(1);

    runner.completeRun(NIGHTLY); // drains queue → starts run 2
    expect(started).toHaveLength(2);
    expect(runner.queuedCount(NIGHTLY)).toBe(0);
  });

  it("queue preserves multiple deferred fires in FIFO order", async () => {
    const { runner, started } = makeRunner();
    const a = automation("queue");
    runner.fire(a); // run active
    runner.fire(a); // q1
    runner.fire(a); // q2
    expect(runner.queuedCount(NIGHTLY)).toBe(2);
    runner.completeRun(NIGHTLY); // start q1
    expect(runner.queuedCount(NIGHTLY)).toBe(1);
    runner.completeRun(NIGHTLY); // start q2
    expect(runner.queuedCount(NIGHTLY)).toBe(0);
    expect(started).toHaveLength(3);
  });

  it("parallel starts immediately alongside the active run", async () => {
    const { runner, started } = makeRunner();
    const a = automation("parallel");
    runner.fire(a);
    runner.fire(a);
    expect(started).toHaveLength(2);
    expect(runner.queuedCount(NIGHTLY)).toBe(0);
  });

  // Identity is scope + discovered path, not name. See change: fix-automation-key-collision.
  const X = "/x/.pi/automation/deploy";
  const Y = "/y/.pi/automation/deploy";

  it("E10: same-named automations do not block each other under skip", async () => {
    const { runner, startedDirs, logs } = makeRunner();
    runner.fire(automation("skip", "deploy", "/x")); // /x active
    runner.fire(automation("skip", "deploy", "/y"));
    expect(startedDirs).toEqual([X, Y]);
    expect(logs.some((l) => l.includes("skip: drop overlapping"))).toBe(false);
  });

  it("E11: skip still drops an overlapping fire of the same definition", async () => {
    const { runner, startedDirs, logs } = makeRunner();
    const a = automation("skip", "deploy", "/x");
    runner.fire(a);
    runner.fire(a);
    expect(startedDirs).toEqual([X]);
    const skips = logs.filter((l) => l.includes("skip: drop overlapping"));
    expect(skips).toHaveLength(1);
    expect(skips[0]).toContain(`folder:${X}`);
  });

  it("E12: queue defers only the same definition", async () => {
    const { runner, startedDirs } = makeRunner();
    const x = automation("queue", "deploy", "/x");
    const y = automation("queue", "deploy", "/y");
    runner.fire(x); // /x active
    runner.fire(x); // queued
    runner.fire(y); // different definition → starts immediately
    expect(startedDirs).toEqual([X, Y]);
    expect(runner.queuedCount(automationKey(x))).toBe(1);
    expect(runner.queuedCount(automationKey(y))).toBe(0);
  });

  it("X1: queue drain targets the completing definition only", async () => {
    const { runner, startedDirs } = makeRunner();
    const x = automation("queue", "deploy", "/x");
    const y = automation("queue", "deploy", "/y");
    runner.fire(x); runner.fire(x); // x: active + 1 queued
    runner.fire(y); runner.fire(y); // y: active + 1 queued
    expect(startedDirs).toEqual([X, Y]);
    runner.completeRun(automationKey(x));
    expect(startedDirs).toEqual([X, Y, X]);
    expect(runner.queuedCount(automationKey(y))).toBe(1);
  });

  it("queued fires retain their own per-fire ctx value (no collapse)", async () => {
    const values: unknown[] = [];
    const runner = createRunner({
      startRun: (_a, ctx) => {
        values.push(ctx?.value);
        return { runId: `run-${values.length}` };
      },
    });
    const a = automation("queue");
    runner.fire(a, { firedAt: 1, value: "/spool/a.pdf" }); // starts run 1 (a.pdf)
    runner.fire(a, { firedAt: 2, value: "/spool/b.pdf" }); // queued (b.pdf)
    runner.fire(a, { firedAt: 3, value: "/spool/c.pdf" }); // queued (c.pdf)
    runner.completeRun(NIGHTLY); // drains → run 2 (b.pdf)
    runner.completeRun(NIGHTLY); // drains → run 3 (c.pdf)
    expect(values).toEqual(["/spool/a.pdf", "/spool/b.pdf", "/spool/c.pdf"]);
  });
});

// ── Fire-slot ownership under fan-out (parent releases, not first child) ─────
// See change: add-automation-concurrent-spawn.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach } from "vitest";
import { createEngine } from "../server/engine.js";
import { drainRunStore, listRuns, readChildRuns } from "../server/run-store.js";
import { createMapServerAliasProvider } from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";

/** `@` provider double over a fixed alias map (since P4 `@` refs expand through `model.aliases`). */
const mapAliases = (roles: Record<string, string>) => createMapServerAliasProvider(() => roles);

describe("runner fire-slot ownership (fan-out)", () => {
  let repo: string;
  beforeEach(() => { repo = fs.mkdtempSync(path.join(os.tmpdir(), "auto-runner-")); });
  afterEach(async () => { await drainRunStore(); fs.rmSync(repo, { recursive: true, force: true }); });
  const flushSpawn = async () => { await Promise.resolve(); await Promise.resolve(); };

  function fanout(name: string, count: number, concurrency: Concurrency): DiscoveredAutomation {
    const dir = path.join(repo, ".pi", "automation", name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "prompt.md"), "do it");
    return {
      name, scope: "folder", dir, valid: true,
      config: {
        on: { kind: "schedule", cron: "* * * * *" },
        action: { kind: "prompt", prompt: "./prompt.md", count },
        model: "@fast", mode: "local", sandbox: "workspace-write", concurrency,
      },
    };
  }
  function makeEngine(calls: any[]) {
    return createEngine({
      spawnSession: async (o) => { calls.push(o); return { success: true, spawnToken: `tok-${calls.length}` }; },
      listScopes: () => [{ base: repo, scope: "folder" }],
      config: () => ({ defaultVisibility: "hidden", retention: 100, defaultModel: "m", scanFolder: true, scanGlobal: false, maxRunAgeMs: 30 * 60 * 1000 }),
      aliases: () => mapAliases(({ fast: "m" })),
      warn: () => {},
    });
  }
  const parents = async (name: string) => {
    await drainRunStore(); // write-behind: let the engine's persistence land first
    return listRuns(repo, name);
  };

  it("X5: a queued fire starts only after the whole occurrence is terminal", async () => {
    const engine = makeEngine([]);
    const a = fanout("q", 3, "queue");
    const key = automationKey(a);
    engine.runner.fire(a); // parent1 + 3 children
    const p1 = engine.runner.activeRunId(key)!;
    const kids1 = await readChildRuns(repo, (await parents("q")).find((r) => r.runId === p1)!);
    kids1.forEach((k, i) => engine.onSessionRegisteredForRun(`a${i}`, k.runId));

    engine.runner.fire(a); // queued while parent1 runs
    expect(engine.runner.queuedCount(key)).toBe(1);
    expect(await parents("q")).toHaveLength(1);

    engine.onSessionEnded("a0", "- x"); // first child done — must NOT release the slot
    expect(await parents("q")).toHaveLength(1);
    expect(engine.runner.queuedCount(key)).toBe(1);

    engine.onSessionEnded("a1", "- y");
    engine.onSessionEnded("a2", "- z"); // last child → parent1 finalizes → queued starts
    expect(await parents("q")).toHaveLength(2);
  });

  it("X7: an overlapping skip fire is dropped and spawns no extra children", async () => {
    const calls: any[] = [];
    const engine = makeEngine(calls);
    const a = fanout("s", 3, "skip");
    engine.runner.fire(a);
    await flushSpawn();
    expect(calls).toHaveLength(3);
    expect(await parents("s")).toHaveLength(1);

    engine.runner.fire(a); // parent still running → dropped
    await flushSpawn();
    expect(calls).toHaveLength(3); // no additional spawns
    expect(await parents("s")).toHaveLength(1);
  });
});
