// Host options the kernel needs (change: context-manager-kernel, task 8.0e): `workerOnly`
// (never `inProcess`; unavailable worker → `{kind:"failed", reason}`), `owner` +
// `release(owner)` (cancels only that owner's work), and the worker `fetch` op's
// `neighbors` variant. Exemplar: query-worker-host.test.ts (fake worker variants).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { indexSource } from "../indexer.js";
import { runQuery } from "../query-worker-entry.js";
import { createQueryWorkerHost, type QueryWorkerHost, type QueryWorkerHostOptions } from "../query-worker-host.js";
import { SqliteFtsStore } from "../sqlite-store.js";

const FAKE = new URL("./helpers/fake-query-worker.mjs", import.meta.url);
const hosts: QueryWorkerHost[] = [];
const mk = (o: QueryWorkerHostOptions = {}) => {
  const h = createQueryWorkerHost({ workerUrl: FAKE, useWorker: true, ...o });
  hosts.push(h);
  return h;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const never = () => { throw new Error("in-process fallback taken"); };
afterEach(async () => {
  for (const h of hosts.splice(0)) h.shutdown();
  vi.restoreAllMocks();
  await sleep(50);
});

describe("workerOnly", () => {
  it("kill switch: failed with reason `disabled`, inProcess never called, no fallback warning", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const inProcess = vi.fn(() => "in-process");
    const r = await mk({ useWorker: false }).run({ op: "search" }, { workerOnly: true, inProcess });
    expect(r).toEqual({ kind: "failed", reason: "disabled" });
    expect(inProcess).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    // the same host still honours the fallback for a call without workerOnly
    expect(await mk({ useWorker: false }).run({ op: "search" }, { inProcess })).toEqual({ kind: "ok", value: "in-process" });
  });

  it("load failure: failed with a `load-failed` reason, later calls too", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = mk({ workerData: { loadFailed: "boom" } });
    const first = await h.run({ op: "search" }, { workerOnly: true, inProcess: never });
    expect(first).toMatchObject({ kind: "failed", reason: "load-failed: boom" });
    expect(await h.run({ op: "search" }, { workerOnly: true, inProcess: never })).toMatchObject({ kind: "failed", reason: "load-failed: boom" });
  });

  it("start timeout and its cooldown: failed with the `start-timeout` reason; nothing runs in-process", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = mk({ startTimeoutMs: 150, cooldownMs: 5000, workerData: { never: true } });
    expect(await h.run({ op: "search" }, { workerOnly: true, inProcess: never })).toMatchObject({ kind: "failed", reason: "start-timeout" });
    expect(await h.run({ op: "search" }, { workerOnly: true, inProcess: never })).toMatchObject({ kind: "failed", reason: "start-timeout" });
  });

  it("a healthy worker serves a workerOnly call, with or without an inProcess", async () => {
    const h = mk();
    expect((await h.run({ op: "ping" }, { workerOnly: true })).kind).toBe("ok");
    expect((await h.run({ op: "ping" }, { workerOnly: true, inProcess: never })).kind).toBe("ok");
  });

  it("three crashes disable the worker; the reason names the crash count, not `query worker`", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = mk({ workerData: { crash: "always" } });
    for (let i = 0; i < 3; i++) {
      const r = await h.run({ op: "search" }, { workerOnly: true, inProcess: never });
      expect(r.kind).toBe("failed");
    }
    expect(await h.run({ op: "search" }, { workerOnly: true, inProcess: never })).toEqual({ kind: "failed", reason: "crashed 3 times" });
  }, 20_000);
});

describe("owner / release(owner)", () => {
  it("cancels only that owner's queued and in-flight requests; others run (on a fresh worker if the live one was abandoned)", async () => {
    const h = mk();
    const a = {};
    const b = {};
    expect((await h.run({ op: "ping" }, { inProcess: never })).kind).toBe("ok"); // warm
    const aFlight = h.run({ op: "sleepNative", ms: 1500 }, { owner: a, inProcess: never });
    const aQueued = h.run({ op: "ping" }, { owner: a, inProcess: never });
    const bQueued = h.run({ op: "ping" }, { owner: b, inProcess: never });
    const bAnon = h.run({ op: "ping" }, { inProcess: never });
    await sleep(100);
    h.release(a);
    expect((await aFlight).kind).toBe("cancelled");
    expect((await aQueued).kind).toBe("cancelled");
    expect((await bQueued).kind).toBe("ok");
    expect((await bAnon).kind).toBe("ok");
  }, 15_000);

  it("releasing an owner with no work leaves the worker and everyone else's in-flight request alone", async () => {
    const h = mk();
    const worker = (v: unknown) => (v as { worker: number }).worker;
    const warm = await h.run({ op: "ping" }, { inProcess: never });
    const flight = h.run({ op: "sleepNative", ms: 300 }, { owner: {}, inProcess: never });
    await sleep(50);
    h.release({}); // an owner with nothing queued or in flight
    const r = await flight;
    expect(r.kind).toBe("ok");
    expect(worker((r as { value: unknown }).value)).toBe(worker((warm as { value: unknown }).value));
  });
});

describe("fetch op `neighbors` variant", () => {
  it("runQuery returns store.neighbors(node, depth) for it", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "kb-neighbors-"));
    try {
      mkdirSync(join(tmp, "docs"), { recursive: true });
      writeFileSync(join(tmp, "docs", "a.md"), "# A\nSee [b](b.md) for the details of the refresh flow, a body long enough to stay its own chunk after the merge pass.\n");
      writeFileSync(join(tmp, "docs", "b.md"), "# B\nThe refresh flow details, a body long enough to stay its own chunk after the minimum-size merge pass of the chunker.\n");
      const store = new SqliteFtsStore(join(tmp, "kb.db"));
      store.init();
      await indexSource(store, { root: "docs", dir: join(tmp, "docs") });
      const expected = store.neighbors("a.md", 2);
      expect(expected.length).toBeGreaterThan(0);
      expect(runQuery(store, { op: "fetch", dbPath: join(tmp, "kb.db"), neighbors: { node: "a.md", depth: 2 } })).toEqual(expected);
      store.close();
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
