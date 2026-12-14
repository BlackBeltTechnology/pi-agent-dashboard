/**
 * A `busy` init (a live writer elsewhere holds the index) is not a failure and never latches the project.
 * Also pins the CODEGRAPH_DIR-aware write exclusion. See change: codegraph-project-config-wizard (task 5.5, 5.12; test-plan X3).
 */
import { afterEach, describe, expect, it } from "vitest";
import { createLifecycle, isSourceWrite, type LifecycleDriver } from "../lifecycle.js";

type R<T> = { kind: "ok"; value: T } | { kind: "error"; code: string; reason: string; pid?: number; holder?: string };
const ok = <T,>(value: T): R<T> => ({ kind: "ok", value });
const notReady = ok({ initialized: false, ready: false, rebuildInProgress: false, pendingTotal: 0, state: null });

function fakeDriver(initResults: Array<() => Promise<R<void>>>) {
  const calls = { init: 0 };
  const d = {
    resolve: async () => ({ kind: "ok", binary: {}, rejected: [] }),
    status: async () => notReady,
    init: async () => {
      const next = initResults[Math.min(calls.init, initResults.length - 1)]!;
      calls.init++;
      return next();
    },
    sync: async () => ok(undefined),
    explore: async () => ok("EXPLORE"),
    writerBusy: () => false,
  } as unknown as LifecycleDriver;
  return { d, calls };
}

const CWD = process.cwd();
const settle = () => new Promise((r) => setTimeout(r, 10));
const BUSY: R<void> = { kind: "error", code: "busy", reason: "CodeGraph is busy: another writer (pid 4321, rebuild mode) still holds the index lock.", pid: 4321, holder: "short-lived" };

describe("busy init (X3)", () => {
  it("`init` ending busy leaves failures unchanged and does not latch: a later call starts `init` again", async () => {
    const { d, calls } = fakeDriver([async () => BUSY, async () => ok(undefined)]);
    const lc = createLifecycle(d);

    const first = await lc.explore(CWD, "q");
    expect(first.kind).toBe("building");
    await settle();
    expect(calls.init).toBe(1);
    expect(lc.stateOf(CWD)).toMatchObject({ initRunning: false, failures: 0 });
    expect(lc.stateOf(CWD).lastError).toBeUndefined();

    const second = await lc.explore(CWD, "q");
    expect(second.kind).toBe("building");
    expect(second.details.initScheduled).toBe(true);
    await settle();
    expect(calls.init).toBe(2);
  });

  it("repeated busy never reaches the init-failed outcome", async () => {
    const { d, calls } = fakeDriver([async () => BUSY]);
    const lc = createLifecycle(d);
    for (let i = 0; i < 4; i++) {
      const r = await lc.explore(CWD, "q");
      expect(r.kind).toBe("building");
      await settle();
    }
    expect(calls.init).toBe(4);
    expect(lc.stateOf(CWD).failures).toBe(0);
  });

  it("a genuine failure still counts (the busy carve-out is narrow)", async () => {
    const { d } = fakeDriver([async () => ({ kind: "error", code: "exit-nonzero", reason: "boom" })]);
    const lc = createLifecycle(d);
    await lc.explore(CWD, "q");
    await settle();
    expect(lc.stateOf(CWD)).toMatchObject({ failures: 1, lastError: "boom" });
  });
});

describe("CODEGRAPH_DIR-aware write exclusion", () => {
  const prev = process.env.CODEGRAPH_DIR;
  afterEach(() => {
    if (prev === undefined) delete process.env.CODEGRAPH_DIR;
    else process.env.CODEGRAPH_DIR = prev;
  });

  it("a custom single-segment CODEGRAPH_DIR is excluded; an unsafe value falls back to `.codegraph`", () => {
    process.env.CODEGRAPH_DIR = "cg-data";
    expect(isSourceWrite(CWD, "cg-data/codegraph.db")).toBe(false);
    expect(isSourceWrite(CWD, "src/a.ts")).toBe(true);
    process.env.CODEGRAPH_DIR = "../evil";
    expect(isSourceWrite(CWD, ".codegraph/codegraph.db")).toBe(false);
  });
});
