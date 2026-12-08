// @vitest-environment node
/**
 * The REAL triage worker (`triage-worker.mjs`) behind the stale summary: event-loop freedom, the 10 s deadline,
 * single-flight, failure backoff and a failing count.
 * Folded from openspec/changes/redesign-kb-folder-page-and-stale-resolver/test-plan.md: #P1 #P2 #P3 #P4 #X10.
 * Exemplar: reindex-worker.test.ts (real worker, injectable factory), packages/shared git-shim for the slow `git`.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { cleanupGitShims, makeGitShim, makeSlowGitShim } from "@blackbelt-technology/pi-dashboard-shared/test-support/git-shim.js";
import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTriageRunner, TriageTimeoutError, type TriageWorkerLike } from "../triage-runner.js";
import { makeStaleRepo } from "./helpers/stale-fixture.js";
import { buildStaleApp, type StaleApp } from "./helpers/stale-harness.js";

const roots: string[] = [];
const apps: StaleApp[] = [];
const NEVER = "987654"; // `sleep 987654`: a git that never returns, findable by its argv
afterEach(async () => {
  vi.useRealTimers();
  for (const a of apps.splice(0)) await a.app.close();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
  cleanupGitShims();
  try {
    execFileSync("pkill", ["-f", `sleep ${NEVER}`], { stdio: "ignore" });
  } catch {
    // none left
  }
});
const tmp = (): string => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "kb-triage-")));
  roots.push(d);
  return d;
};
const build = (o: Parameters<typeof buildStaleApp>[0]): StaleApp => {
  const a = buildStaleApp(o);
  apps.push(a);
  return a;
};
const WORKER = new URL("../triage-worker.mjs", import.meta.url);

/** A real worker thread for `workerData`, `git` resolved through `shimDir`; counts spawns and watches terminate / exit. */
function spyingFactory(opts: { shimDir?: string; url?: URL } = {}) {
  const seen = { spawned: 0, terminated: 0, exits: [] as number[] };
  const factory = (data: { cwd: string }): TriageWorkerLike => {
    seen.spawned++;
    const env = opts.shimDir ? { ...process.env, PATH: `${opts.shimDir}${delimiter}${process.env.PATH ?? ""}` } : process.env;
    const w = new Worker(opts.url ?? WORKER, { execArgv: [], workerData: data, env });
    w.on("exit", (c) => seen.exits.push(c));
    const terminate = w.terminate.bind(w);
    w.terminate = () => {
      seen.terminated++;
      return terminate();
    };
    return w as unknown as TriageWorkerLike;
  };
  return { seen, factory };
}
const childAlive = (): boolean => {
  try {
    execFileSync("pgrep", ["-f", `sleep ${NEVER}`], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

describe("P1 the event loop stays free while a count runs", () => {
  it("200 stale rows, git sleeping 40 ms per call, /api/health every 20 ms: p95 < 250 ms for the whole count", async () => {
    const { cwd } = makeStaleRepo(tmp(), { agentsFiles: 20, rows: 200, commit: false });
    const shim = makeSlowGitShim(40);
    const { factory } = spyingFactory({ shimDir: shim });
    const runner = createTriageRunner({ workerFactory: factory, deadlineMs: 60_000 });
    const app = Fastify();
    app.get("/api/health", async () => ({ ok: true }));
    const latencies: number[] = [];
    let counting = true;
    const probe = (async () => {
      while (counting) {
        const t = performance.now();
        await app.inject({ method: "GET", url: "/api/health" });
        latencies.push(performance.now() - t);
        await new Promise((r) => setTimeout(r, 20));
      }
    })();
    const t0 = Date.now();
    const counts = await runner.run(cwd);
    counting = false;
    await probe;
    await app.close();
    expect(counts.stale).toBe(200);
    expect(Date.now() - t0).toBeGreaterThan(4000); // the slow git really was in play
    const sorted = [...latencies].sort((a, b) => a - b);
    expect(sorted.length).toBeGreaterThan(50);
    expect(sorted[Math.floor(sorted.length * 0.95)]).toBeLessThan(250);
  }, 90_000);
});

describe("P2 a git that never returns", () => {
  it("answers 504 within 10.5 s, terminates the worker, and leaves no git child alive 6 s later", async () => {
    const { cwd } = makeStaleRepo(tmp(), { agentsFiles: 3, rows: 6, commit: false });
    const shim = makeGitShim(`exec sleep ${NEVER}`);
    const { seen, factory } = spyingFactory({ shimDir: shim });
    const h = build({ known: [cwd], runner: createTriageRunner({ workerFactory: factory }) });
    const t0 = Date.now();
    const res = await h.getSummary(cwd);
    const took = Date.now() - t0;
    expect(res.statusCode).toBe(504);
    expect(took).toBeLessThan(10_500);
    expect(took).toBeGreaterThanOrEqual(9_000);
    expect(seen.terminated).toBe(1);
    await new Promise((r) => setTimeout(r, 6_000));
    expect(childAlive()).toBe(false);
    expect(seen.exits.length).toBe(1);
    expect(h.lines.some((l) => l.startsWith("warn") && l.includes("timed out"))).toBe(true);
  }, 60_000);
});

describe("P3 one worker for concurrent summaries", () => {
  it("three requests for one folder start one worker and receive identical bodies", async () => {
    const { cwd } = makeStaleRepo(tmp(), { agentsFiles: 4, rows: 8 });
    const { seen, factory } = spyingFactory();
    const h = build({ known: [cwd], runner: createTriageRunner({ workerFactory: factory }) });
    const results = await Promise.all([h.getSummary(cwd), h.getSummary(cwd), h.getSummary(cwd)]);
    expect(seen.spawned).toBe(1);
    expect(results.map((r) => r.statusCode)).toEqual([200, 200, 200]);
    expect(new Set(results.map((r) => r.body)).size).toBe(1);
    expect(results[0].json()).toMatchObject({ stale: 8, withDiff: 8, noBaseline: 0, agentsFiles: 4 });
  }, 60_000);
});

describe("P4 failure backoff", () => {
  it("after a timed-out count, polling stats every second starts no recompute for 60 s", async () => {
    const { cwd } = makeStaleRepo(tmp(), { agentsFiles: 2, rows: 4, commit: false });
    const run = vi.fn(async (_cwd: string) => Promise.reject(new TriageTimeoutError(10_000)));
    const h = build({ known: [cwd], runner: { run, shutdown: async () => {}, liveCount: () => 0 } });
    vi.useFakeTimers({ toFake: ["Date"] });
    expect((await h.getSummary(cwd)).statusCode).toBe(504);
    for (let s = 1; s < 60; s++) {
      vi.setSystemTime(Date.now() + 1_000);
      await h.getStats(cwd);
    }
    expect(run).toHaveBeenCalledTimes(1); // only the user's own summary request
    vi.setSystemTime(Date.now() + 1_000); // 60 s after the failure: the backoff is over
    await h.getStats(cwd);
    expect(run).toHaveBeenCalledTimes(2);
  });
});

describe("X10 a failing count", () => {
  it("a worker whose count throws → 5xx body, error logged, and a 60 s negative cache (no second worker)", async () => {
    const { cwd } = makeStaleRepo(tmp(), { agentsFiles: 2, rows: 4 });
    const { seen, factory } = spyingFactory({ url: pathToFileURL(join(import.meta.dirname, "helpers", "throwing-triage-worker.mjs")) as unknown as URL });
    const h = build({ known: [cwd], runner: createTriageRunner({ workerFactory: factory }) });
    const first = await h.getSummary(cwd);
    expect(first.statusCode).toBe(500);
    expect(first.json()).toEqual({ error: "buildWorkItems exploded" });
    expect(h.lines.some((l) => l.startsWith("error") && l.includes("buildWorkItems exploded"))).toBe(true);
    const again = await h.getSummary(cwd);
    expect(again.statusCode).toBe(500);
    expect(seen.spawned).toBe(1);
  }, 30_000);
});
