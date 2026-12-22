/**
 * Engine × async run store: reaper split (in-memory pass vs per-scope disk
 * pass), Stop grace, write-behind failure, disposal. Each test loads a FRESH
 * engine + run-store module pair (`vi.resetModules`), because hung-fs scenarios
 * deliberately leak run-store semaphore permits.
 *
 * See change: fix-automation-run-store-eventloop-block
 * (test-plan E5, E6, E8, X1, X2, X5, X7, X8, X9, X11, X12).
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMapServerAliasProvider } from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import type { DiscoveredAutomation } from "../shared/automation-types.js";

/** `@` provider double over a fixed alias map (since P4 `@` refs expand through `model.aliases`). */
const mapAliases = (roles: Record<string, string>) => createMapServerAliasProvider(() => roles);

type Engine = import("../server/engine.js").Engine;
type Store = typeof import("../server/run-store.js");

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const NEVER = () => new Promise<never>(() => {});

let repo: string;
let other: string;
let store: Store;
let engineMod: typeof import("../server/engine.js");
const engines: Engine[] = [];

beforeEach(async () => {
  vi.resetModules();
  repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "auto-async-a-")));
  other = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "auto-async-b-")));
  store = await import("../server/run-store.js");
  engineMod = await import("../server/engine.js");
});
afterEach(async () => {
  for (const e of engines.splice(0)) e.dispose();
  vi.restoreAllMocks();
  vi.useRealTimers();
  // A hung-fs test leaves chains pending forever: never wait for them unbounded.
  await Promise.race([store.drainRunStore(), sleep(100)]);
  for (const d of [repo, other]) fs.rmSync(d, { recursive: true, force: true });
});

function promptAutomation(name: string): DiscoveredAutomation {
  const dir = path.join(repo, ".pi", "automation", name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "prompt.md"), "do it");
  return {
    name,
    scope: "folder",
    dir,
    valid: true,
    config: {
      on: { kind: "schedule", cron: "* * * * *" },
      action: { kind: "prompt", prompt: "./prompt.md" },
      model: "@fast",
      mode: "local",
      sandbox: "workspace-write",
      concurrency: "skip",
    },
  };
}

interface Harness {
  engine: Engine;
  nowRef: { v: number };
  warns: string[];
  aborts: Array<Record<string, unknown>>;
}

function makeEngine(
  opts: {
    nowRef?: { v: number };
    maxRunAgeMs?: number;
    scopes?: string[];
    abort?: (a: Record<string, unknown>) => Promise<boolean>;
  } = {},
): Harness {
  const nowRef = opts.nowRef ?? { v: Date.now() };
  const warns: string[] = [];
  const aborts: Array<Record<string, unknown>> = [];
  const engine = engineMod.createEngine({
    spawnSession: async () => ({ success: true, spawnToken: "tok" }),
    abortSpawnedRun: async (a) => {
      aborts.push(a as Record<string, unknown>);
      return opts.abort ? opts.abort(a as Record<string, unknown>) : true;
    },
    listScopes: () => (opts.scopes ?? [repo]).map((base) => ({ base, scope: "folder" as const })),
    config: () => ({
      defaultVisibility: "hidden",
      retention: 100,
      scanFolder: true,
      scanGlobal: false,
      maxRunAgeMs: opts.maxRunAgeMs ?? 1000,
    }),
    aliases: () => mapAliases(({ fast: "m" })),
    now: () => nowRef.v,
    warn: (m) => warns.push(m),
  });
  engines.push(engine);
  return { engine, nowRef, warns, aborts };
}

const flushSpawn = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

/** Fire `name`, register its session, return the parent + child run ids. */
async function fireAndRegister(h: Harness, name: string, sessionId: string) {
  const a = promptAutomation(name);
  h.engine.runner.fire(a);
  await flushSpawn();
  const key = `folder:${a.dir}`;
  const parentId = h.engine.runner.activeRunId(key)!;
  await store.drainRunStore();
  const [parent] = (await store.listRuns(repo, name)).filter((r) => r.runId === parentId);
  const childId = parent!.children![0]!;
  h.engine.onSessionRegisteredForRun(sessionId, childId);
  return { key, parentId, childId };
}

const readStatus = (base: string, runId: string): string | undefined => {
  const root = path.join(base, ".pi", "automation", "runs");
  for (const file of [path.join(root, runId, "run.json"), ...fs.readdirSync(root).map((d) => path.join(root, d, runId, "run.json"))]) {
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf-8")).status as string;
  }
  return undefined;
};

const until = async (cond: () => boolean, ms = 5000): Promise<void> => {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error("until: timed out");
    await sleep(5);
  }
};

/** Seed an on-disk orphan (a prior process's record) started at `startedAt`. */
async function seedOrphan(base: string, runId: string, startedAt: number): Promise<void> {
  store.startRun(base, "pull", { runId, at: new Date(startedAt) });
  await store.drainRunStore();
}

const runsRoot = (base: string) => path.join(base, ".pi", "automation", "runs");

describe("reaper: in-memory pass", () => {
  // test-plan #E5
  it.each([
    [59_999, false],
    [60_000, true],
  ])("E5: a Stop started %i ms ago leaves the run alone until the grace ends (reaped: %s)", async (ageMs, reaped) => {
    const h = makeEngine({ abort: () => NEVER() }); // the host abort never resolves
    const { key, parentId, childId } = await fireAndRegister(h, "pull", "s1");
    h.nowRef.v += 5000; // overdue
    void h.engine.stopRun(childId); // stopStartedAt = now
    expect(h.aborts).toHaveLength(1);
    h.nowRef.v += ageMs;
    await h.engine.reapStaleRuns();
    await h.engine.flushPersistence();
    if (reaped) {
      expect(readStatus(repo, childId)).toBe("error");
      expect(h.engine.runner.activeRunId(key)).toBeNull(); // slot freed
      expect(h.aborts).toHaveLength(2); // the reaper's own hard kill
    } else {
      expect(readStatus(repo, childId)).toBe("running");
      expect(h.engine.runner.activeRunId(key)).toBe(parentId);
      expect(h.aborts).toHaveLength(1); // the reaper did not abort
    }
  });

  // test-plan #E6
  it("E6: age is measured against the sweep-start clock (== maxRunAgeMs survives, +1 is reaped)", async () => {
    const h = makeEngine();
    const t0 = h.nowRef.v;
    const a = await fireAndRegister(h, "alpha", "sa"); // started at t0
    h.nowRef.v = t0 + 1;
    const b = await fireAndRegister(h, "beta", "sb"); // started at t0 + 1
    h.nowRef.v = t0 + 1001; // alpha age 1001, beta age 1000
    await h.engine.reapStaleRuns();
    await h.engine.flushPersistence();
    expect(readStatus(repo, b.childId)).toBe("running");
    expect(readStatus(repo, a.childId)).toBe("error");
  });

  // test-plan #X1
  it("X1: a live overdue run is reaped in the same sweep even when every fs call hangs", async () => {
    const h = makeEngine();
    const { key, childId } = await fireAndRegister(h, "pull", "s1");
    await store.drainRunStore();
    for (const fn of ["readdir", "readFile", "access", "writeFile", "mkdir", "rename", "rm"] as const) {
      vi.spyOn(fsp, fn).mockImplementation(NEVER as never);
    }
    h.nowRef.v += 5000;
    void h.engine.reapStaleRuns(); // the in-memory pass runs synchronously, before any fs call
    expect(h.engine.runner.activeRunId(key)).toBeNull();
    expect(h.aborts).toHaveLength(1);
    expect(h.aborts[0]).toMatchObject({ sessionId: "s1", spawnToken: "tok" });
    expect(h.engine.isTracked(childId)).toBe(false);
  });

  // test-plan #X5
  it("X5: a Stop in progress (host abort resolves later) is not pre-empted by the reaper", async () => {
    const h = makeEngine({
      abort: async (a) => {
        await sleep(200);
        (a.onResult as ((r: { outcome: string }) => void) | undefined)?.({ outcome: "confirmed-dead" });
        return true;
      },
    });
    const { parentId, childId } = await fireAndRegister(h, "pull", "s1");
    h.nowRef.v += 5000;
    const stopping = h.engine.stopRun(childId); // Stop starts
    h.nowRef.v += 1000; // 1 s into the Stop
    await h.engine.reapStaleRuns();
    expect(await stopping).toBe("killed");
    await h.engine.flushPersistence();
    expect(readStatus(repo, childId)).toBe("stopped");
    expect(readStatus(repo, parentId)).toBe("stopped");
    expect(h.aborts).toHaveLength(1);
  });

  // test-plan #X8
  it("X8: a failing write-behind is logged once with the runId; the decision stands", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown) => unhandled.push(e);
    process.on("unhandledRejection", onUnhandled);
    try {
      const h = makeEngine();
      const { key, childId } = await fireAndRegister(h, "pull", "s1");
      await store.drainRunStore();
      const realRename = fsp.rename.bind(fsp);
      vi.spyOn(fsp, "rename").mockImplementation(((from: string, to: string) =>
        String(to).endsWith("run.json") ? Promise.reject(Object.assign(new Error("EIO"), { code: "EIO" })) : realRename(from, to)) as typeof fsp.rename);
      h.engine.onSessionEnded("s1", "- done");
      expect(h.engine.runner.activeRunId(key)).toBeNull(); // slot freed on the in-memory decision
      await h.engine.flushPersistence();
      await sleep(10);
      expect(h.warns.filter((w) => w.includes(childId))).toEqual([`[engine] run-store write failed for ${childId}: EIO`]);
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
});

describe("reaper: per-scope disk pass", () => {
  /** Run the engine's scheduled reaper tick (the real 60 s interval, driven by fake timers). */
  async function tick(h: Harness, ms = 60_000): Promise<void> {
    h.nowRef.v += ms;
    vi.advanceTimersByTime(ms);
    await sleep(40); // let the other scopes' (real fs) passes settle
  }

  // test-plan #E8
  it("E8: an unparsable and an unreadable record are skipped; overdue valid orphans are still finalized", async () => {
    const t = Date.now() - 10_000;
    for (const id of ["o1", "o2", "o3"]) await seedOrphan(repo, id, t);
    for (const id of ["bad-json", "denied"]) {
      fs.mkdirSync(path.join(runsRoot(repo), id), { recursive: true });
      fs.writeFileSync(path.join(runsRoot(repo), id, "run.json"), id === "bad-json" ? "{nope" : JSON.stringify({ runId: id, name: "pull", status: "running", startedAt: t, dir: "x" }));
    }
    const realRead = fsp.readFile.bind(fsp) as unknown as (...a: unknown[]) => Promise<unknown>;
    vi.spyOn(fsp, "readFile").mockImplementation(((p: unknown, ...rest: unknown[]) =>
      String(p).includes(`${path.sep}denied${path.sep}`)
        ? Promise.reject(Object.assign(new Error("EACCES"), { code: "EACCES" }))
        : realRead(p, ...rest)) as unknown as typeof fsp.readFile);
    const h = makeEngine();
    await h.engine.reapStaleRuns();
    await h.engine.flushPersistence();
    for (const id of ["o1", "o2", "o3"]) expect(readStatus(repo, id)).toBe("error");
    expect(fs.readFileSync(path.join(runsRoot(repo), "bad-json", "run.json"), "utf-8")).toBe("{nope"); // left untouched
  });

  // test-plan #X2
  it("X2: a hung scope gets one disk pass and a still-pending line per later tick; other scopes still reap", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await seedOrphan(other, "orphan-b", Date.now() - 10_000);
    const realReaddir = fsp.readdir.bind(fsp) as unknown as (...a: unknown[]) => unknown;
    let readdirA = 0;
    vi.spyOn(fsp, "readdir").mockImplementation(((p: unknown, ...rest: unknown[]) => {
      if (String(p) === runsRoot(repo)) {
        readdirA++;
        return NEVER();
      }
      return realReaddir(p, ...rest);
    }) as unknown as typeof fsp.readdir);
    const h = makeEngine({ scopes: [repo, other] });
    h.engine.start();
    const pendingLines = () => h.warns.filter((w) => w.startsWith("[engine] reaper disk sweep still pending:"));
    expect(pendingLines()).toEqual([]);

    await tick(h); // tick 1: A's pass starts and hangs; B reaps its orphan
    await until(() => readStatus(other, "orphan-b") === "error");
    expect(readdirA).toBe(1);
    expect(pendingLines()).toHaveLength(0);

    await tick(h); // tick 2: A is skipped, not restarted
    expect(readdirA).toBe(1);
    expect(pendingLines()).toHaveLength(1);
    expect(pendingLines()[0]).toMatch(new RegExp(`^\\[engine\\] reaper disk sweep still pending: 60000ms scope=${repo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));

    await tick(h); // tick 3: one more line, still a single pass
    expect(readdirA).toBe(1);
    expect(pendingLines()).toHaveLength(2);
  });

  // test-plan #X7
  it("X7: a disposed engine writes nothing once its pending listing resolves", async () => {
    await seedOrphan(repo, "orphan-a", Date.now() - 10_000);
    const realReaddir = fsp.readdir.bind(fsp) as unknown as (...a: unknown[]) => unknown;
    vi.spyOn(fsp, "readdir").mockImplementation((async (...args: unknown[]) => {
      await sleep(300);
      return realReaddir(...args);
    }) as unknown as typeof fsp.readdir);
    const writes = vi.spyOn(fsp, "rename");
    const h = makeEngine();
    const sweeping = h.engine.reapStaleRuns();
    h.engine.dispose();
    await sweeping;
    await h.engine.flushPersistence();
    expect(writes).not.toHaveBeenCalled();
    expect(readStatus(repo, "orphan-a")).toBe("running");
  });

  // test-plan #X9
  it("X9: a sweep over a slow scope never stalls the event loop", async () => {
    const t = Date.now();
    for (let i = 0; i < 4; i++) await seedOrphan(repo, `young-${i}`, t);
    await seedOrphan(repo, "old", t - 10_000);
    const realRead = fsp.readFile.bind(fsp) as unknown as (...a: unknown[]) => unknown;
    vi.spyOn(fsp, "readFile").mockImplementation((async (...args: unknown[]) => {
      await sleep(300);
      return realRead(...args);
    }) as unknown as typeof fsp.readFile);
    const h = makeEngine();
    let settled = false;
    const sweeping = h.engine.reapStaleRuns().then(() => { settled = true; });
    await new Promise<void>((r) => setImmediate(r));
    expect(settled).toBe(false);
    await sweeping;
    expect(readStatus(repo, "old")).toBe("error");
    expect(readStatus(repo, "young-0")).toBe("running");
  }, 20_000);

  // test-plan #X11
  it("X11: a direct reapStaleRuns() joins the pending pass instead of starting a second one", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await seedOrphan(repo, "orphan-a", Date.now() - 10_000);
    const realReaddir = fsp.readdir.bind(fsp) as unknown as (...a: unknown[]) => unknown;
    let readdirA = 0;
    let releaseListing!: () => void;
    const listingHeld = new Promise<void>((r) => { releaseListing = r; });
    vi.spyOn(fsp, "readdir").mockImplementation((async (p: unknown, ...rest: unknown[]) => {
      if (String(p) === runsRoot(repo)) {
        readdirA++;
        await listingHeld; // the scheduled pass's listing stays pending until released
      }
      return realReaddir(p, ...rest);
    }) as unknown as typeof fsp.readdir);
    const h = makeEngine();
    h.engine.start();
    await tick(h); // scheduled pass for A is now pending (listing held)
    expect(readdirA).toBe(1);
    let joined = false;
    const direct = h.engine.reapStaleRuns().then(() => { joined = true; });
    await sleep(100);
    expect(joined).toBe(false); // the direct call waits for the pending pass
    expect(readdirA).toBe(1); // ...and starts no second one
    releaseListing();
    await direct;
    expect(readdirA).toBe(1);
    await h.engine.flushPersistence();
    expect(readStatus(repo, "orphan-a")).toBe("error");
  });

  it("a failed finalize write for one orphan does not abandon the rest of the scope; the failed record is retried", async () => {
    const t = Date.now() - 10_000;
    await seedOrphan(repo, "o1", t);
    await seedOrphan(repo, "o2", t + 1);
    const realRename = fsp.rename.bind(fsp);
    const rename = vi.spyOn(fsp, "rename").mockImplementation(((from: string, to: string) =>
      String(to).endsWith(`${path.sep}o1${path.sep}run.json`)
        ? Promise.reject(Object.assign(new Error("EIO"), { code: "EIO" }))
        : realRename(from, to)) as typeof fsp.rename);
    const h = makeEngine();
    await h.engine.reapStaleRuns();
    await h.engine.flushPersistence();
    expect(readStatus(repo, "o2")).toBe("error"); // the next overdue record was still attempted
    expect(readStatus(repo, "o1")).toBe("running"); // still eligible for the next tick
    expect(h.warns.some((w) => w.includes("reaper finalize failed for o1"))).toBe(true);
    rename.mockRestore();
    await h.engine.reapStaleRuns(); // next tick retries it
    await h.engine.flushPersistence();
    expect(readStatus(repo, "o1")).toBe("error");
  });

  // test-plan #X12
  it("X12: an orphan parent finalizes in the same sweep that reaps its last stale child", async () => {
    const t = Date.now() - 10_000;
    store.startParentRun(repo, "pull", { runId: "orphan-parent", at: new Date(t) });
    store.startChildRun(repo, "orphan-parent", "pull", { runId: "orphan-kid", at: new Date(t), actionLabel: "prompt" });
    await store.drainRunStore();
    const h = makeEngine();
    await h.engine.reapStaleRuns();
    await h.engine.flushPersistence();
    expect(readStatus(repo, "orphan-kid")).toBe("error");
    expect(readStatus(repo, "orphan-parent")).toBe("error");
  });
});

// See change: reduce-server-main-thread-work (sweeps skip settled records).
describe("reaper: settled run records are not re-read", () => {
  const T0 = 1_000_000;
  const recordFile = (...ids: string[]) => path.join(runsRoot(repo), ...ids, "run.json");

  function put(ids: string[], status: string, extra: Record<string, unknown> = {}): void {
    fs.mkdirSync(path.dirname(recordFile(...ids)), { recursive: true });
    const runId = ids[ids.length - 1]!;
    const rec = { runId, name: "pull", status, startedAt: T0, ...(ids.length > 1 ? { parentRunId: ids[0] } : {}), ...extra };
    fs.writeFileSync(recordFile(...ids), JSON.stringify(rec));
  }
  const sweep = async (h: Harness): Promise<void> => {
    await h.engine.reapStaleRuns();
    await h.engine.flushPersistence();
  };
  const overdue = () => makeEngine({ nowRef: { v: T0 + 5000 } });

  it("leaves a settled record alone until a new engine reads it", async () => {
    put(["flat"], "done");
    put(["parent"], "done", { children: ["kid"] });
    put(["parent", "kid"], "done");
    const h = overdue();
    await sweep(h);
    put(["flat"], "running");
    put(["parent"], "running", { children: ["kid"] });
    put(["parent", "kid"], "running");
    await sweep(h);
    expect(readStatus(repo, "flat")).toBe("running");
    expect(readStatus(repo, "kid")).toBe("running");

    await sweep(overdue());
    expect(readStatus(repo, "flat")).toBe("error");
    expect(readStatus(repo, "kid")).toBe("error");
  });

  it("reads running, unreadable and missing-child occurrences again", async () => {
    put(["young"], "running", { startedAt: T0 + 4500 });
    fs.mkdirSync(path.dirname(recordFile("broken")), { recursive: true });
    fs.writeFileSync(recordFile("broken"), "{ nope");
    put(["parent"], "done", { children: ["late"] });
    const h = overdue();
    await sweep(h);

    put(["broken"], "running");
    put(["parent", "late"], "running");
    h.nowRef.v = T0 + 10_000;
    await sweep(h);
    for (const id of ["young", "broken", "late"]) expect(readStatus(repo, id)).toBe("error");
  });

  it("retries a failed finalize", async () => {
    put(["flat"], "running");
    const h = overdue();
    const spy = vi.spyOn(fsp, "rename").mockRejectedValueOnce(new Error("EIO"));
    await sweep(h);
    expect(readStatus(repo, "flat")).toBe("running");
    spy.mockRestore();
    await sweep(h);
    expect(readStatus(repo, "flat")).toBe("error");
  });

  it("reads a new directory, and a removed then recreated one", async () => {
    put(["flat"], "done");
    const h = overdue();
    await sweep(h);

    put(["fresh"], "running");
    fs.rmSync(path.dirname(recordFile("flat")), { recursive: true });
    await sweep(h);
    expect(readStatus(repo, "fresh")).toBe("error");

    put(["flat"], "running");
    await sweep(h);
    expect(readStatus(repo, "flat")).toBe("error");
  });
});
