/** Lifecycle contract tests against a fake driver. See change: add-codegraph-code-plane (test-plan E1–E5, E16, E17, P3, X1–X4, X7, X2). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLifecycle, isSourceWrite, type LifecycleDriver } from "../lifecycle.js";

type R<T> = { kind: "ok"; value: T } | { kind: "unavailable"; reason: string; installHint: string } | { kind: "error"; code: string; reason: string };
const ok = <T,>(value: T): R<T> => ({ kind: "ok", value });
const status = (over: Record<string, unknown> = {}) =>
  ok({ initialized: true, ready: true, rebuildInProgress: false, pendingTotal: 0, state: "complete", ...over });

interface FakeOpts {
  resolved?: boolean;
  status?: () => R<unknown>;
  init?: () => Promise<R<void>>;
  explore?: () => Promise<R<string>>;
  sync?: () => Promise<R<void>>;
}
function fakeDriver(o: FakeOpts = {}) {
  const calls = { init: 0, sync: 0, explore: 0, status: 0 };
  const d = {
    resolve: async () => (o.resolved === false ? { kind: "unavailable", reason: "nope", installHint: "npm install -g x", rejected: [] } : { kind: "ok", binary: {}, rejected: [] }),
    status: async () => {
      calls.status++;
      return (o.status ?? (() => status()))();
    },
    init: async () => {
      calls.init++;
      return (o.init ?? (async () => ok(undefined)))();
    },
    sync: async () => {
      calls.sync++;
      return (o.sync ?? (async () => ok(undefined)))();
    },
    explore: async () => {
      calls.explore++;
      return (o.explore ?? (async () => ok("EXPLORE OUTPUT")))();
    },
    writerBusy: () => false,
  } as unknown as LifecycleDriver;
  return { d, calls };
}

const CWD = process.cwd(); // exists, so the sync path does not treat it as removed

describe("source-write gate", () => {
  it("E4: only src/a.ts schedules; .codegraph/, .git/, node_modules/, dist/ never do", () => {
    const cases: Array<[string, boolean]> = [
      ["src/a.ts", true],
      [".codegraph/codegraph.db", false],
      [".codegraph/codegraph.db-wal", false],
      [".git/HEAD", false],
      ["node_modules/x/i.js", false],
      ["dist/out.js", false],
      ["packages/a/node_modules/b.js", false],
    ];
    for (const [p, expected] of cases) expect(isSourceWrite(CWD, p), p).toBe(expected);
  });
  it("E5: markdown never schedules a codegraph sync (the docs plane owns it); outside-cwd paths neither", () => {
    expect(isSourceWrite(CWD, "docs/a.md")).toBe(false);
    expect(isSourceWrite(CWD, "README.MD")).toBe(false);
    expect(isSourceWrite(CWD, "../elsewhere/a.ts")).toBe(false);
  });
});

describe("debounced sync", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const mk = (debounceMs?: number) => {
    const f = fakeDriver();
    const lc = createLifecycle(f.d, { debounceMs, hasIndexFiles: () => true });
    return { ...f, lc };
  };

  it("E1: two writes 799ms apart → exactly ONE sync", async () => {
    const { lc, calls } = mk();
    lc.scheduleSync(CWD, "src/a.ts");
    await vi.advanceTimersByTimeAsync(799);
    lc.scheduleSync(CWD, "src/a.ts");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(calls.sync).toBe(1);
  });
  it("E2: two writes 801ms apart → exactly TWO syncs", async () => {
    const { lc, calls } = mk();
    lc.scheduleSync(CWD, "src/a.ts");
    await vi.advanceTimersByTimeAsync(801);
    lc.scheduleSync(CWD, "src/a.ts");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(calls.sync).toBe(2);
  });
  it("E3: a configured 50ms debounce governs, not the 800ms default", async () => {
    const { lc, calls } = mk(50);
    lc.scheduleSync(CWD, "src/a.ts");
    await vi.advanceTimersByTimeAsync(60);
    lc.scheduleSync(CWD, "src/a.ts");
    await vi.advanceTimersByTimeAsync(200);
    expect(calls.sync).toBe(2);
  });
  it("E4: a simulated write under .codegraph/ schedules NO sync (feedback-loop regression)", async () => {
    const { lc, calls } = mk();
    for (const p of [".codegraph/codegraph.db", ".codegraph/codegraph.db-shm", ".git/HEAD", "node_modules/x/i.js", "dist/out.js"]) lc.scheduleSync(CWD, p);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(calls.sync).toBe(0);
  });
  it("P3: a 2s burst of 50 source writes stays bounded (not 50 syncs)", async () => {
    const { lc, calls } = mk();
    for (let i = 0; i < 50; i++) {
      lc.scheduleSync(CWD, `src/f${i}.ts`);
      await vi.advanceTimersByTimeAsync(40);
    }
    await vi.advanceTimersByTimeAsync(2_000);
    expect(calls.sync).toBeLessThanOrEqual(2);
    expect(calls.sync).toBeGreaterThanOrEqual(1);
  });
  it("overlapping syncs coalesce into exactly one follow-up", async () => {
    let release!: () => void;
    const f = fakeDriver({ sync: () => new Promise<R<void>>((r) => { release = () => r(ok(undefined)); }) });
    const lc = createLifecycle(f.d, { debounceMs: 10, hasIndexFiles: () => true });
    lc.scheduleSync(CWD, "src/a.ts");
    await vi.advanceTimersByTimeAsync(20);
    for (let i = 0; i < 5; i++) {
      lc.scheduleSync(CWD, "src/b.ts");
      await vi.advanceTimersByTimeAsync(20); // timer fires while the first sync is still running
    }
    expect(f.calls.sync).toBe(1);
    release();
    await vi.advanceTimersByTimeAsync(0);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(f.calls.sync).toBe(2);
  });
  it("no index files yet → no sync spawn (the first explore builds it)", async () => {
    const f = fakeDriver();
    const lc = createLifecycle(f.d, { debounceMs: 10, hasIndexFiles: () => false });
    lc.scheduleSync(CWD, "src/a.ts");
    await vi.advanceTimersByTimeAsync(50);
    expect(f.calls.sync).toBe(0);
  });
  it("a removed cwd is a safe no-op", async () => {
    const f = fakeDriver();
    const lc = createLifecycle(f.d, { debounceMs: 10, hasIndexFiles: () => true });
    lc.scheduleSync("/definitely/not/a/dir/xyz", "src/a.ts");
    await vi.advanceTimersByTimeAsync(50);
    expect(f.calls.sync).toBe(0);
    lc.evict("/definitely/not/a/dir/xyz");
    lc.evict("/never/seen");
  });
});

describe("explore: degradation, cold start, failure semantics", () => {
  it("X1: no binary → clean built-in-tools guidance, no throw, no further spawn", async () => {
    const f = fakeDriver({ resolved: false });
    const r = await createLifecycle(f.d).explore(CWD, "foo");
    expect(r.kind).toBe("unavailable");
    expect(r.text).toMatch(/not installed/i);
    expect(r.text).toMatch(/built-in tools/i);
    expect(f.calls.status + f.calls.explore + f.calls.init).toBe(0);
  });

  it("X2: cold start returns guidance immediately and schedules exactly ONE background init", async () => {
    let finishInit!: () => void;
    const f = fakeDriver({
      status: () => status({ ready: false, initialized: false }),
      init: () => new Promise<R<void>>((r) => { finishInit = () => r(ok(undefined)); }),
    });
    const lc = createLifecycle(f.d);
    const first = await lc.explore(CWD, "foo"); // resolves although init has NOT finished
    expect(first.kind).toBe("building");
    expect(first.details.initScheduled).toBe(true);
    // N concurrent explores while init runs spawn nothing more
    const rest = await Promise.all([lc.explore(CWD, "a"), lc.explore(CWD, "b"), lc.explore(CWD, "c")]);
    expect(rest.every((r) => r.kind === "building")).toBe(true);
    expect(f.calls.init).toBe(1);
    expect(f.calls.explore).toBe(0);
    finishInit();
  });

  it("X7: an interrupted init (status not ready) is reported not-ready — never served as a complete index", async () => {
    const f = fakeDriver({ status: () => status({ ready: false, state: "building" }) });
    const r = await createLifecycle(f.d).explore(CWD, "foo");
    expect(r.kind).toBe("building");
    expect(f.calls.explore).toBe(0);
  });

  it("a rebuild running in another process (status.rebuildInProgress) spawns no second init", async () => {
    const f = fakeDriver({ status: () => status({ ready: false, rebuildInProgress: true }) });
    const r = await createLifecycle(f.d).explore(CWD, "foo");
    expect(r.kind).toBe("building");
    expect(f.calls.init).toBe(0);
  });

  it("X3: a binary that ran and failed is reported as a FAILURE, never as 'not installed'", async () => {
    const f = fakeDriver({ explore: async () => ({ kind: "error", code: "exit-nonzero", reason: "boom" }) });
    const r = await createLifecycle(f.d).explore(CWD, "foo");
    expect(r.kind).toBe("error");
    expect(r.text).toMatch(/failure, not an absence/);
    expect(r.text).not.toMatch(/is not installed/i);
  });

  it("X4: a timed-out query degrades to guidance, never throws", async () => {
    const f = fakeDriver({ explore: async () => ({ kind: "error", code: "timeout", reason: "codegraph timed out" }) });
    const r = await createLifecycle(f.d).explore(CWD, "foo");
    expect(r.kind).toBe("error");
    expect(r.details.code).toBe("timeout");
  });

  it("ready index: returns the explore output verbatim, no init", async () => {
    const f = fakeDriver();
    const r = await createLifecycle(f.d).explore(CWD, "foo");
    expect(r).toMatchObject({ kind: "result", text: "EXPLORE OUTPUT" });
    expect(f.calls.init).toBe(0);
  });
});

describe("failed-init policy (E16, E17)", () => {
  const failing = () => fakeDriver({ status: () => status({ ready: false }), init: async () => ({ kind: "error", code: "exit-nonzero", reason: "disk full" }) });
  const settle = () => new Promise((r) => setTimeout(r, 5));

  it("E16: failed 4 min ago → NO retry, guidance returned", async () => {
    let t = 1_000_000;
    const f = failing();
    const lc = createLifecycle(f.d, { now: () => t });
    await lc.explore(CWD, "x"); // schedules init #1
    await settle();
    expect(lc.stateOf(CWD).failures).toBe(1);
    t += 4 * 60_000;
    const r = await lc.explore(CWD, "x");
    expect(f.calls.init).toBe(1);
    expect(r.kind).toBe("init-failed");
  });

  it("E17: failed 6 min ago → exactly ONE retry; a second failure is recorded, surfaced, never retried again", async () => {
    let t = 1_000_000;
    const f = failing();
    const lc = createLifecycle(f.d, { now: () => t });
    await lc.explore(CWD, "x");
    await settle();
    t += 6 * 60_000;
    const retry = await lc.explore(CWD, "x");
    expect(retry.kind).toBe("building");
    await settle();
    expect(f.calls.init).toBe(2);
    expect(lc.stateOf(CWD)).toMatchObject({ failures: 2, lastError: "disk full" });
    t += 60 * 60_000; // however long we wait
    const latched = await lc.explore(CWD, "x");
    expect(latched.kind).toBe("init-failed");
    expect(latched.text).toMatch(/disk full/);
    expect(f.calls.init).toBe(2); // latched: no per-explore spawn loop
  });

  it("a lock held by another process is not counted as our failure", async () => {
    const f = fakeDriver({ status: () => status({ ready: false }), init: async () => ({ kind: "error", code: "lock-held", reason: "locked" }) });
    const lc = createLifecycle(f.d);
    await lc.explore(CWD, "x");
    await settle();
    expect(lc.stateOf(CWD).failures).toBe(0);
  });
});

describe("freshness reconcile (task 3.7)", () => {
  it("out-of-band changes (pendingTotal>0) are synced before the query", async () => {
    const order: string[] = [];
    const f = fakeDriver({
      status: () => status({ pendingTotal: 2 }),
      sync: async () => { order.push("sync"); return ok(undefined); },
      explore: async () => { order.push("explore"); return ok("OUT"); },
    });
    const r = await createLifecycle(f.d).explore(CWD, "foo");
    expect(order).toEqual(["sync", "explore"]);
    expect(r.details).toMatchObject({ reconciled: true, stale: false });
  });
  it("no pending changes → no sync", async () => {
    const f = fakeDriver();
    await createLifecycle(f.d).explore(CWD, "foo");
    expect(f.calls.sync).toBe(0);
  });
  it("a reconcile that exceeds its budget degrades to the stale index instead of erroring", async () => {
    const f = fakeDriver({ status: () => status({ pendingTotal: 1 }), sync: () => new Promise<R<void>>(() => {}) });
    const r = await createLifecycle(f.d, { reconcileBudgetMs: 30 }).explore(CWD, "foo");
    expect(r.kind).toBe("result");
    expect(r.details.stale).toBe(true);
    expect(r.text).toMatch(/slightly stale/);
  });
  it("a failed reconcile also degrades to stale", async () => {
    const f = fakeDriver({ status: () => status({ pendingTotal: 1 }), sync: async () => ({ kind: "error", code: "exit-nonzero", reason: "x" }) });
    const r = await createLifecycle(f.d).explore(CWD, "foo");
    expect(r.kind).toBe("result");
    expect(r.details.stale).toBe(true);
  });
});
