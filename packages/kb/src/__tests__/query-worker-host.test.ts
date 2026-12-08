// Tests for change: bound-kb-proximity-search — the kb query worker host
// lifecycle (design D6–D9). Folded from
// openspec/changes/bound-kb-proximity-search/test-plan.md (#W1–#W5, #W8,
// #W10–#W15, #W17, #W19). The latency / lag bounds of W1, W5, W5b, W13 live in
// query-worker-host.budget.test.ts. Exemplars:
// packages/server/src/attachments/__tests__/fit-worker-pool.test.ts (+ -fallback).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createQueryWorkerHost, queryWorkerHost, setQueryWorkerHost } from "../query-worker-host.js";
import { alive, exitOf, FAKE, inProc, sleep, spy, useQueryWorkerHosts, warm, workerOf } from "./helpers/query-worker-host-harness.js";

// Count Worker constructions and observe each worker's exit / terminate calls (spy lives in the harness).
vi.mock("node:worker_threads", async (importOriginal) =>
  (await import("./helpers/query-worker-host-harness.js")).mockWorkerThreads(await importOriginal()));

const { hosts, mk } = useQueryWorkerHosts(createQueryWorkerHost);

describe("abort / deadline", () => {
  it("W1: abort during a non-interruptible op resolves cancelled at once, never blocks, next op on a fresh worker", async () => {
    const h = mk();
    await warm(h);
    const ac = new AbortController();
    const p = h.run({ op: "sleepNative", ms: 5000 }, { signal: ac.signal, inProcess: inProc() });
    await sleep(200);
    ac.abort();
    const r = await p;
    expect(r.kind).toBe("cancelled");
    const next = await h.run({ op: "ping" }, { inProcess: inProc() });
    expect(next.kind).toBe("ok");
    expect(spy.created).toHaveLength(2);
  }, 15_000);

  it("W2: abort during a JS-bound op → cancelled and the abandoned worker is terminated and exits", async () => {
    const h = mk();
    await warm(h);
    const ac = new AbortController();
    const p = h.run({ op: "spin", ms: 5000 }, { signal: ac.signal, inProcess: inProc() });
    await sleep(200);
    ac.abort();
    expect((await p).kind).toBe("cancelled");
    await exitOf(0);
    expect(spy.created[0].terminateCalls).toBe(1); // the host terminated it; not the 5 s spin ending by itself
  }, 15_000);

  it("W3: aborting the in-flight request moves the queued one to a fresh worker", async () => {
    const h = mk();
    const first = await warm(h);
    const ac = new AbortController();
    const a = h.run({ op: "sleepNative", ms: 3000 }, { signal: ac.signal, inProcess: inProc() });
    const b = h.run({ op: "search" }, { inProcess: inProc() });
    await sleep(100);
    ac.abort();
    expect((await a).kind).toBe("cancelled");
    const rb = await b;
    expect(rb.kind).toBe("ok");
    expect(workerOf((rb as { value: unknown }).value)).not.toBe(first);
  }, 15_000);

  it("W4: aborting a queued request leaves the in-flight one on its worker; nothing terminated", async () => {
    const h = mk();
    const first = await warm(h);
    const ac = new AbortController();
    let aSettled = false;
    const a = h.run({ op: "sleepNative", ms: 1000 }, { inProcess: inProc() }).then((r) => { aSettled = true; return r; });
    const b = h.run({ op: "search" }, { signal: ac.signal, inProcess: inProc() });
    await sleep(50);
    ac.abort();
    expect((await b).kind).toBe("cancelled");
    expect(aSettled).toBe(false); // cancelled while the in-flight request is still running
    const ra = await a;
    expect(ra.kind).toBe("ok");
    expect(workerOf((ra as { value: unknown }).value)).toBe(first);
    expect(spy.created.reduce((n, c) => n + c.terminateCalls, 0)).toBe(0);
  }, 15_000);

  it("W5: at most two abandoned workers; a 4th call waits for one, honours abort and its deadline from enqueue", async () => {
    const h = mk();
    let maxAlive = 0;
    const probe = setInterval(() => { maxAlive = Math.max(maxAlive, alive()); }, 10);
    try {
      for (let i = 0; i < 3; i++) {
        const ac = new AbortController();
        const p = h.run({ op: "sleepNative", ms: 4000 }, { signal: ac.signal, inProcess: inProc() });
        await sleep(i === 2 ? 0 : 300); // calls 1–2 dispatch; call 3 is cap-blocked
        ac.abort();
        expect((await p).kind).toBe("cancelled");
      }
      // variant 1: abort while cap-blocked → cancelled at once
      const ac = new AbortController();
      const v1 = h.run({ op: "search" }, { signal: ac.signal, inProcess: inProc() });
      ac.abort();
      expect((await v1).kind).toBe("cancelled");
      // variant 2: deadline runs from enqueue while cap-blocked
      const t1 = Date.now();
      const v2 = await h.run({ op: "search" }, { timeoutMs: 1000, inProcess: inProc() });
      expect(v2).toEqual({ kind: "timeout", seconds: 1 });
      expect(Date.now() - t1).toBeGreaterThanOrEqual(900);
      // the 4th call waits for a dying worker to exit, then succeeds
      const r4 = await h.run({ op: "search" }, { inProcess: inProc() });
      expect(r4.kind).toBe("ok");
    } finally {
      clearInterval(probe);
    }
    expect(maxAlive).toBeLessThanOrEqual(3); // 2 dying + 1 live
  }, 20_000);

  it("W5b: a cap-blocked request keeps its enqueue deadline after it is finally dispatched", async () => {
    const h = mk();
    for (let i = 0; i < 2; i++) {
      const ac = new AbortController();
      const p = h.run({ op: "sleepNative", ms: 1300 }, { signal: ac.signal, inProcess: inProc() });
      await sleep(300);
      ac.abort();
      expect((await p).kind).toBe("cancelled");
    }
    const r = await h.run({ op: "sleepNative", ms: 3000 }, { timeoutMs: 1500, inProcess: inProc() });
    expect(r).toEqual({ kind: "timeout", seconds: 2 });
  }, 20_000);

  it("W15b: a request the worker cannot receive (non-cloneable) rejects and does not wedge the worker", async () => {
    const h = mk();
    await warm(h);
    await expect(h.run({ op: "search", fn: () => 1 }, { inProcess: inProc() })).rejects.toThrow();
    expect((await h.run({ op: "ping" }, { inProcess: inProc() })).kind).toBe("ok");
    expect(spy.created).toHaveLength(1);
  });

  it("W8: a queued request's deadline starts at its own dispatch", async () => {
    const h = mk({ timeoutMs: 2000 });
    await warm(h);
    const a = h.run({ op: "sleepNative", ms: 1500 }, { inProcess: inProc() });
    const b = h.run({ op: "sleepNative", ms: 800 }, { inProcess: inProc() });
    expect((await a).kind).toBe("ok");
    expect((await b).kind).toBe("ok");
  }, 15_000);
});

describe("fallback / start", () => {
  it("W10: load-failed disables the worker for the process; one warn names the reason", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = mk({ workerData: { loadFailed: "boom" } });
    for (let i = 0; i < 3; i++) expect(await h.run({ op: "search" }, { inProcess: () => "in-process" })).toEqual({ kind: "ok", value: "in-process" });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("load-failed: boom");
    expect(spy.created).toHaveLength(1);
  });

  it("W11: KB_QUERY_WORKER=0 never spawns; one warn says disabled", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("KB_QUERY_WORKER", "0"); // the kb-extension vitest project sets it globally; here it is explicit
    const h = createQueryWorkerHost({ workerUrl: FAKE }); // env-driven
    hosts.push(h);
    expect(process.env.KB_QUERY_WORKER).toBe("0");
    for (let i = 0; i < 2; i++) expect(await h.run({ op: "search" }, { inProcess: () => "in-process" })).toEqual({ kind: "ok", value: "in-process" });
    expect(spy.created).toHaveLength(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("disabled");
  });

  it("W12: start-timeout → in-process, cooldown, one retry, then disabled", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = mk({ startTimeoutMs: 200, cooldownMs: 300, workerData: { never: true } });
    const ip = () => "in-process";
    expect((await h.run({ op: "search" }, { inProcess: ip })).kind).toBe("ok"); // 1: start → timeout → in-process
    expect(spy.created).toHaveLength(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("start-timeout");
    expect(await h.run({ op: "search" }, { inProcess: ip })).toEqual({ kind: "ok", value: "in-process" }); // 2: cooldown
    expect(spy.created).toHaveLength(1);
    await sleep(350);
    expect(await h.run({ op: "search" }, { inProcess: ip })).toEqual({ kind: "ok", value: "in-process" }); // 3: one more attempt
    expect(spy.created).toHaveLength(2);
    expect(await h.run({ op: "search" }, { inProcess: ip })).toEqual({ kind: "ok", value: "in-process" }); // 4: disabled
    expect(spy.created).toHaveLength(2);
    expect(warn).toHaveBeenCalledTimes(1);
  }, 15_000);

  it("W12 variant: ready on the 2nd attempt → call 3 is served off-thread", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const shared = new SharedArrayBuffer(8);
    const h = mk({ startTimeoutMs: 200, cooldownMs: 300, workerData: { readyOnAttempt: 2, shared } });
    expect(await h.run({ op: "search" }, { inProcess: () => "in-process" })).toEqual({ kind: "ok", value: "in-process" });
    await sleep(350);
    const r3 = await h.run({ op: "search" }, { inProcess: () => "in-process" });
    expect(r3.kind).toBe("ok");
    expect((r3 as unknown as { value: { op: string } }).value.op).toBe("search");
  }, 15_000);

  it("W13: abort during start → cancelled, not a start failure; late ready ignored", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = mk({ startTimeoutMs: 2000, workerData: { readyDelayMs: 400 } });
    const ac = new AbortController();
    const p = h.run({ op: "search" }, { signal: ac.signal, inProcess: inProc() });
    await sleep(100);
    ac.abort();
    expect((await p).kind).toBe("cancelled");
    const r2 = await h.run({ op: "search" }, { inProcess: () => "in-process" });
    expect((r2 as unknown as { value: { op: string } }).value.op).toBe("search");
    expect(spy.created).toHaveLength(2);
    expect(warn).not.toHaveBeenCalled();
  }, 15_000);
});

describe("crash / errors / lifecycle", () => {
  it("W14a: a crash after ready is retried once on a fresh worker; queued requests follow", async () => {
    const shared = new SharedArrayBuffer(8);
    const h = mk({ workerData: { crash: "first", shared } });
    const ip = vi.fn(() => "in-process");
    const rs = await Promise.all([h.run({ op: "search" }, { inProcess: ip }), h.run({ op: "search" }, { inProcess: ip }), h.run({ op: "search" }, { inProcess: ip })]);
    for (const r of rs) expect((r as unknown as { value: { op: string } }).value.op).toBe("search");
    expect(spy.created).toHaveLength(2);
    expect(ip).not.toHaveBeenCalled();
  }, 15_000);

  it("W14b: a worker crashing on every op → failed (never in-process); after 3 crashes, in-process + one warn", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = mk({ workerData: { crash: "always" } });
    const ip = vi.fn(() => "in-process");
    expect(await h.run({ op: "search" }, { inProcess: ip })).toEqual({ kind: "failed" }); // crashes 1 + 2
    expect(ip).not.toHaveBeenCalled();
    expect(await h.run({ op: "search" }, { inProcess: ip })).toEqual({ kind: "failed" }); // crash 3 → disabled, not re-run
    expect(ip).not.toHaveBeenCalled();
    expect(await h.run({ op: "search" }, { inProcess: ip })).toEqual({ kind: "ok", value: "in-process" });
    expect(warn).toHaveBeenCalledTimes(1);
  }, 15_000);

  it("W14c: a crash-retried request whose replacement worker fails to start fails — never runs in-process", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const shared = new SharedArrayBuffer(8);
    const h = mk({ startTimeoutMs: 300, workerData: { crash: "first", readyOnAttempt: 1, shared } });
    const ip = vi.fn(() => "in-process");
    expect(await h.run({ op: "search" }, { inProcess: ip })).toEqual({ kind: "failed" });
    expect(ip).not.toHaveBeenCalled();
  }, 15_000);

  it("W15: an op error rejects with the message; no new worker, no crash counted", async () => {
    const h = mk();
    await warm(h);
    await expect(h.run({ op: "throw", message: "bad fts syntax" }, { inProcess: inProc() })).rejects.toThrow("bad fts syntax");
    for (let i = 0; i < 3; i++) await expect(h.run({ op: "throw", message: "x" }, { inProcess: inProc() })).rejects.toThrow("x");
    expect((await h.run({ op: "ping" }, { inProcess: inProc() })).kind).toBe("ok"); // 3 "crashes" would have disabled it
    expect(spy.created).toHaveLength(1);
  });

  it("W17: a database that vanished before the worker opened it → empty result, no crash, no warn", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = createQueryWorkerHost({ useWorker: true }); // the real query-worker.mjs
    hosts.push(h);
    const dir = mkdtempSync(join(tmpdir(), "kb-qw-gone-"));
    try {
      const ip = vi.fn(() => "in-process");
      const r = await h.run({ op: "search", dbPath: join(dir, "index.db"), query: "anything", opts: {} }, { inProcess: ip });
      expect(r).toEqual({ kind: "ok", value: [] });
      const r2 = await h.run({ op: "search", dbPath: join(dir, "index.db"), query: "x", opts: {} }, { inProcess: ip });
      expect(r2).toEqual({ kind: "ok", value: [] });
      expect(ip).not.toHaveBeenCalled();
      expect(spy.created).toHaveLength(1);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);

  it("W19: an idle worker is retired by the host (not a crash); the next call gets a new worker", async () => {
    const h = mk({ idleMs: 200 });
    await warm(h);
    await sleep(400);
    expect(spy.created[0].terminateCalls).toBe(1);
    expect(spy.created[0].exited).toBe(true);
    const r = await h.run({ op: "ping" }, { inProcess: inProc() });
    expect(r.kind).toBe("ok");
    expect(spy.created).toHaveLength(2);
    // three idle retires never accumulate into a crash-disable
    for (let i = 0; i < 3; i++) {
      await sleep(400);
      expect((await h.run({ op: "ping" }, { inProcess: () => "in-process" })).kind).toBe("ok");
    }
    expect(spy.created).toHaveLength(5);
  }, 15_000);
});

describe("process-wide host (K6.2)", () => {
  it("is held on a globalThis Symbol.for key: set/get round-trip, null resets, previous returned", () => {
    const key = Symbol.for("pi-dashboard.kb.queryWorkerHost");
    const g = globalThis as Record<symbol, unknown>;
    const fake = createQueryWorkerHost({ workerUrl: FAKE, useWorker: false });
    const prev = setQueryWorkerHost(fake);
    try {
      expect(g[key]).toBe(fake);
      expect(queryWorkerHost()).toBe(fake);
      expect(setQueryWorkerHost(null)).toBe(fake);
      expect(g[key]).toBeNull();
      const lazy = queryWorkerHost();
      expect(g[key]).toBe(lazy);
      expect(queryWorkerHost()).toBe(lazy);
    } finally {
      setQueryWorkerHost(prev);
    }
  });
});
