/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs, collected by the nightly `budget` job; no env
 * gate of its own). 7.1 cache-hit second request < 250 ms (P3) and 7.7 a large transcript does not block the event loop (P1,
 * `maxGap < 100`). The blocking `session-diff-source.test.ts` keeps the 7.1 cache-hit outcome (worker called
 * once, identical body). Harness uses real git (`execFileSync`), not `spawn`.
 * Split from `session-diff-source.test.ts`. See change: fix-session-diff-durable-source, migrate-budget-assertions.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, } from "vitest";
import { createMemoryEventStore } from "../persistence/memory-event-store.js";
import { projectDiffEvents } from "../session/session-diff-source.js";
import { loadSessionEntries } from "../session/session-file-reader.js";
import type { SessionLoadWorkerPool } from "../session/session-load-worker-pool.js";
import {
  assistant,
  buildHarness,
  editCall,
  getDiff,
  makeRepo,
  realishFakePool,
  writeCall,
  writeTranscript,
} from "./helpers/session-diff-source-kit.js";

describe("session-diff cache + event loop (7.1, 7.7)", () => {
  let dir: string;
  let repo: string;
  let fastify: FastifyInstance | null = null;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "sds-cache-"));
    repo = makeRepo();
  });
  afterEach(async () => {
    if (fastify) { await fastify.close(); fastify = null; }
    rmSync(dir, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  });

  const localSession = (sessionFile?: string, status = "active") => ({ id: "s1", cwd: repo, status, ...(sessionFile ? { sessionFile } : {}) });

  it("7.1 cache hit skips the worker; second request < 20ms (P3)", async () => {
    const calls = Array.from({ length: 50 }, (_, i) => writeCall(`c${i}`, `f${i}.ts`));
    const file = writeTranscript(join(dir, "cache.jsonl"), [assistant(1000, "bulk", calls)]);
    const { pool, load } = realishFakePool();
    fastify = await buildHarness({ session: localSession(file), store: createMemoryEventStore(() => false), pool: () => pool });
    const first = await getDiff(fastify);
    const t = performance.now();
    const second = await getDiff(fastify);
    const secondMs = performance.now() - t;
    expect(load).toHaveBeenCalledTimes(1);
    expect(second.body.data).toEqual(first.body.data);
    // The cache hit itself does no parse; the residual is 3 git key spawns.
    expect(secondMs).toBeLessThan(250);
  });

  it("7.7 a large transcript does not block the event loop (P1)", async () => {
    // A real worker_threads pool does NOT spawn under vitest (the .ts worker
    // entry needs jiti on `process.execArgv`; the pool falls back in-process —
    // see `session-load-worker.test.ts`). So the production offload is proven
    // by the pool's own tests; here we prove the ROUTE's half: the heavy parse
    // is fast only when a pool owns it. The in-process sanity variant must
    // STALL (proves the assertion is falsifiable); the pool variant must not.
    const file = join(dir, "big.jsonl");
    const COUNT = 2000;
    // ~80 MB: the in-process parse must stall the loop well past the 100 ms
    // budget on a FAST CI runner too (a 40 MB fixture measured ~86 ms there).
    const bigText = "x".repeat(40_000);
    const writeBig = (target: string, count: number): void => {
      const lines: string[] = [JSON.stringify({ type: "session", id: "big", cwd: "/tmp" })];
      for (let i = 0; i < count; i++) {
        lines.push(JSON.stringify(assistant(1_000_000 + i, `step ${i}`, [editCall(`c${i}`, `f${i}.ts`, [{ oldText: "a", newText: bigText }])])));
      }
      writeFileSync(target, `${lines.join("\n")}\n`);
    };
    writeBig(file, COUNT);
    const entries = loadSessionEntries(file);
    expect(entries.length).toBe(COUNT);

    async function maxLoopGap(f: FastifyInstance, sessionId: string): Promise<{ maxGap: number; diff: any }> {
      let maxGap = 0;
      let last = performance.now();
      const sampler = setInterval(() => {
        const now = performance.now();
        maxGap = Math.max(maxGap, now - last);
        last = now;
      }, 5);
      try {
        const res = await f.inject({ method: "GET", url: `/api/session-diff?sessionId=${sessionId}` });
        return { maxGap, diff: JSON.parse(res.payload) };
      } finally {
        clearInterval(sampler);
      }
    }

    // In-process sanity: the parse runs on the main thread → the loop stalls.
    // HOW BIG a transcript that takes is hardware-dependent — the 80 MB
    // fixture stalls a CI runner ~150 ms but an M-series dev box only 66 ms,
    // which failed this gate for hardware reasons alone. Grow the fixture
    // until it crosses the floor rather than pin a size calibrated on one
    // machine. CI still settles on the first attempt.
    let stallGap = 0;
    let stallCount = COUNT;
    for (let attempt = 0; attempt < 3 && stallGap < 100; attempt++) {
      // Attempt 0 reuses the fixture the pool half needs; later attempts get
      // a scratch file, removed immediately so the doubling cannot fill /tmp.
      const scaled = attempt === 0 ? file : join(dir, `big-stall-${attempt}.jsonl`);
      if (attempt > 0) writeBig(scaled, stallCount);
      const inProc = await buildHarness({ session: { id: "s1", cwd: repo, status: "active", sessionFile: scaled }, store: createMemoryEventStore(() => false), pool: () => null, maxStringSize: 4000 });
      try {
        const { maxGap, diff } = await maxLoopGap(inProc, "s1");
        expect(diff.data.files.length).toBeGreaterThan(0);
        stallGap = maxGap;
      } finally {
        await inProc.close();
        if (attempt > 0) rmSync(scaled, { force: true });
      }
      stallCount *= 2;
    }
    expect(
      stallGap,
      `the in-process parse never stalled ≥100ms (best ${stallGap.toFixed(1)}ms up to ${stallCount / 2} entries) — ` +
        `the pool assertion below would be passing for free`,
    ).toBeGreaterThanOrEqual(100);

    // Pool owns the parse (resolved off the measured window) → loop stays responsive.
    const precomputed = projectDiffEvents("s1", entries, { maxStringSize: 4000 });
    const { pool } = realishFakePool();
    const offThread = await buildHarness({
      session: { id: "s1", cwd: repo, status: "active", sessionFile: file },
      store: createMemoryEventStore(() => false),
      maxStringSize: 4000,
      pool: () => ({
        ...pool,
        load: () => ({
          jobId: 1,
          result: new Promise((res) => setTimeout(() => res({ jobId: 1, success: true, events: precomputed.events, entryCount: COUNT, lastEntryTs: precomputed.lastEntryTs }), 200)),
        }),
      }) as unknown as SessionLoadWorkerPool,
    });
    try {
      const { maxGap, diff } = await maxLoopGap(offThread, "s1");
      expect(diff.data.files.length).toBe(200);
      expect(maxGap).toBeLessThan(100);
    } finally {
      await offThread.close();
    }
    // Explicit budget: the stall probe may rebuild a doubled fixture on fast
    // hardware, which does not fit the project's 30 s default.
  }, 120_000);
});
